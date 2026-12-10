import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { deleteExam, getDB, saveExam } from '../../../db/db';
import { CardState, Exam, ExamColor, Material } from '../../../types';
import {
  PlusSignIcon,
  FireIcon,
  Calendar01Icon,
  BookOpen01Icon,
  Edit01Icon,
  Trash01Icon,
  SparklesIcon,
  Tick01Icon,
  Cancel01Icon,
  ArrowRight01Icon,
} from '@/components/ui/icons';

const GRADE_OPTIONS = [
  '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '30L',
];

const EXAM_GRADIENTS: Record<ExamColor, string> = {
  emerald: 'from-emerald-600 to-teal-700 dark:from-emerald-800 dark:to-teal-900',
  teal: 'from-teal-600 to-cyan-700 dark:from-teal-800 dark:to-cyan-900',
  indigo: 'from-indigo-600 to-violet-700 dark:from-indigo-800 dark:to-violet-900',
  amber: 'from-amber-600 to-orange-700 dark:from-amber-800 dark:to-orange-900',
  rose: 'from-rose-600 to-pink-700 dark:from-rose-800 dark:to-pink-900',
  violet: 'from-violet-600 to-purple-700 dark:from-violet-800 dark:to-purple-900',
};

const COLOR_DOTS: { color: ExamColor; label: string; bg: string }[] = [
  { color: 'emerald', label: 'Smeraldo', bg: 'bg-emerald-500' },
  { color: 'indigo', label: 'Indaco', bg: 'bg-indigo-500' },
  { color: 'teal', label: 'Ottanio', bg: 'bg-teal-500' },
  { color: 'amber', label: 'Ambra', bg: 'bg-amber-500' },
  { color: 'rose', label: 'Corallo', bg: 'bg-rose-500' },
  { color: 'violet', label: 'Viola', bg: 'bg-violet-500' },
];

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return 'Non impostata';
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'short',
  });
}

export const HomeView: React.FC = () => {
  const {
    exams,
    activeExam,
    setActiveExamId,
    refreshExams,
    examMaterials,
    materials,
    navigateTo,
    setActiveMaterial,
    stats,
    refreshMaterials,
  } = useApp();

  const [dueCount, setDueCount] = useState<number>(0);
  const [materialStats, setMaterialStats] = useState<
    Record<string, { health: number; known: number; shaky: number; missed: number; total: number }>
  >({});

  // Stato modale crea/modifica esame
  const [showExamModal, setShowExamModal] = useState(false);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formWritten, setFormWritten] = useState('');
  const [formOral, setFormOral] = useState('');
  const [formTargetGrade, setFormTargetGrade] = useState('28');
  const [formTotalPages, setFormTotalPages] = useState('150');
  const [formColor, setFormColor] = useState<ExamColor>('emerald');

  useEffect(() => {
    refreshExams();
    refreshMaterials();
  }, []);

  useEffect(() => {
    const fetchStates = async () => {
      try {
        const db = await getDB();
        const allStates: CardState[] = await db.getAll('card_state');
        const now = Date.now();

        const examMatIds = new Set(examMaterials.map((m) => m.id));
        const due = allStates.filter(
          (s) => examMatIds.has(s.material_id) && s.nextReview <= now
        ).length;
        setDueCount(due);

        const tempStats: typeof materialStats = {};
        for (const m of materials) {
          const mStates = allStates.filter(
            (s) => s.material_id === m.id && s.itemType !== 'oral'
          );
          let known = 0;
          let shaky = 0;
          let missed = 0;
          const total = m.flashcards.length;

          mStates.forEach((s) => {
            if (s.difficulty === 'known') known++;
            else if (s.difficulty === 'shaky') shaky++;
            else missed++;
          });

          if (mStates.length === 0) missed = total;

          const health =
            total > 0 ? Math.round(((known * 1 + shaky * 0.5) / total) * 100) : 0;

          tempStats[m.id] = { health, known, shaky, missed, total };
        }
        setMaterialStats(tempStats);
      } catch (err) {
        console.error('Errore lettura stato flashcard', err);
      }
    };

    fetchStates();
  }, [materials, examMaterials]);

  const openNewExamModal = () => {
    setEditingExam(null);
    setFormName('');
    setFormCode('');
    setFormWritten('');
    setFormOral('');
    setFormTargetGrade('28');
    setFormTotalPages('160');
    setFormColor('emerald');
    setShowExamModal(true);
  };

  const openEditExamModal = (exam: Exam) => {
    setEditingExam(exam);
    setFormName(exam.name);
    setFormCode(exam.code || '');
    setFormWritten(exam.writtenDate || '');
    setFormOral(exam.oralDate || '');
    setFormTargetGrade(exam.targetGrade || '28');
    setFormTotalPages(String(exam.totalPages ?? 150));
    setFormColor(exam.color || 'emerald');
    setShowExamModal(true);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;

    const newExam: Exam = {
      id: editingExam?.id || `exam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: formName.trim(),
      code: formCode.trim() || undefined,
      writtenDate: formWritten || null,
      oralDate: formOral || null,
      targetGrade: formTargetGrade,
      totalPages: Math.max(10, Number(formTotalPages) || 120),
      color: formColor,
      createdAt: editingExam?.createdAt || Date.now(),
    };

    await saveExam(newExam);
    await refreshExams();
    setActiveExamId(newExam.id);
    setShowExamModal(false);
  };

  const handleDeleteExam = async (exam: Exam) => {
    if (exams.length <= 1) {
      alert('Deve rimanere almeno un esame attivo nello spazio di lavoro.');
      return;
    }
    if (
      window.confirm(
        `Vuoi eliminare l'esame "${exam.name}" insieme a tutti i suoi capitoli, flashcard e chat con il Tutor?`
      )
    ) {
      await deleteExam(exam.id);
      await refreshExams();
      await refreshMaterials();
    }
  };

  const handleMaterialClick = (m: Material) => {
    setActiveMaterial(m);
    navigateTo('detail');
  };

  const getHealthColor = (health: number) => {
    if (health >= 70) return 'bg-gradient-to-r from-emerald-500 to-teal-400';
    if (health >= 40) return 'bg-gradient-to-r from-amber-500 to-orange-400';
    return 'bg-gradient-to-r from-rose-500 to-red-400';
  };

  const getHealthTextColor = (health: number) => {
    if (health >= 70) return 'text-emerald-600 dark:text-emerald-400';
    if (health >= 40) return 'text-amber-600 dark:text-amber-400';
    return 'text-rose-600 dark:text-rose-400';
  };

  const writtenDays = activeExam ? daysUntil(activeExam.writtenDate) : null;
  const oralDays = activeExam ? daysUntil(activeExam.oralDate) : null;
  const gradientClass = activeExam
    ? EXAM_GRADIENTS[activeExam.color] || EXAM_GRADIENTS.emerald
    : EXAM_GRADIENTS.emerald;

  return (
    <div className="flex-1 p-4 relative font-sans">
      {/* WORKSPACE MULTI-ESAME: Selettore rapido */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3 mb-3 select-none">
        {exams.map((ex) => {
          const isSelected = activeExam?.id === ex.id;
          return (
            <button
              key={ex.id}
              onClick={() => setActiveExamId(ex.id)}
              className={`shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 ${
                isSelected
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-card text-muted-foreground border-border/50 hover:text-foreground hover:border-border'
              }`}
            >
              <span className="truncate max-w-[160px]">{ex.name}</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-muted text-foreground/70'
                }`}
              >
                {ex.targetGrade}
              </span>
            </button>
          );
        })}

        <button
          onClick={openNewExamModal}
          className="shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold border border-dashed border-primary/50 text-primary bg-primary/5 hover:bg-primary/10 transition-all cursor-pointer flex items-center gap-1.5"
        >
          <PlusSignIcon size={14} strokeWidth={2.2} />
          <span>Nuovo Esame</span>
        </button>
      </div>

      {/* HERO CARD ESAME ATTIVO */}
      {activeExam && (
        <div
          className={`mb-6 p-5 rounded-[2rem] bg-gradient-to-br ${gradientClass} text-white shadow-lg relative overflow-hidden select-none border border-white/15`}
        >
          <div className="absolute -top-12 -right-12 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none" />

          <div className="flex items-start justify-between gap-2 relative z-10 mb-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15 backdrop-blur-md">
                  Obiettivo {activeExam.targetGrade}
                </span>
                {activeExam.code && (
                  <span className="text-[10px] text-white/80 font-medium truncate">
                    {activeExam.code}
                  </span>
                )}
              </div>
              <h2 className="text-xl font-heading font-black tracking-tight truncate">
                {activeExam.name}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => openEditExamModal(activeExam)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-all cursor-pointer"
                title="Modifica esame"
                aria-label="Modifica esame"
              >
                <Edit01Icon size={15} />
              </button>
              {exams.length > 1 && (
                <button
                  onClick={() => handleDeleteExam(activeExam)}
                  className="p-2 rounded-xl bg-white/15 hover:bg-rose-500/80 transition-all cursor-pointer"
                  title="Elimina esame"
                  aria-label="Elimina esame"
                >
                  <Trash01Icon size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Date Scritto & Orale + Streak */}
          <div className="grid grid-cols-3 gap-2 relative z-10 mb-4">
            <div className="p-2.5 rounded-2xl bg-white/12 backdrop-blur-md border border-white/10">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-white/75">
                Scritto
              </span>
              <span className="block text-xs font-extrabold mt-0.5">
                {writtenDays !== null
                  ? writtenDays >= 0
                    ? `tra ${writtenDays}g`
                    : 'Passato'
                  : 'Da fissare'}
              </span>
              <span className="block text-[9px] text-white/75">
                {formatShortDate(activeExam.writtenDate)}
              </span>
            </div>

            <div className="p-2.5 rounded-2xl bg-white/12 backdrop-blur-md border border-white/10">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-white/75">
                Orale
              </span>
              <span className="block text-xs font-extrabold mt-0.5">
                {oralDays !== null
                  ? oralDays >= 0
                    ? `tra ${oralDays}g`
                    : 'Passato'
                  : 'Da fissare'}
              </span>
              <span className="block text-[9px] text-white/75">
                {formatShortDate(activeExam.oralDate)}
              </span>
            </div>

            <div className="p-2.5 rounded-2xl bg-white/12 backdrop-blur-md border border-white/10 flex flex-col justify-between">
              <span className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-white/75">
                <FireIcon size={11} className="fill-orange-300 text-orange-300" />
                Da ripassare
              </span>
              <span className="block text-sm font-black mt-0.5">{dueCount} carte</span>
              <span className="block text-[9px] text-white/75">Serie: {stats.streak}g</span>
            </div>
          </div>

          {/* Azioni Rapide Esame */}
          <div className="grid grid-cols-2 gap-2 relative z-10">
            <button
              onClick={() => navigateTo('planner')}
              className="py-2.5 px-3 rounded-2xl bg-white text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
            >
              <Calendar01Icon size={14} />
              <span>Piano di Studio</span>
            </button>
            <button
              onClick={() => {
                setActiveMaterial(examMaterials[0] ?? null);
                navigateTo('tutor');
              }}
              className="py-2.5 px-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/20 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <SparklesIcon size={14} />
              <span>Chiedi al Tutor AI</span>
            </button>
          </div>
        </div>
      )}

      {/* INTESTAZIONE CAPITOLI */}
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-heading font-bold text-lg text-foreground">
          Capitoli e Materiali
        </h3>
        <span className="text-xs text-muted-foreground font-sans">
          {examMaterials.length} {examMaterials.length === 1 ? 'capitolo' : 'capitoli'}
        </span>
      </div>

      {/* LISTA CAPITOLI */}
      {examMaterials.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center px-4 rounded-3xl bg-card border border-border/40">
          <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-3">
            <BookOpen01Icon size={28} strokeWidth={1.5} />
          </div>
          <h4 className="font-heading font-bold text-base mb-1.5 text-foreground">
            Nessun capitolo in questo esame
          </h4>
          <p className="text-xs text-muted-foreground max-w-[280px] mb-5">
            Carica un PDF (anche di 400+ pagine: potrai scegliere il singolo capitolo), un file LaTeX (.tex), Markdown o appunti.
          </p>
          <button
            onClick={() => navigateTo('upload')}
            className="flex items-center gap-2 px-5 py-3 bg-primary text-primary-foreground font-bold rounded-2xl shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer text-xs"
          >
            <PlusSignIcon size={16} strokeWidth={2.2} />
            Carica Primo Capitolo
          </button>
        </div>
      ) : (
        <div className="grid gap-3.5">
          {examMaterials.map((m) => {
            const mStat = materialStats[m.id] || {
              health: 0,
              known: 0,
              shaky: 0,
              missed: 0,
              total: m.flashcards.length,
            };
            return (
              <div
                key={m.id}
                onClick={() => handleMaterialClick(m)}
                className="group p-4 rounded-3xl bg-card border border-border/40 hover:border-primary/40 shadow-sm hover:shadow-md transition-all active:scale-[0.99] cursor-pointer"
              >
                <div className="flex justify-between items-start gap-2 mb-1.5">
                  <h4 className="font-heading font-bold text-sm text-foreground group-hover:text-primary transition-colors line-clamp-2">
                    {m.title}
                  </h4>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {m.completed && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold flex items-center gap-1">
                        <Tick01Icon size={10} /> Studiato
                      </span>
                    )}
                    <ArrowRight01Icon
                      size={16}
                      className="text-muted-foreground/50 group-hover:text-primary group-hover:translate-x-0.5 transition-all"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground mb-3.5">
                  {m.pageRange && (
                    <span className="px-2 py-0.5 rounded-full bg-muted font-semibold">
                      {m.pageRange}
                    </span>
                  )}
                  <span>{mStat.total} flashcard</span>
                  <span>•</span>
                  <span>{m.clozeItems?.length || 0} cloze</span>
                  <span>•</span>
                  <span>{m.oralQuestions?.length || 0} orali</span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-muted-foreground">Solidità Memoria</span>
                    <span className={`font-bold ${getHealthTextColor(mStat.health)}`}>
                      {mStat.health}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${getHealthColor(mStat.health)}`}
                      style={{ width: `${mStat.health}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 mt-3.5">
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                    {mStat.known} note
                  </span>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    {mStat.shaky} incerte
                  </span>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                    {mStat.missed} da rivedere
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* FAB Carica nuovo materiale */}
      <button
        onClick={() => navigateTo('upload')}
        className="fixed bottom-24 right-5 md:right-[calc(50%-300px)] z-40 flex items-center justify-center w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-2xl hover:scale-110 active:scale-90 transition-all cursor-pointer"
        aria-label="Carica nuovo capitolo"
        title="Carica nuovo capitolo"
      >
        <PlusSignIcon size={24} strokeWidth={2.5} />
      </button>

      {/* MODALE CREA / MODIFICA ESAME */}
      {showExamModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-card border border-border shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border/30 pb-3">
              <h3 className="font-heading font-extrabold text-lg text-foreground">
                {editingExam ? 'Modifica Esame' : 'Nuovo Esame Universitario'}
              </h3>
              <button
                onClick={() => setShowExamModal(false)}
                className="p-1.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground cursor-pointer"
              >
                <Cancel01Icon size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveExam} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-xs font-bold text-foreground">Nome dell’Esame *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="es. Analisi Matematica II, Statistica, Basi di Dati"
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-foreground">Codice / Note</label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="es. 9 CFU · Prof. Rossi"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-foreground">Obiettivo Voto</label>
                  <select
                    value={formTargetGrade}
                    onChange={(e) => setFormTargetGrade(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-sm font-bold focus:outline-none focus:border-primary"
                  >
                    {GRADE_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-foreground">Data Scritto</label>
                  <input
                    type="date"
                    value={formWritten}
                    onChange={(e) => setFormWritten(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-border bg-background text-xs focus:outline-none focus:border-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-foreground">Data Orale</label>
                  <input
                    type="date"
                    value={formOral}
                    onChange={(e) => setFormOral(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-border bg-background text-xs focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-foreground">
                  Pagine totali stimate del corso (per il Piano di Studio)
                </label>
                <input
                  type="number"
                  min={10}
                  max={2000}
                  value={formTotalPages}
                  onChange={(e) => setFormTotalPages(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground block">Colore Scheda</label>
                <div className="flex items-center gap-2">
                  {COLOR_DOTS.map((c) => (
                    <button
                      key={c.color}
                      type="button"
                      onClick={() => setFormColor(c.color)}
                      className={`w-8 h-8 rounded-full ${c.bg} cursor-pointer transition-transform ${
                        formColor === c.color
                          ? 'ring-2 ring-offset-2 ring-foreground scale-110'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                      title={c.label}
                    />
                  ))}
                </div>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExamModal(false)}
                  className="flex-1 py-3 rounded-2xl bg-muted text-foreground font-bold text-xs cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-2xl bg-primary text-primary-foreground font-black text-xs shadow-md cursor-pointer"
                >
                  {editingExam ? 'Salva Modifiche' : 'Crea Esame'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
