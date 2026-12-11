import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { getStudentName, incrementFocusSessions, updateMaterial } from '../../../db/db';
import { syncPushMetadata } from '../../../services/push';
import { getOrCreateSyncPin } from '../../../services/sync';
import { Material } from '../../../types';
import {
  Calendar01Icon,
  HourglassIcon,
  Tick01Icon,
  SparklesIcon,
  ZapIcon,
  BookOpen01Icon,
} from '@/components/ui/icons';

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(528, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.8);
  } catch {
    // Ignora se audio bloccato
  }
}

function computeDaysRemaining(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export const PlannerView: React.FC = () => {
  const {
    exams,
    activeExam,
    setActiveExamId,
    examMaterials,
    setActiveMaterial,
    refreshMaterials,
    refreshStats,
    navigateTo,
    stats,
  } = useApp();

  // Timer "Avvio Rapido" anti-procrastinazione (default 10 minuti)
  const [presetMinutes, setPresetMinutes] = useState<number>(10);
  const [secondsLeft, setSecondsLeft] = useState<number>(10 * 60);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [justFinished, setJustFinished] = useState<boolean>(false);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setTimerRunning(false);
          setJustFinished(true);
          playGentleChime();
          incrementFocusSessions();
          refreshStats();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning]);

  const selectPreset = (mins: number) => {
    setTimerRunning(false);
    setJustFinished(false);
    setPresetMinutes(mins);
    setSecondsLeft(mins * 60);
  };

  const plan = useMemo(() => {
    const writtenDays = activeExam ? computeDaysRemaining(activeExam.writtenDate) : null;
    const oralDays = activeExam ? computeDaysRemaining(activeExam.oralDate) : null;

    const upcomingCandidates = [writtenDays, oralDays].filter(
      (d): d is number => d !== null && d > 0
    );
    const studyDaysLeft =
      upcomingCandidates.length > 0 ? Math.max(1, Math.min(...upcomingCandidates)) : 14;

    const totalPages = Math.max(
      activeExam?.totalPages || 0,
      examMaterials.reduce((acc, m) => acc + (m.pageCount || 15), 0)
    );
    const completedPages = examMaterials
      .filter((m) => m.completed)
      .reduce((acc, m) => acc + (m.pageCount || 15), 0);

    const remainingPages = Math.max(0, totalPages - completedPages);
    const pagesPerDay =
      remainingPages > 0 ? Math.max(4, Math.ceil(remainingPages / studyDaysLeft)) : 0;

    const nextChapter: Material | null =
      examMaterials.find((m) => !m.completed) || examMaterials[0] || null;

    const completedCount = examMaterials.filter((m) => m.completed).length;

    return {
      writtenDays,
      oralDays,
      studyDaysLeft,
      totalPages,
      completedPages,
      remainingPages,
      pagesPerDay,
      nextChapter,
      completedCount,
    };
  }, [activeExam, examMaterials]);

  // Sincronizza silenziosamente il piano giornaliero con l'eventuale iscrizione Push attiva
  useEffect(() => {
    if (!activeExam) return;
    const username = getStudentName() || 'Studente';
    syncPushMetadata({
      username,
      examId: activeExam.id,
      examName: activeExam.name,
      materialId: plan.nextChapter?.id,
      todayChapter: plan.nextChapter?.title || 'Ripasso rapido',
      todayPages: plan.pagesPerDay || 10,
      syncPin: getOrCreateSyncPin(),
    });
  }, [activeExam?.id, plan.nextChapter?.id, plan.pagesPerDay]);

  const handleToggleComplete = async (m: Material) => {
    await updateMaterial({ ...m, completed: !m.completed });
    await refreshMaterials();
  };

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="flex-1 p-4 safe-page-bottom font-sans max-w-md md:max-w-2xl mx-auto w-full space-y-5">
      {/* SELETTORE ESAME */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {exams.map((ex) => {
          const active = activeExam?.id === ex.id;
          return (
            <button
              key={ex.id}
              onClick={() => setActiveExamId(ex.id)}
              className={`shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold border transition-all cursor-pointer ${
                active
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-card text-muted-foreground border-border/50 hover:text-foreground'
              }`}
            >
              {ex.name}
            </button>
          );
        })}
      </div>

      {/* OBIETTIVO DI OGGI */}
      {activeExam && (
        <div className="p-5 rounded-3xl bg-gradient-to-br from-emerald-600 to-teal-700 dark:from-emerald-800 dark:to-teal-900 text-white shadow-lg space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15">
              Obiettivo di Oggi
            </span>
            <span className="text-xs font-bold text-white/85 flex items-center gap-1">
              <Calendar01Icon size={13} />
              {plan.studyDaysLeft} giorni utili al prossimo appello
            </span>
          </div>

          <h2 className="font-heading font-black text-xl leading-snug">
            {plan.pagesPerDay > 0
              ? `Oggi: ${plan.pagesPerDay} pagine${
                  plan.nextChapter ? ` · ${plan.nextChapter.title}` : ''
                }`
              : 'Programma completato! Oggi fai solo ripasso leggero.'}
          </h2>

          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between text-[11px] font-bold text-white/85">
              <span>Avanzamento pagine ({plan.completedPages} / {plan.totalPages})</span>
              <span>
                {plan.totalPages > 0
                  ? Math.min(100, Math.round((plan.completedPages / plan.totalPages) * 100))
                  : 0}
                %
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/20 overflow-hidden">
              <div
                className="h-full bg-white rounded-full transition-all duration-500"
                style={{
                  width: `${
                    plan.totalPages > 0
                      ? Math.min(100, Math.round((plan.completedPages / plan.totalPages) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {plan.nextChapter && (
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => {
                  setActiveMaterial(plan.nextChapter);
                  navigateTo('lesson');
                }}
                className="flex-1 py-2.5 rounded-2xl bg-white text-slate-900 font-bold text-xs cursor-pointer hover:scale-[1.01] transition-all"
              >
                Apri Lezione Guidata
              </button>
              <button
                onClick={() => {
                  setActiveMaterial(plan.nextChapter);
                  navigateTo('quiz');
                }}
                className="flex-1 py-2.5 rounded-2xl bg-white/15 border border-white/25 text-white font-bold text-xs cursor-pointer hover:bg-white/25 transition-all"
              >
                Quiz Rapido (3 min)
              </button>
            </div>
          )}
        </div>
      )}

      {/* TIMER "AVVIO RAPIDO" ANTI-PROCRASTINAZIONE */}
      <div className="p-5 rounded-3xl bg-card border border-border/50 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-primary uppercase tracking-wider">
              <ZapIcon size={14} />
              <span>Avvio Rapido Anti-Procrastinazione</span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Prometti a te stesso solo {presetMinutes} minuti: iniziare è l’80% della fatica.
            </p>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-muted text-foreground">
            {stats.focusSessionsCompleted ?? 0} sessioni
          </span>
        </div>

        <div className="flex items-center justify-center py-2">
          <div className="text-5xl font-black font-mono tracking-tight text-foreground">
            {mm}:{ss}
          </div>
        </div>

        {justFinished && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300 text-center">
            Grande! Hai completato un blocco di Avvio Rapido senza distrarti.
          </div>
        )}

        <div className="flex justify-center gap-2">
          {[5, 10, 25].map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => selectPreset(mins)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                presetMinutes === mins
                  ? 'bg-primary/15 border-primary/40 text-primary'
                  : 'bg-muted/50 border-border/40 text-muted-foreground'
              }`}
            >
              {mins} min
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setJustFinished(false);
              if (secondsLeft === 0) setSecondsLeft(presetMinutes * 60);
              setTimerRunning((prev) => !prev);
            }}
            className="py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
          >
            <HourglassIcon size={14} />
            <span>{timerRunning ? 'Metti in Pausa' : 'Inizia Adesso'}</span>
          </button>
          <button
            type="button"
            onClick={() => selectPreset(presetMinutes)}
            className="py-3 rounded-2xl bg-muted text-foreground font-bold text-xs cursor-pointer"
          >
            Azzera Timer
          </button>
        </div>
      </div>

      {/* TABELLA DI MARCIA CAPITOLI */}
      <div className="p-5 rounded-3xl bg-card border border-border/50 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-heading font-bold text-sm text-foreground flex items-center gap-2">
            <BookOpen01Icon size={16} className="text-primary" />
            <span>Tabella di Marcia Capitoli</span>
          </h3>
          <span className="text-xs font-bold text-muted-foreground">
            {plan.completedCount}/{examMaterials.length} completati
          </span>
        </div>

        {examMaterials.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4 text-center">
            Carica almeno un capitolo in questo esame per pianificare lo studio giorno per giorno.
          </p>
        ) : (
          <div className="space-y-2">
            {examMaterials.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-2xl border border-border/50 bg-background/60 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => handleToggleComplete(m)}
                  className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                    m.completed
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : 'border-border bg-card'
                  }`}
                  aria-label="Segna completato"
                >
                  {m.completed && <Tick01Icon size={13} strokeWidth={2.5} />}
                </button>

                <div
                  onClick={() => {
                    setActiveMaterial(m);
                    navigateTo('unit-hub');
                  }}
                  className="flex-1 min-w-0 cursor-pointer"
                >
                  <p
                    className={`text-xs font-bold truncate ${
                      m.completed ? 'line-through text-muted-foreground' : 'text-foreground'
                    }`}
                  >
                    {m.title}
                  </p>
                  <span className="text-[10px] text-muted-foreground">
                    {m.pageRange || `${m.pageCount || 15} pagine stimate`}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveMaterial(m);
                    navigateTo('tutor');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-primary/10 text-primary text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <SparklesIcon size={11} />
                  <span>Tutor</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
