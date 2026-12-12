import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { getAllCardStates, getAllQuizHistory, updateMaterial } from '../../../db/db';
import { CardState, Material, QuizHistory } from '../../../types';
import {
  ArrowRight01Icon,
  BookOpen01Icon,
  ChartBar01Icon,
  Edit01Icon,
  FireIcon,
  Help02Icon,
  LayersIcon,
  PlusSignIcon,
  SparklesIcon,
  Tick01Icon,
  ZapIcon,
} from '@/components/ui/icons';

function computeDaysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export const ExamPathView: React.FC = () => {
  const {
    activeExam,
    examMaterials,
    activeMaterial,
    setActiveMaterial,
    navigateTo,
    refreshMaterials,
    studentName,
  } = useApp();

  const [tab, setTab] = useState<'path' | 'progress'>('path');
  const [unitMetrics, setUnitMetrics] = useState<
    Record<
      string,
      {
        mastery: number;
        known: number;
        totalCards: number;
        bestQuiz: number | null;
        bestQuizTotal: number;
        quizzesDone: number;
      }
    >
  >({});

  useEffect(() => {
    const loadMetrics = async () => {
      try {
        const [allStates, allQuizzes]: [CardState[], QuizHistory[]] = await Promise.all([
          getAllCardStates(),
          getAllQuizHistory(),
        ]);

        const map: typeof unitMetrics = {};
        for (const m of examMaterials) {
          const states = allStates.filter(
            (s) => s.material_id === m.id && s.itemType !== 'oral'
          );
          const quizzes = allQuizzes.filter((q) => q.material_id === m.id);
          const totalCards = m.flashcards.length;
          let known = 0;
          let shaky = 0;
          states.forEach((s) => {
            if (s.difficulty === 'known') known++;
            else if (s.difficulty === 'shaky') shaky++;
          });
          const mastery = m.completed
            ? Math.max(
                85,
                totalCards > 0 ? Math.round(((known + shaky * 0.5) / totalCards) * 100) : 100
              )
            : totalCards > 0
            ? Math.round(((known + shaky * 0.5) / totalCards) * 100)
            : 0;
          const bestQuizRecord =
            quizzes.length > 0
              ? quizzes.reduce((top, q) => (q.score >= top.score ? q : top))
              : null;
          map[m.id] = {
            mastery,
            known,
            totalCards,
            bestQuiz: bestQuizRecord ? bestQuizRecord.score : null,
            bestQuizTotal: bestQuizRecord?.totalQuestions || m.quiz.length || 8,
            quizzesDone: quizzes.length,
          };
        }
        setUnitMetrics(map);
      } catch (err) {
        console.error('Errore caricamento metriche percorso', err);
      }
    };
    loadMetrics();
  }, [examMaterials]);

  const completedCount = useMemo(
    () => examMaterials.filter((m) => m.completed).length,
    [examMaterials]
  );

  const totalErrors = useMemo(
    () => examMaterials.reduce((acc, m) => acc + (m.errorsCount ?? 0), 0),
    [examMaterials]
  );

  const prepPct = useMemo(() => {
    if (examMaterials.length === 0) return 0;
    const sum = examMaterials.reduce((acc, m) => {
      if (m.completed) return acc + 100;
      const metric = unitMetrics[m.id];
      return acc + (metric ? Math.min(90, metric.mastery) : m.isPlannedOnly ? 0 : 15);
    }, 0);
    return Math.round(sum / examMaterials.length);
  }, [examMaterials, unitMetrics]);

  // Nodo attivo ("A SEGUIRE"): prima unità non completata (escludendo già studiate se ci sono non studiate),
  // oppure ultima unità selezionata se presente e non completata.
  const activeNodeUnit: Material | null = useMemo(() => {
    if (examMaterials.length === 0) return null;
    if (activeMaterial && examMaterials.some((m) => m.id === activeMaterial.id && !m.completed)) {
      return examMaterials.find((m) => m.id === activeMaterial.id) || examMaterials[0];
    }
    const freshPending = examMaterials.find((m) => !m.completed && !m.alreadyStudied);
    if (freshPending) return freshPending;
    const anyPending = examMaterials.find((m) => !m.completed);
    return anyPending || examMaterials[0];
  }, [examMaterials, activeMaterial]);

  if (!activeExam) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
        <p className="text-sm text-muted-foreground mb-4">Seleziona o crea un esame per vedere il percorso.</p>
        <button
          onClick={() => navigateTo('wizard')}
          className="px-6 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm cursor-pointer"
        >
          Crea Esame
        </button>
      </div>
    );
  }

  const nextDays = (() => {
    const candidates = [
      computeDaysUntil(activeExam.writtenDate),
      computeDaysUntil(activeExam.oralDate),
    ].filter((d): d is number => d !== null && d >= 0);
    return candidates.length > 0 ? Math.min(...candidates) : null;
  })();

  const handleOpenUnit = (unit: Material) => {
    setActiveMaterial(unit);
    navigateTo('unit-hub');
  };

  const handleQuickReview = () => {
    const withCards =
      examMaterials.find((m) => !m.isPlannedOnly && m.flashcards.length > 0) || examMaterials[0];
    if (!withCards) {
      navigateTo('upload');
      return;
    }
    setActiveMaterial(withCards);
    navigateTo('flashcards');
  };

  const handleOpenTutor = () => {
    setActiveMaterial(activeNodeUnit || examMaterials[0] || null);
    navigateTo('tutor');
  };

  const handleToggleUnitDone = async (e: React.MouseEvent, unit: Material) => {
    e.stopPropagation();
    const updated = { ...unit, completed: !unit.completed };
    await updateMaterial(updated);
    await refreshMaterials();
  };

  return (
    <div className="flex-1 w-full max-w-5xl mx-auto px-4 pt-3 sm:pt-4 safe-page-bottom font-sans min-w-0 overflow-x-clip">
      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5 sm:gap-6 items-start">
        {/* COLONNA SINISTRA: RIEPILOGO ESAME */}
        <div className="space-y-3 lg:sticky lg:top-20 min-w-0">
          <div className="p-4 sm:p-6 rounded-3xl bg-card border border-border/60 shadow-sm space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-blue-600 dark:text-blue-400 truncate">
                  {activeExam.code || 'ESAME UNIVERSITARIO'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-500/10 border border-blue-500/20 text-[10px] font-extrabold text-blue-600 dark:text-blue-400 shrink-0">
                  Obiettivo {activeExam.targetGrade}
                </span>
              </div>
              <h2 className="font-heading font-extrabold text-xl sm:text-2xl leading-tight text-foreground tracking-tight break-words">
                {activeExam.name}
              </h2>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-blue-500 inline-block shrink-0" />
                <span>
                  Preparazione al{' '}
                  <strong className="text-foreground font-extrabold">{prepPct}%</strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Tick01Icon size={14} className="text-emerald-500 shrink-0" />
                <span>
                  {completedCount === 0
                    ? 'Nessun livello completato'
                    : `${completedCount} su ${examMaterials.length} ${
                        examMaterials.length === 1 ? 'unità completata' : 'unità completate'
                      }`}
                </span>
              </div>
            </div>

            {/* SWITCH SEGMENTATO: PERCORSO / PROGRESSI */}
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-muted/70 border border-border/50">
              <button
                type="button"
                onClick={() => setTab('path')}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  tab === 'path'
                    ? 'bg-card text-foreground shadow-sm border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <LayersIcon size={14} />
                <span>Percorso di studio</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('progress')}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  tab === 'progress'
                    ? 'bg-card text-foreground shadow-sm border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <ChartBar01Icon size={14} />
                <span>Progressi</span>
              </button>
            </div>

            {/* 4 AZIONI RAPIDE CIRCOLARI */}
            <div className="pt-2 border-t border-border/50 grid grid-cols-4 gap-2 text-center">
              <button
                type="button"
                onClick={() => navigateTo('upload')}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="w-11 h-11 rounded-full bg-muted/80 group-hover:bg-blue-500/15 border border-border/60 group-hover:border-blue-500/40 flex items-center justify-center text-foreground group-hover:text-blue-500 transition-all">
                  <PlusSignIcon size={17} />
                </span>
                <span className="text-[10px] font-bold text-muted-foreground group-hover:text-foreground">
                  Materiale
                </span>
              </button>

              <button
                type="button"
                onClick={handleQuickReview}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="w-11 h-11 rounded-full bg-muted/80 group-hover:bg-emerald-500/15 border border-border/60 group-hover:border-emerald-500/40 flex items-center justify-center text-foreground group-hover:text-emerald-500 transition-all">
                  <ZapIcon size={17} />
                </span>
                <span className="text-[10px] font-bold text-muted-foreground group-hover:text-foreground">
                  Ripasso
                </span>
              </button>

              <button
                type="button"
                onClick={handleOpenTutor}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="w-11 h-11 rounded-full bg-muted/80 group-hover:bg-blue-500/15 border border-border/60 group-hover:border-blue-500/40 flex items-center justify-center text-foreground group-hover:text-blue-500 transition-all">
                  <Help02Icon size={17} />
                </span>
                <span className="text-[10px] font-bold text-muted-foreground group-hover:text-foreground">
                  Tutor AI
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigateTo('exam-edit')}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
              >
                <span className="w-11 h-11 rounded-full bg-muted/80 group-hover:bg-amber-500/15 border border-border/60 group-hover:border-amber-500/40 flex items-center justify-center text-foreground group-hover:text-amber-500 transition-all">
                  <Edit01Icon size={17} />
                </span>
                <span className="text-[10px] font-bold text-muted-foreground group-hover:text-foreground">
                  Modifica
                </span>
              </button>
            </div>
          </div>

          {/* CARD STATO ESAME COMPATTA (su desktop o quando espansa) */}
          <button
            type="button"
            onClick={() => navigateTo('planner')}
            className="w-full px-4 py-3 rounded-2xl bg-card border border-border/60 hover:border-blue-500/40 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
                <FireIcon size={17} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-foreground truncate">
                  {nextDays !== null
                    ? nextDays === 0
                      ? 'Esame oggi!'
                      : `Mancano ${nextDays} ${nextDays === 1 ? 'giorno' : 'giorni'} all’appello`
                    : 'Piano di studio attivo'}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {studentName ? `${studentName}, ` : ''}apri il ritmo giornaliero consigliato
                </p>
              </div>
            </div>
            <ArrowRight01Icon size={16} className="text-muted-foreground shrink-0" />
          </button>
        </div>

        {/* COLONNA DESTRA: MAPPA A LIVELLI O TAB PROGRESSI */}
        {tab === 'path' ? (
          <div className="relative flex flex-col items-center min-h-[420px] min-w-0 w-full overflow-x-clip">
            {examMaterials.length === 0 ? (
              <div className="w-full max-w-md p-6 sm:p-8 rounded-3xl bg-card border border-border/60 text-center space-y-4 my-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
                  <BookOpen01Icon size={28} />
                </div>
                <h3 className="font-heading font-extrabold text-lg text-foreground">
                  Nessuna unità nel percorso
                </h3>
                <p className="text-xs text-muted-foreground">
                  Carica dispense, slide o appunti per costruire automaticamente i livelli di questo esame.
                </p>
                <button
                  type="button"
                  onClick={() => navigateTo('upload')}
                  className="px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer"
                >
                  Aggiungi Materiale
                </button>
              </div>
            ) : (
              <>
                <div className="w-full max-w-md mx-auto flex flex-col py-4 pb-8 px-1 relative">
                  {examMaterials.map((unit, idx) => {
                    const isCompleted = !!unit.completed;
                    const isCurrent = activeNodeUnit?.id === unit.id;
                    const isEven = idx % 2 === 0;
                    const hasNext = idx < examMaterials.length - 1;

                    const discBase = isCurrent
                      ? 'bg-gradient-to-b from-blue-400 to-blue-600 border-blue-300/80 text-white shadow-[0_8px_0_#1E40AF,0_14px_30px_rgba(37,99,235,0.45)]'
                      : isCompleted
                      ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 border-emerald-300/70 text-white shadow-[0_6px_0_#047857,0_10px_22px_rgba(16,185,129,0.28)]'
                      : 'bg-card border-border text-muted-foreground hover:text-foreground hover:border-blue-500/50 shadow-[0_6px_0_rgba(15,23,42,0.55)]';

                    const x1 = isEven ? 14 : 86;
                    const x2 = isEven ? 86 : 14;

                    return (
                      <React.Fragment key={unit.id}>
                        <div
                          className={`relative z-10 flex items-center gap-4 sm:gap-5 w-full ${
                            isEven ? 'flex-row pl-2 sm:pl-4' : 'flex-row-reverse pr-2 sm:pr-4'
                          }`}
                        >
                          {/* NODO TATTILE (>= 72px touch target) */}
                          <div className="relative shrink-0">
                            {isCurrent && (
                              <span className="pointer-events-none absolute -inset-2.5 rounded-full border-2 border-blue-500/60 animate-pulse" />
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenUnit(unit)}
                              data-testid={`path-node-${idx}`}
                              className={`relative w-[72px] h-[72px] rounded-full border-2 flex items-center justify-center font-heading font-black text-base transition-all hover:scale-105 active:translate-y-0.5 cursor-pointer ${discBase}`}
                              aria-label={`Apri unità ${unit.title}`}
                            >
                              {isCompleted ? (
                                <Tick01Icon size={26} strokeWidth={2.5} />
                              ) : isCurrent ? (
                                <SparklesIcon size={25} />
                              ) : (
                                <span className="text-base font-black">{idx + 1}</span>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={(e) => handleToggleUnitDone(e, unit)}
                              title={
                                isCompleted ? 'Segna da studiare' : 'Segna completato'
                              }
                              className={`absolute -bottom-1 -right-1 w-7 h-7 rounded-full border flex items-center justify-center text-[10px] font-bold cursor-pointer transition-all shadow-sm ${
                                isCompleted
                                  ? 'bg-emerald-500 border-white text-white'
                                  : 'bg-background border-border text-muted-foreground hover:text-emerald-500'
                              }`}
                            >
                              <Tick01Icon size={12} strokeWidth={2.5} />
                            </button>
                          </div>

                          {/* ETICHETTA LEGGIBILE SENZA TRONCAMENTI NÉ SOVRAPPOSIZIONI */}
                          <button
                            type="button"
                            onClick={() => handleOpenUnit(unit)}
                            className={`flex-1 min-w-0 py-1 cursor-pointer group ${
                              isEven ? 'text-left' : 'text-right'
                            }`}
                          >
                            <div
                              className={`flex flex-wrap items-center gap-1.5 mb-1 ${
                                isEven ? 'justify-start' : 'justify-end'
                              }`}
                            >
                              {isCurrent && (
                                <span className="px-2 py-0.5 rounded-md bg-blue-500/15 border border-blue-500/30 text-[10px] font-extrabold uppercase tracking-wider text-blue-500">
                                  A seguire
                                </span>
                              )}
                              {unit.alreadyStudied && !isCurrent && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-[10px] font-bold uppercase text-emerald-500">
                                  Ripasso
                                </span>
                              )}
                              {unit.pageRange && (
                                <span className="px-2 py-0.5 rounded-md bg-muted text-[10px] font-bold text-muted-foreground">
                                  {unit.pageRange}
                                </span>
                              )}
                            </div>
                            <p
                              className={`text-sm sm:text-base font-bold leading-snug break-words line-clamp-3 group-hover:text-blue-500 transition-colors ${
                                isCurrent
                                  ? 'text-foreground'
                                  : isCompleted
                                  ? 'text-foreground/90'
                                  : 'text-foreground/80'
                              }`}
                            >
                              {unit.title}
                            </p>
                          </button>
                        </div>

                        {/* CONNETTORE CURVO NELLO SPAZIO TRA I LIVELLI (ZERO OVERLAP CON TESTI) */}
                        {hasNext && (
                          <div
                            className="w-full h-11 sm:h-12 relative pointer-events-none select-none my-1"
                            aria-hidden="true"
                          >
                            <svg
                              className="w-full h-full overflow-visible"
                              viewBox="0 0 100 48"
                              preserveAspectRatio="none"
                            >
                              <path
                                d={`M ${x1} 2 C ${x1} 24, ${x2} 24, ${x2} 46`}
                                fill="none"
                                stroke={isCompleted ? '#10B981' : 'currentColor'}
                                strokeWidth="2.5"
                                vectorEffect="non-scaling-stroke"
                                strokeDasharray="5 5"
                                className={isCompleted ? 'opacity-75' : 'text-border opacity-80'}
                              />
                            </svg>
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* CARD FLOATING "CONTINUA" CON MARGINE SICURO SOPRA BOTTOMNAV */}
                {activeNodeUnit && (
                  <div className="w-full max-w-md mt-4 sticky bottom-[calc(6.25rem+env(safe-area-inset-bottom,0px))] z-30">
                    <div className="p-4 rounded-3xl bg-card/95 backdrop-blur-md border border-blue-500/35 shadow-xl space-y-3 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-blue-500/15 text-blue-500 text-[10px] font-extrabold uppercase tracking-wider">
                          A seguire
                        </span>
                        {activeNodeUnit.pageRange && (
                          <span className="px-2.5 py-0.5 rounded-md bg-muted text-muted-foreground text-[10px] font-bold">
                            {activeNodeUnit.pageRange}
                          </span>
                        )}
                      </div>
                      <h3 className="font-heading font-extrabold text-sm sm:text-base text-foreground line-clamp-2 break-words">
                        {activeNodeUnit.title}
                      </h3>
                      <button
                        type="button"
                        onClick={() => handleOpenUnit(activeNodeUnit)}
                        className="w-full py-3.5 rounded-2xl arcade-btn text-sm flex items-center justify-center gap-2"
                      >
                        <span>Continua</span>
                        <ArrowRight01Icon size={16} />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          /* TAB PROGRESSI PER ESAME + TRACCIAMENTO ERRORI */
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-card border border-border/60">
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                  Completamento
                </span>
                <span className="text-xl font-heading font-black text-emerald-500">{prepPct}%</span>
              </div>
              <div className="p-4 rounded-2xl bg-card border border-border/60">
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                  Errori tracciati
                </span>
                <span className="text-xl font-heading font-black text-amber-500">{totalErrors}</span>
              </div>
              <div className="p-4 rounded-2xl bg-card border border-border/60">
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                  Unità pronte
                </span>
                <span className="text-xl font-heading font-black text-blue-500">
                  {examMaterials.filter((m) => !m.isPlannedOnly).length}/{examMaterials.length}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {examMaterials.map((unit, idx) => {
                const m = unitMetrics[unit.id] || {
                  mastery: 0,
                  known: 0,
                  totalCards: unit.flashcards.length,
                  bestQuiz: null,
                  bestQuizTotal: unit.quiz.length || 8,
                  quizzesDone: 0,
                };
                const errCount = unit.errorsCount ?? 0;

                return (
                  <div
                    key={unit.id}
                    onClick={() => handleOpenUnit(unit)}
                    className="p-4 rounded-2xl bg-card border border-border/60 hover:border-blue-500/40 transition-all cursor-pointer space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">
                          Unità {idx + 1} ·{' '}
                          {unit.difficultyLevel === 'avanzato'
                            ? 'Avanzato'
                            : unit.difficultyLevel === 'base'
                            ? 'Base'
                            : 'Intermedio'}
                        </span>
                        <h4 className="font-heading font-bold text-sm text-foreground truncate">
                          {unit.title}
                        </h4>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          unit.completed
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {unit.completed ? 'Completata' : 'In corso'}
                      </span>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          m.mastery >= 70
                            ? 'bg-emerald-500'
                            : m.mastery >= 35
                            ? 'bg-amber-500'
                            : 'bg-blue-500'
                        }`}
                        style={{ width: `${m.mastery}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        Padronanza: <strong className="text-foreground">{m.mastery}%</strong>
                      </span>
                      <span>
                        Errori: <strong className="text-amber-500">{errCount}</strong>
                      </span>
                      <span>
                        Quiz migliore:{' '}
                        <strong className="text-foreground">
                          {m.bestQuiz !== null ? `${m.bestQuiz}/${m.bestQuizTotal}` : '—'}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
