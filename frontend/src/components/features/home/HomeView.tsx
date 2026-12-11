import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { deleteExam, getDB } from '../../../db/db';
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
  ArrowRight01Icon,
} from '@/components/ui/icons';

const EXAM_GRADIENTS: Record<ExamColor, string> = {
  blue: 'from-blue-600 to-blue-800 dark:from-blue-700 dark:to-slate-900',
  emerald: 'from-emerald-600 to-teal-700 dark:from-emerald-800 dark:to-teal-900',
  teal: 'from-teal-600 to-cyan-700 dark:from-teal-800 dark:to-cyan-900',
  amber: 'from-amber-600 to-orange-700 dark:from-amber-800 dark:to-orange-900',
  rose: 'from-rose-600 to-orange-700 dark:from-rose-800 dark:to-orange-900',
  cyan: 'from-sky-600 to-blue-700 dark:from-sky-800 dark:to-blue-900',
};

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
    studentName,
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

  const handleDeleteExam = async (exam: Exam) => {
    if (
      window.confirm(
        `Vuoi eliminare l'esame "${exam.name}" insieme ai suoi capitoli, schede e conversazioni?`
      )
    ) {
      await deleteExam(exam.id);
      await refreshExams();
      await refreshMaterials();
    }
  };

  const handleMaterialClick = (m: Material) => {
    setActiveMaterial(m);
    navigateTo('unit-hub');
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
    ? EXAM_GRADIENTS[activeExam.color] || EXAM_GRADIENTS.blue
    : EXAM_GRADIENTS.blue;

  return (
    <div className="flex-1 p-4 safe-page-bottom relative font-sans max-w-3xl mx-auto w-full min-w-0">
      {studentName && (
        <p className="text-xs font-bold text-muted-foreground mb-3 px-1">
          Bentornato, <span className="text-foreground">{studentName}</span>
        </p>
      )}

      {/* WORKSPACE MULTI-ESAME */}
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
          onClick={() => navigateTo('wizard')}
          className="shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold border border-dashed border-primary/50 text-primary bg-primary/5 hover:bg-primary/10 transition-all cursor-pointer flex items-center gap-1.5"
        >
          <PlusSignIcon size={14} strokeWidth={2.2} />
          <span>Nuovo Esame</span>
        </button>
      </div>

      {/* STATO VUOTO INIZIALE */}
      {exams.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 px-5 text-center rounded-3xl bg-card border border-border/50 shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
            <BookOpen01Icon size={30} />
          </div>
          <h2 className="font-heading font-extrabold text-xl text-foreground mb-2">
            Nessun esame configurato
          </h2>
          <p className="text-sm text-muted-foreground max-w-sm mb-6">
            Imposta il tuo primo esame scegliendo materia, data dell’appello, obiettivo voto e materiali di studio.
          </p>
          <button
            onClick={() => navigateTo('wizard')}
            className="px-6 py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-lg flex items-center gap-2 cursor-pointer"
          >
            <PlusSignIcon size={16} />
            <span>Inizia Nuovo Esame</span>
          </button>
        </div>
      ) : (
        <>
          {activeExam && (
            <div
              className={`mb-6 p-5 rounded-[2rem] bg-gradient-to-br ${gradientClass} text-white shadow-lg relative overflow-hidden select-none border border-white/15`}
            >
              <div className="flex items-start justify-between gap-2 relative z-10 mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15">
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
                    onClick={() => navigateTo('exam-edit')}
                    className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-all cursor-pointer"
                    title="Modifica esame"
                    aria-label="Modifica esame"
                  >
                    <Edit01Icon size={15} />
                  </button>
                  <button
                    onClick={() => handleDeleteExam(activeExam)}
                    className="p-2 rounded-xl bg-white/15 hover:bg-rose-500/80 transition-all cursor-pointer"
                    title="Elimina esame"
                    aria-label="Elimina esame"
                  >
                    <Trash01Icon size={15} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 relative z-10 mb-4">
                <div className="p-2.5 rounded-2xl bg-white/12 border border-white/10">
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

                <div className="p-2.5 rounded-2xl bg-white/12 border border-white/10">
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

                <div className="p-2.5 rounded-2xl bg-white/12 border border-white/10 flex flex-col justify-between">
                  <span className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-white/75">
                    <FireIcon size={11} className="fill-orange-300 text-orange-300" />
                    Da ripassare
                  </span>
                  <span className="block text-sm font-black mt-0.5">{dueCount} carte</span>
                  <span className="block text-[9px] text-white/75">Serie: {stats.streak}g</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 relative z-10">
                <button
                  onClick={() => navigateTo('detail')}
                  className="py-2.5 px-3 rounded-2xl bg-white text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
                >
                  <Calendar01Icon size={14} />
                  <span>Percorso di Studio</span>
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

          <div className="flex items-center justify-between mb-4">
            <h3 className="font-heading font-bold text-lg text-foreground">
              Unità e Capitoli
            </h3>
            <span className="text-xs text-muted-foreground font-sans">
              {examMaterials.length} {examMaterials.length === 1 ? 'unità' : 'unità'}
            </span>
          </div>

          {examMaterials.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center px-4 rounded-3xl bg-card border border-border/40">
              <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-3">
                <BookOpen01Icon size={28} strokeWidth={1.5} />
              </div>
              <h4 className="font-heading font-bold text-base mb-1.5 text-foreground">
                Nessun materiale caricato
              </h4>
              <p className="text-xs text-muted-foreground max-w-[280px] mb-5">
                Carica dispense, slide o appunti per iniziare subito le lezioni e i quiz.
              </p>
              <button
                onClick={() => navigateTo('upload')}
                className="flex items-center gap-2 px-5 py-3 bg-primary text-primary-foreground font-bold rounded-2xl shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer text-xs"
              >
                <PlusSignIcon size={16} strokeWidth={2.2} />
                Carica Materiale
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
                            <Tick01Icon size={10} /> Completato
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
                      <span>{m.clozeItems?.length || 0} completamenti</span>
                      <span>•</span>
                      <span>{m.oralQuestions?.length || 0} orali</span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-muted-foreground">Padronanza</span>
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
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <button
        onClick={() => navigateTo('upload')}
        className="fixed bottom-24 right-5 md:right-[calc(50%-300px)] z-40 flex items-center justify-center w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-2xl hover:scale-110 active:scale-90 transition-all cursor-pointer"
        aria-label="Carica nuovo materiale"
        title="Carica nuovo materiale"
      >
        <PlusSignIcon size={24} strokeWidth={2.5} />
      </button>
    </div>
  );
};
