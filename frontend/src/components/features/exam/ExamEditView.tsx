import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import {
  addMaterialsBatch,
  deleteDocument,
  deleteExam,
  getExamDocuments,
  getMaterials,
  saveDocument,
  saveExam,
  updateMaterial,
} from '../../../db/db';
import {
  buildTenPageBookUnits,
  inspectFileToStoredDocument,
} from '../../../services/clientParser';
import { DifficultyLevel, Exam, Material, StoredDocument } from '../../../types';
import { GradeDial } from '../wizard/GradeDial';
import {
  Tick01Icon,
  Trash01Icon,
  Upload02Icon,
  SparklesIcon,
} from '@/components/ui/icons';

const DIFFICULTY_OPTIONS: { id: DifficultyLevel; label: string }[] = [
  { id: 'base', label: 'Base' },
  { id: 'intermedio', label: 'Intermedio' },
  { id: 'avanzato', label: 'Avanzato' },
];

export const ExamEditView: React.FC = () => {
  const {
    activeExam,
    exams,
    examMaterials,
    refreshExams,
    refreshMaterials,
    navigateTo,
    goBack,
  } = useApp();

  const [name, setName] = useState(activeExam?.name || '');
  const [writtenDate, setWrittenDate] = useState(activeExam?.writtenDate || '');
  const [oralDate, setOralDate] = useState(activeExam?.oralDate || '');
  const [targetGrade, setTargetGrade] = useState(activeExam?.targetGrade || '28');
  const [knowledgeLevel, setKnowledgeLevel] = useState<DifficultyLevel>(
    activeExam?.knowledgeLevel || 'intermedio'
  );
  const [docs, setDocs] = useState<StoredDocument[]>([]);
  const [studiedMap, setStudiedMap] = useState<Record<string, boolean>>({});
  const [unitDiffMap, setUnitDiffMap] = useState<Record<string, DifficultyLevel>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!activeExam) return;
    setName(activeExam.name);
    setWrittenDate(activeExam.writtenDate || '');
    setOralDate(activeExam.oralDate || '');
    setTargetGrade(activeExam.targetGrade || '28');
    setKnowledgeLevel(activeExam.knowledgeLevel || 'intermedio');

    getExamDocuments(activeExam.id).then(setDocs).catch(console.error);

    const sMap: Record<string, boolean> = {};
    const dMap: Record<string, DifficultyLevel> = {};
    examMaterials.forEach((m) => {
      sMap[m.id] = Boolean(m.alreadyStudied);
      dMap[m.id] = m.difficultyLevel || activeExam.knowledgeLevel || 'intermedio';
    });
    setStudiedMap(sMap);
    setUnitDiffMap(dMap);
  }, [activeExam?.id, examMaterials.length]);

  if (!activeExam) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-muted-foreground mb-4">Nessun esame selezionato.</p>
        <button
          onClick={goBack}
          className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
        >
          Torna indietro
        </button>
      </div>
    );
  }

  const handleAddFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setStatusBanner(null);
    try {
      const added: StoredDocument[] = [];
      for (const f of Array.from(files)) {
        const parsed = await inspectFileToStoredDocument(f, activeExam.id, 'book', undefined, activeExam.name);
        await saveDocument(parsed);
        added.push(parsed);
      }

      const freshExisting = (await getMaterials()).filter((m) => m.examId === activeExam.id);
      let nextOrder =
        freshExisting.reduce((max, m) => Math.max(max, m.unitOrder ?? 0), 0) + 1;
      const baseTs = Date.now();
      const newMaterials: Material[] = [];

      for (const doc of added) {
        const units = buildTenPageBookUnits(doc, 10);
        for (const u of units) {
          const idx = newMaterials.length;
          newMaterials.push({
            id: `mat_${baseTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            examId: activeExam.id,
            title: u.title,
            summary: `Livello (${u.pageRange}). Apri il livello per generare lezione, flashcard, quiz e domande orali.`,
            concepts: [],
            flashcards: [],
            quiz: [],
            oralQuestions: [],
            sourceText: u.sourceText || '',
            pageRange: u.pageRange,
            pageCount: u.pageCount,
            completed: false,
            createdAt: baseTs + idx,
            unitOrder: nextOrder++,
            lessonMode: 'full',
            difficultyLevel: knowledgeLevel,
            documentId: doc.id,
            documentIds: [doc.id],
            selectedPages: u.selectedPages,
            selectedSectionIds: u.selectedSectionIds,
            isPlannedOnly: true,
            errorsCount: 0,
          });
        }
      }

      if (newMaterials.length > 0) {
        await addMaterialsBatch(newMaterials);
        await refreshMaterials();
      }
      setDocs((prev) => [...prev, ...added]);
      setStatusBanner(
        `Aggiunti ${newMaterials.length} nuovi livelli da tutti i documenti caricati.`
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Errore caricamento documento.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRemoveDoc = async (docId: string) => {
    await deleteDocument(docId);
    setDocs((prev) => prev.filter((d) => d.id !== docId));
  };

  const handleSaveAndRegenerate = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    setStatusBanner(null);

    try {
      const deadlineDays = writtenDate
        ? Math.max(
            1,
            Math.ceil(
              (new Date(`${writtenDate}T00:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) /
                (1000 * 60 * 60 * 24)
            )
          )
        : activeExam.deadlineDays;

      const updatedExam: Exam = {
        ...activeExam,
        name: name.trim(),
        writtenDate: writtenDate || null,
        oralDate: oralDate || null,
        targetGrade,
        knowledgeLevel,
        deadlineDays,
      };
      await saveExam(updatedExam);

      // Legge lo stato più recente direttamente da IndexedDB e riordina senza toccare i progressi
      const freshExamMaterials = (await getMaterials()).filter((m) => m.examId === activeExam.id);
      const sorted = [...freshExamMaterials].sort((a, b) => {
        const aStud = !a.completed && (studiedMap[a.id] ?? Boolean(a.alreadyStudied)) ? 1 : 0;
        const bStud = !b.completed && (studiedMap[b.id] ?? Boolean(b.alreadyStudied)) ? 1 : 0;
        if (aStud !== bStud) return aStud - bStud;
        return (a.unitOrder ?? 9999) - (b.unitOrder ?? 9999) || a.createdAt - b.createdAt;
      });

      for (let i = 0; i < sorted.length; i++) {
        const m = sorted[i];
        await updateMaterial({
          ...m,
          unitOrder: i + 1,
          alreadyStudied: studiedMap[m.id] ?? Boolean(m.alreadyStudied),
          difficultyLevel: unitDiffMap[m.id] || m.difficultyLevel || knowledgeLevel,
        });
      }

      await refreshExams();
      await refreshMaterials();
      setStatusBanner('Piano aggiornato preservando tutti i progressi salvati.');
      setTimeout(() => navigateTo('detail'), 450);
    } catch (err) {
      console.error(err);
      alert('Impossibile aggiornare le impostazioni dell’esame.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExam = async () => {
    if (exams.length <= 1) {
      alert('Deve restare almeno un esame attivo oppure creane prima un altro.');
      return;
    }
    if (
      window.confirm(
        `Vuoi eliminare "${activeExam.name}" insieme ai relativi capitoli, schede e conversazioni?`
      )
    ) {
      await deleteExam(activeExam.id);
      await refreshExams();
      await refreshMaterials();
      navigateTo('home');
    }
  };

  return (
    <div className="flex-1 p-4 md:p-6 max-w-md md:max-w-2xl mx-auto w-full min-w-0 font-sans space-y-6 safe-page-bottom overflow-x-clip">
      <div>
        <h2 className="font-heading font-extrabold text-2xl text-foreground">
          Impostazioni Esame
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Modifica data, obiettivo voto, livello di conoscenza o materiali senza perdere i progressi.
        </p>
      </div>

      {statusBanner && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-bold text-emerald-600 dark:text-emerald-400">
          {statusBanner}
        </div>
      )}

      {/* Nome & Date */}
      <div className="p-5 rounded-3xl bg-card border border-border/50 space-y-4 min-w-0">
        <div className="space-y-1 min-w-0">
          <label htmlFor="edit-exam-name" className="text-xs font-bold text-foreground block">
            Nome esame
          </label>
          <input
            id="edit-exam-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full max-w-full min-w-0 box-border px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm font-semibold focus:outline-none focus:border-primary"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
          <div className="space-y-1 min-w-0">
            <label htmlFor="edit-written-date" className="text-xs font-bold text-foreground block">
              Data Prova Scritta
            </label>
            <input
              id="edit-written-date"
              type="date"
              value={writtenDate}
              onChange={(e) => setWrittenDate(e.target.value)}
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement).showPicker?.();
                } catch {
                  // Ignora su browser senza showPicker
                }
              }}
              className="w-full max-w-full min-w-0 box-border px-3 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:border-primary"
            />
          </div>
          <div className="space-y-1 min-w-0">
            <label htmlFor="edit-oral-date" className="text-xs font-bold text-foreground block">
              Data Orale
            </label>
            <input
              id="edit-oral-date"
              type="date"
              value={oralDate}
              onChange={(e) => setOralDate(e.target.value)}
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement).showPicker?.();
                } catch {
                  // Ignora su browser senza showPicker
                }
              }}
              className="w-full max-w-full min-w-0 box-border px-3 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:border-primary"
            />
          </div>
        </div>
      </div>

      {/* Obiettivo Voto */}
      <div className="p-5 rounded-3xl bg-card border border-border/50 space-y-3 text-center">
        <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
          Obiettivo Voto
        </span>
        <GradeDial value={targetGrade} onChange={setTargetGrade} />
      </div>

      {/* Livello di conoscenza */}
      <div className="p-5 rounded-3xl bg-card border border-border/50 space-y-4">
        <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground block">
          Calibrazione Conoscenza
        </span>
        <div className="grid grid-cols-3 gap-2">
          {DIFFICULTY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setKnowledgeLevel(opt.id);
                const nextMap: Record<string, DifficultyLevel> = {};
                examMaterials.forEach((m) => {
                  nextMap[m.id] = opt.id;
                });
                setUnitDiffMap(nextMap);
              }}
              className={`py-2.5 rounded-xl text-xs font-bold border cursor-pointer ${
                knowledgeLevel === opt.id
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground border-border/60'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {examMaterials.length > 0 && (
          <div className="space-y-2 pt-2">
            {examMaterials.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-2xl bg-background/60 border border-border/40 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-xs font-bold text-foreground truncate max-w-[210px]">
                  {m.title}
                </span>
                <div className="flex items-center gap-2">
                  <select
                    value={unitDiffMap[m.id] || knowledgeLevel}
                    onChange={(e) =>
                      setUnitDiffMap((prev) => ({
                        ...prev,
                        [m.id]: e.target.value as DifficultyLevel,
                      }))
                    }
                    className="px-2 py-1 rounded-lg border border-border bg-card text-[11px] font-bold"
                  >
                    <option value="base">Base</option>
                    <option value="intermedio">Intermedio</option>
                    <option value="avanzato">Avanzato</option>
                  </select>
                  <label className="flex items-center gap-1 text-[11px] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(studiedMap[m.id])}
                      onChange={(e) =>
                        setStudiedMap((prev) => ({ ...prev, [m.id]: e.target.checked }))
                      }
                    />
                    <span>Già studiato</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Documenti allegati */}
      <div className="p-5 rounded-3xl bg-card border border-border/50 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
            Materiali allegati ({docs.length})
          </span>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Upload02Icon size={14} />
            <span>{uploading ? 'Caricamento...' : 'Aggiungi file'}</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.tex,.docx,.doc,.md,.txt,.png,.jpg,.jpeg,.webp"
            onChange={(e) => handleAddFiles(e.target.files)}
            className="hidden"
          />
        </div>

        {docs.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nessun documento allegato al momento.</p>
        ) : (
          <div className="space-y-2">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className="p-3 rounded-2xl bg-background/60 border border-border/40 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{doc.name}</p>
                  <span className="text-[10px] text-muted-foreground">
                    {doc.totalPages} pagine
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveDoc(doc.id)}
                  className="p-1.5 text-muted-foreground hover:text-rose-500 cursor-pointer"
                  aria-label="Rimuovi documento"
                >
                  <Trash01Icon size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Azioni finali */}
      <div className="space-y-3">
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAndRegenerate}
          className="w-full py-4 arcade-btn text-sm flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <SparklesIcon size={16} />
          <Tick01Icon size={16} />
          <span>{saving ? 'Salvataggio...' : 'Salva e Rigenera Piano di Studio'}</span>
        </button>

        {exams.length > 1 && (
          <button
            type="button"
            onClick={handleDeleteExam}
            className="w-full py-3 rounded-2xl bg-rose-500/10 text-rose-500 border border-rose-500/20 font-bold text-xs cursor-pointer"
          >
            Elimina Esame
          </button>
        )}
      </div>
    </div>
  );
};
