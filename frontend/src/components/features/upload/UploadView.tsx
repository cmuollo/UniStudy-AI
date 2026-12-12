import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import {
  ingestMaterial,
  scrapeUrlText,
} from '../../../services/api';
import {
  buildTenPageBookUnits,
  countUsefulDocumentPages,
  inspectFileToStoredDocument,
} from '../../../services/clientParser';
import {
  addMaterial,
  addMaterialsBatch,
  deleteDocument,
  getExamDocuments,
  getMaterials,
  getStudentName,
  saveDocument,
} from '../../../db/db';
import {
  Exam,
  LessonMode,
  Material,
  SourceCategory,
  StoredDocument,
} from '../../../types';
import { DocumentPreviewModal } from './DocumentPreviewModal';
import {
  BookOpen01Icon,
  Brain02Icon,
  CircleAlertIcon,
  Edit01Icon,
  LayersIcon,
  LinkIcon,
  SparklesIcon,
  TextFilesIcon,
  Trash01Icon,
  Upload02Icon,
  ZapIcon,
} from '@/components/ui/icons';

const ACCEPTED_EXTENSIONS = [
  'pdf',
  'tex',
  'md',
  'txt',
  'docx',
  'png',
  'jpg',
  'jpeg',
  'webp',
];

const SOURCE_CATEGORIES: Array<{
  id: SourceCategory;
  label: string;
  hint: string;
}> = [
  { id: 'book', label: 'Libri o Dispense', hint: 'Testi e capitoli' },
  { id: 'slides', label: 'Slide', hint: 'Presentazioni del corso' },
  { id: 'handwritten', label: 'Appunti manoscritti', hint: 'Foto o scansioni' },
];

function categoryLabel(cat: SourceCategory): string {
  if (cat === 'slides') return 'Slide';
  if (cat === 'handwritten') return 'Manoscritti';
  return 'Libro / Dispensa';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UploadView: React.FC = () => {
  const { exams, activeExam, setActiveExamId, navigateTo, setActiveMaterial, refreshMaterials } =
    useApp();

  const [targetExamId, setTargetExamId] = useState<string>(() => activeExam?.id || exams[0]?.id || '');
  const [sourceCategory, setSourceCategory] = useState<SourceCategory>('book');
  const [activeTab, setActiveTab] = useState<'file' | 'text' | 'url'>('file');

  const [savedDocs, setSavedDocs] = useState<StoredDocument[]>([]);
  const [previewDoc, setPreviewDoc] = useState<StoredDocument | null>(null);

  const [pastedText, setPastedText] = useState<string>('');
  const [pastedTitle, setPastedTitle] = useState<string>('');
  const [webUrl, setWebUrl] = useState<string>('');
  const [textLessonMode, setTextLessonMode] = useState<LessonMode>('full');

  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [importing, setImporting] = useState<boolean>(false);
  const [importProgress, setImportProgress] = useState<number>(0);
  const [importStatus, setImportStatus] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [loadingStep, setLoadingStep] = useState<number>(0);
  const [customLoadingStatus, setCustomLoadingStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploadSuccessCount, setUploadSuccessCount] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeExam?.id && !targetExamId) {
      setTargetExamId(activeExam.id);
    } else if (!targetExamId && exams.length > 0) {
      setTargetExamId(exams[0].id);
    }
  }, [exams, activeExam, targetExamId]);

  const loadDocuments = useCallback(async (examId: string) => {
    if (!examId) {
      setSavedDocs([]);
      return;
    }
    try {
      const docs = await getExamDocuments(examId);
      setSavedDocs(docs);
    } catch {
      setSavedDocs([]);
    }
  }, []);

  useEffect(() => {
    loadDocuments(targetExamId);
  }, [targetExamId, loadDocuments]);

  const loadingMessages = [
    'Preparazione del contenuto selezionato...',
    'Estrazione concetti chiave, definizioni e formule...',
    'Creazione lezione guidata, flashcard e quiz a crocette...',
    'Generazione domande di simulazione orale...',
    'Salvataggio della lezione nel tuo piano di studio...',
  ];

  useEffect(() => {
    if (!loading || customLoadingStatus) return;
    setLoadingStep(0);
    const interval = setInterval(() => {
      setLoadingStep((prev) => (prev < loadingMessages.length - 1 ? prev + 1 : prev));
    }, 1100);
    return () => clearInterval(interval);
  }, [loading, customLoadingStatus, loadingMessages.length]);

  const createUnitsForDocuments = async (docs: StoredDocument[], examObj: Exam): Promise<number> => {
    const existingExamMaterials = (await getMaterials()).filter(
      (m) => m.examId === examObj.id
    );
    let nextUnitOrder =
      existingExamMaterials.reduce((max, m) => Math.max(max, m.unitOrder ?? 0), 0) + 1;

    const batchMaterials: Material[] = [];
    const baseTimestamp = Date.now();

    for (const doc of docs) {
      const plannedUnits = buildTenPageBookUnits(doc, 10);
      for (const unit of plannedUnits) {
        const idx = batchMaterials.length;
        batchMaterials.push({
          id: `mat_${baseTimestamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          examId: examObj.id,
          title: unit.title,
          summary: `Livello (${unit.pageRange}). Apri il livello per generare lezione, flashcard, quiz e domande orali.`,
          concepts: [],
          flashcards: [],
          quiz: [],
          oralQuestions: [],
          sourceText: unit.sourceText || '',
          pageRange: unit.pageRange,
          pageCount: unit.pageCount,
          completed: false,
          createdAt: baseTimestamp + idx,
          unitOrder: nextUnitOrder++,
          lessonMode: 'full',
          difficultyLevel: examObj.knowledgeLevel || 'intermedio',
          documentId: doc.id,
          documentIds: [doc.id],
          selectedPages: unit.selectedPages,
          selectedSectionIds: unit.selectedSectionIds,
          isPlannedOnly: true,
          errorsCount: 0,
        });
      }
    }

    if (batchMaterials.length === 0) {
      throw new Error('Nessuna pagina utile trovata nei documenti caricati.');
    }

    await addMaterialsBatch(batchMaterials);
    setActiveExamId(examObj.id);
    await refreshMaterials();
    return batchMaterials.length;
  };

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setErrorMsg(null);
    setUploadSuccessCount(null);
    const examObj = exams.find((ex) => ex.id === targetExamId) || activeExam || exams[0];
    if (!examObj) {
      setErrorMsg('Crea prima un esame dalla schermata principale.');
      return;
    }

    const unsupported = files.filter((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() || '';
      return !ACCEPTED_EXTENSIONS.includes(ext);
    });
    if (unsupported.length > 0) {
      setErrorMsg(
        `Formato non supportato per "${unsupported[0].name}". Usa PDF, LaTeX (.tex), Word (.docx), Markdown (.md), TXT o immagini.`
      );
      return;
    }

    setImporting(true);
    setImportProgress(5);
    const importedDocs: StoredDocument[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setImportStatus(
          files.length > 1
            ? `Importazione file ${i + 1} di ${files.length}: ${file.name}`
            : `Analisi di ${file.name}...`
        );

        const storedDoc = await inspectFileToStoredDocument(
          file,
          examObj.id,
          sourceCategory,
          (pct) => {
            const overall = Math.round(((i + pct / 100) / files.length) * 90);
            setImportProgress(Math.max(5, overall));
          },
          examObj.name
        );

        await saveDocument(storedDoc);
        importedDocs.push(storedDoc);
      }

      setImportStatus('Creazione dei livelli nel tuo percorso di studio...');
      setImportProgress(95);
      const createdCount = await createUnitsForDocuments(importedDocs, examObj);
      await loadDocuments(examObj.id);
      setImportProgress(100);
      setUploadSuccessCount(createdCount);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossibile leggere o salvare uno dei file selezionati.'
      );
    } finally {
      setImporting(false);
      setImportProgress(0);
      setImportStatus('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
  };

  const handleDeleteDocument = async (
    e: React.MouseEvent,
    docId: string
  ) => {
    e.stopPropagation();
    await deleteDocument(docId);
    await loadDocuments(targetExamId);
  };

  const handleCreateFullBookPath = async (doc: StoredDocument) => {
    const examObj =
      exams.find((ex) => ex.id === targetExamId) ||
      exams.find((ex) => ex.id === doc.examId) ||
      activeExam ||
      exams[0];

    if (!examObj) {
      setErrorMsg('Seleziona un esame valido prima di creare il percorso.');
      return;
    }

    setErrorMsg(null);
    setLoading(true);
    setCustomLoadingStatus('Creazione dei livelli dal documento selezionato...');

    try {
      const createdCount = await createUnitsForDocuments([doc], examObj);
      setUploadSuccessCount(createdCount);
      setLoading(false);
      navigateTo('detail');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossibile creare i livelli dal documento selezionato.'
      );
      setLoading(false);
    } finally {
      setCustomLoadingStatus(null);
    }
  };

  const handleTextOrUrlIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const examObj = exams.find((ex) => ex.id === targetExamId) || activeExam || exams[0];
    if (!examObj) {
      setErrorMsg('Crea prima un esame dalla schermata principale.');
      return;
    }

    let title = '';
    let content = '';

    if (activeTab === 'text') {
      if (pastedText.trim().length < 20) {
        setErrorMsg('Incolla almeno 20 caratteri di appunti o testo.');
        return;
      }
      title =
        pastedTitle.trim() ||
        pastedText.trim().split(/\s+/).slice(0, 5).join(' ') + '...';
      content = pastedText;
    } else if (activeTab === 'url') {
      if (!webUrl.startsWith('http://') && !webUrl.startsWith('https://')) {
        setErrorMsg('Inserisci un indirizzo valido che inizi con http:// o https://');
        return;
      }
      title =
        pastedTitle.trim() ||
        webUrl.replace('https://', '').replace('http://', '').split('/')[0];
      setLoading(true);
      try {
        content = await scrapeUrlText(webUrl);
      } catch (err) {
        setLoading(false);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Impossibile leggere il contenuto dalla pagina web.'
        );
        return;
      }
    } else {
      return;
    }

    setLoading(true);
    setCustomLoadingStatus(null);

    try {
      const studentName = getStudentName() || undefined;
      const material = await ingestMaterial({
        title,
        examId: examObj.id,
        examName: examObj.name,
        rawContent: content,
        sourceType: activeTab,
        difficultyLevel: examObj.knowledgeLevel,
        lessonMode: textLessonMode,
        studentName,
      });

      const existingExamMaterials = (await getMaterials()).filter((m) => m.examId === examObj.id);
      const nextUnitOrder =
        existingExamMaterials.reduce((max, m) => Math.max(max, m.unitOrder ?? 0), 0) + 1;

      const enrichedMaterial: Material = {
        ...material,
        lessonMode: textLessonMode,
        difficultyLevel: examObj.knowledgeLevel ?? material.difficultyLevel,
        unitOrder: nextUnitOrder,
        errorsCount: 0,
      };

      await addMaterial(enrichedMaterial);
      setActiveExamId(examObj.id);
      await refreshMaterials();
      setActiveMaterial(enrichedMaterial);
      setLoading(false);
      navigateTo('detail');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Elaborazione non riuscita. Verifica la connessione e riprova.'
      );
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none bg-background font-sans">
        <div className="relative mb-8">
          <div className="absolute inset-0 bg-blue-500/20 rounded-full blur-2xl bilim-loading-pulse scale-125" />
          <div className="relative w-20 h-20 rounded-3xl bg-blue-500/10 border border-blue-500/25 flex items-center justify-center text-blue-600 dark:text-blue-400 bilim-loading-pulse">
            <Brain02Icon size={40} className="animate-pulse" />
          </div>
        </div>

        <h2 className="font-heading font-extrabold text-xl text-foreground mb-3 tracking-tight">
          UniStudy sta preparando la lezione...
        </h2>

        <div className="h-10 overflow-hidden max-w-[320px] mx-auto mb-6">
          <p className="text-sm font-medium text-muted-foreground transition-all">
            {customLoadingStatus || loadingMessages[loadingStep]}
          </p>
        </div>

        <div className="w-56 h-1.5 bg-muted rounded-full overflow-hidden mx-auto">
          <div
            className="h-full bg-blue-600 rounded-full transition-all duration-300"
            style={{
              width: customLoadingStatus
                ? '65%'
                : `${((loadingStep + 1) / loadingMessages.length) * 100}%`,
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 p-4 font-sans max-w-md md:max-w-xl mx-auto w-full space-y-5">
      <div>
        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-1 tracking-tight">
          Carica Materiale di Studio
        </h2>
        <p className="text-sm text-muted-foreground">
          Importa libri, dispense, slide o appunti manoscritti e scegli quali pagine studiare.
        </p>
      </div>

      {/* SELETTORE ESAME DI DESTINAZIONE */}
      {exams.length > 0 ? (
        <div className="space-y-1.5">
          <label htmlFor="target-exam-select" className="text-xs font-bold text-foreground">
            Esame di destinazione
          </label>
          <select
            id="target-exam-select"
            value={targetExamId}
            onChange={(e) => setTargetExamId(e.target.value)}
            className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground text-sm font-bold focus:outline-none focus:border-blue-500 shadow-sm"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} (Obiettivo {ex.targetGrade})
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-foreground flex items-center justify-between gap-3">
          <span>Crea prima un esame per associare i tuoi materiali di studio.</span>
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-500 text-white font-bold cursor-pointer"
          >
            Crea esame
          </button>
        </div>
      )}

      {/* ERROR BANNER */}
      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-start gap-2.5">
          <CircleAlertIcon size={16} className="shrink-0 mt-0.5 text-rose-500" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TABS */}
      <div className="flex p-1 rounded-2xl bg-muted/60 border border-border/20 select-none">
        {(
          [
            { key: 'file', label: 'File & Foto' },
            { key: 'text', label: 'Testo / Appunti' },
            { key: 'url', label: 'Link Web' },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setErrorMsg(null);
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                isActive
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.key === 'file' && <Upload02Icon size={15} />}
              {tab.key === 'text' && <TextFilesIcon size={15} />}
              {tab.key === 'url' && <LinkIcon size={15} />}
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'file' && (
        <div className="space-y-5">
          {/* SELETTORE 3 TIPOLOGIE SORGENTE */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-foreground block">
              Che tipo di materiale stai caricando?
            </span>
            <div className="grid grid-cols-3 gap-2">
              {SOURCE_CATEGORIES.map((cat) => {
                const active = sourceCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSourceCategory(cat.id)}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                      active
                        ? 'border-blue-600 bg-blue-500/10 text-foreground shadow-sm'
                        : 'border-border/60 bg-card text-muted-foreground hover:border-blue-400/50'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {cat.id === 'book' && <BookOpen01Icon size={15} />}
                      {cat.id === 'slides' && <LayersIcon size={15} />}
                      {cat.id === 'handwritten' && <Edit01Icon size={15} />}
                    </div>
                    <span className="text-xs font-extrabold text-foreground leading-tight mt-0.5">
                      {cat.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground leading-tight">
                      {cat.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* DROPZONE MULTI-FILE */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => !importing && fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-3xl p-7 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-300 ${
              isDragOver
                ? 'border-blue-600 bg-blue-500/5 text-blue-600 scale-[1.01]'
                : 'border-border hover:border-blue-500/50 hover:bg-muted/20 text-muted-foreground'
            }`}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              accept=".pdf,.tex,.md,.txt,.docx,.png,.jpg,.jpeg,.webp"
              multiple
              className="hidden"
            />
            <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3">
              <Upload02Icon size={24} />
            </div>
            <h3 className="font-heading font-bold text-sm mb-1 text-foreground">
              Trascina qui uno o più file
            </h3>
            <p className="text-xs text-muted-foreground max-w-[290px] mb-3">
              PDF, Word (.docx), LaTeX (.tex), Markdown (.md), TXT oppure foto degli appunti (.png, .jpg)
            </p>
            <span className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-sm">
              Seleziona file
            </span>
          </div>

          {importing && (
            <div className="p-4 rounded-2xl bg-card border border-border/50 space-y-2">
              <div className="flex justify-between text-xs font-bold text-foreground">
                <span className="truncate pr-2">{importStatus || 'Importazione in corso...'}</span>
                <span className="shrink-0">{importProgress}%</span>
              </div>
              <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{ width: `${importProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* LIBRERIA DOCUMENTI SALVATI PER QUESTO ESAME */}
          {uploadSuccessCount !== null && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  {uploadSuccessCount}{' '}
                  {uploadSuccessCount === 1 ? 'livello aggiunto' : 'livelli aggiunti'} al percorso di studio
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Tutte le pagine utili sono pronte nella mappa dell’esame.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateTo('detail')}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                Apri percorso
              </button>
            </div>
          )}

          {savedDocs.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                  Documenti caricati per questo esame ({savedDocs.length})
                </h3>
              </div>
              <p className="text-xs text-muted-foreground">
                Puoi controllare visivamente le pagine in anteprima o aggiungere di nuovo tutti i livelli al percorso.
              </p>

              <div className="space-y-2">
                {savedDocs.map((doc) => {
                  const plannedLen =
                    doc.fileType === 'image' ? 1 : buildTenPageBookUnits(doc, 10).length;
                  return (
                    <div
                      key={doc.id}
                      onClick={() => setPreviewDoc(doc)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setPreviewDoc(doc);
                        }
                      }}
                      className="p-3.5 rounded-2xl bg-card border border-border/60 hover:border-blue-500/60 transition-all flex items-center justify-between gap-2.5 cursor-pointer shadow-sm group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 font-extrabold text-[10px] uppercase">
                          {doc.fileType === 'image' ? 'IMG' : doc.fileType}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-foreground truncate">
                            {doc.name}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-semibold text-muted-foreground">
                            <span className="px-1.5 py-0.5 rounded-md bg-muted text-foreground/80">
                              {categoryLabel(doc.sourceCategory)}
                            </span>
                            <span>
                              {countUsefulDocumentPages(doc)}/{doc.totalPages} pag.
                            </span>
                            <span>·</span>
                            <span>
                              {plannedLen} {plannedLen === 1 ? 'livello' : 'livelli'}
                            </span>
                            <span>·</span>
                            <span>{formatFileSize(doc.sizeBytes)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreviewDoc(doc);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          Anteprima
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleCreateFullBookPath(doc);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          Aggiungi livelli
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteDocument(e, doc.id)}
                          aria-label={`Elimina ${doc.name}`}
                          className="w-8 h-8 rounded-xl text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash01Icon size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab !== 'file' && (
        <form onSubmit={handleTextOrUrlIngest} className="space-y-4">
          {activeTab === 'text' && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="material-title" className="text-xs font-bold text-foreground">
                  Titolo Capitolo (Opzionale)
                </label>
                <input
                  id="material-title"
                  type="text"
                  value={pastedTitle}
                  onChange={(e) => setPastedTitle(e.target.value)}
                  placeholder="es. Teorema di Bayes e Inferenza"
                  className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-blue-500 text-sm shadow-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="material-body" className="text-xs font-bold text-foreground">
                  Appunti, codice LaTeX o Markdown
                </label>
                <textarea
                  id="material-body"
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Incolla qui gli appunti della lezione..."
                  rows={7}
                  className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-blue-500 text-sm shadow-sm resize-none"
                />
              </div>
            </>
          )}

          {activeTab === 'url' && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="material-url-title" className="text-xs font-bold text-foreground">
                  Titolo Capitolo (Opzionale)
                </label>
                <input
                  id="material-url-title"
                  type="text"
                  value={pastedTitle}
                  onChange={(e) => setPastedTitle(e.target.value)}
                  placeholder="es. Dispensa Alberi Bilanciati"
                  className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-blue-500 text-sm shadow-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="scrape-url" className="text-xs font-bold text-foreground">
                  Indirizzo Pagina Web (URL)
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-muted-foreground">
                    <LinkIcon size={18} />
                  </div>
                  <input
                    id="scrape-url"
                    type="url"
                    value={webUrl}
                    onChange={(e) => setWebUrl(e.target.value)}
                    placeholder="https://it.wikipedia.org/wiki/Albero_rosso-nero"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-blue-500 text-sm shadow-sm"
                  />
                </div>
              </div>
            </>
          )}

          {/* Formato lezione */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTextLessonMode('mini')}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                textLessonMode === 'mini'
                  ? 'border-amber-500 bg-amber-500/10 text-foreground'
                  : 'border-border/60 bg-card text-muted-foreground'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                <ZapIcon
                  size={14}
                  className={textLessonMode === 'mini' ? 'text-amber-500' : ''}
                />
                <span>Minilezione</span>
              </div>
              <span className="text-[10px] opacity-80 block mt-0.5">
                Sintesi veloce (~5 min)
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTextLessonMode('full')}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                textLessonMode === 'full'
                  ? 'border-blue-600 bg-blue-500/10 text-foreground'
                  : 'border-border/60 bg-card text-muted-foreground'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                <BookOpen01Icon
                  size={14}
                  className={textLessonMode === 'full' ? 'text-blue-600 dark:text-blue-400' : ''}
                />
                <span>Lezione completa</span>
              </div>
              <span className="text-[10px] opacity-80 block mt-0.5">
                Studio approfondito
              </span>
            </button>
          </div>

          <button
            type="submit"
            disabled={
              exams.length === 0 ||
              (activeTab === 'text' && pastedText.trim().length < 20) ||
              (activeTab === 'url' && !webUrl.trim())
            }
            className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 select-none cursor-pointer text-sm"
          >
            <SparklesIcon size={18} />
            Genera Lezione e Schede di Studio
          </button>
        </form>
      )}

      {previewDoc && (
        <DocumentPreviewModal
          doc={previewDoc}
          onClose={() => setPreviewDoc(null)}
        />
      )}
    </div>
  );
};
