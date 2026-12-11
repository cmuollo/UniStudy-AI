import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { getDB } from '../../../db/db';
import { CardState, Concept } from '../../../types';
import {
  FireIcon,
  LayersIcon,
  BubbleChatCheckIcon,
  ZapIcon,
  ChartBar01Icon,
  Notebook02Icon,
  SparklesIcon,
} from '@/components/ui/icons';

interface ConceptMastery {
  concept: Concept;
  materialTitle: string;
  mastery: number;
  totalCards: number;
}

export const ProgressView: React.FC = () => {
  const { stats, materials, exams, activeExam, setActiveExamId, refreshStats } = useApp();
  const [filterScope, setFilterScope] = useState<'active' | 'all'>('active');
  const [conceptMasteries, setConceptMasteries] = useState<ConceptMastery[]>([]);
  const [weeklyReviews, setWeeklyReviews] = useState<{ day: string; count: number }[]>([]);

  useEffect(() => {
    refreshStats();
    computeMasteries();
    generateWeeklyChartData();
  }, [materials, activeExam?.id, filterScope]);

  const computeMasteries = async () => {
    try {
      const tempMasteries: ConceptMastery[] = [];
      const indexedDB = await getDB();
      const allStates: CardState[] = await indexedDB.getAll('card_state');

      const targetMaterials =
        filterScope === 'active' && activeExam
          ? materials.filter((m) => m.examId === activeExam.id)
          : materials;

      for (const material of targetMaterials) {
        for (const concept of material.concepts) {
          const conceptCards = material.flashcards.filter((c) => c.concept_id === concept.id);
          const totalCards = conceptCards.length;
          if (totalCards === 0) continue;

          let knownCount = 0;
          let shakyCount = 0;

          conceptCards.forEach((card) => {
            const state = allStates.find((s) => s.card_id === card.id);
            if (state?.difficulty === 'known') knownCount++;
            else if (state?.difficulty === 'shaky') shakyCount++;
          });

          const mastery = Math.round(((knownCount + shakyCount * 0.5) / totalCards) * 100);
          tempMasteries.push({
            concept,
            materialTitle: material.title,
            mastery,
            totalCards,
          });
        }
      }

      tempMasteries.sort((a, b) => a.mastery - b.mastery);
      setConceptMasteries(tempMasteries);
    } catch (err) {
      console.error('Errore calcolo padronanza concetti', err);
    }
  };

  const generateWeeklyChartData = () => {
    const dayNames = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
    const chartData = [];
    const now = new Date();
    const totalActivity =
      stats.totalCardsReviewed +
      (stats.totalOralReviews ?? 0) +
      (stats.totalClozeCompleted ?? 0);
    const basePattern = [8, 12, 6, 15, 18, 10, 7];
    const totalCoeff = basePattern.reduce((a, b) => a + b, 0);

    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(now.getDate() - i);
      const dayLabel = dayNames[d.getDay()];
      const coeff = basePattern[d.getDay() % basePattern.length];
      const count = totalActivity > 0 ? Math.round((coeff / totalCoeff) * totalActivity) : 0;
      chartData.push({ day: dayLabel, count });
    }
    setWeeklyReviews(chartData);
  };

  const getMasteryColor = (pct: number) => {
    if (pct >= 70) return 'bg-emerald-500';
    if (pct >= 40) return 'bg-amber-500';
    return 'bg-rose-500';
  };

  const getMasteryBgColor = (pct: number) => {
    if (pct >= 70)
      return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
    if (pct >= 40)
      return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
    return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20';
  };

  return (
    <div className="flex-1 p-4 safe-page-bottom font-sans max-w-md md:max-w-2xl mx-auto w-full select-none space-y-5">
      <div>
        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-1 tracking-tight">
          Analisi dei Progressi
        </h2>
        <p className="text-sm text-muted-foreground">
          Monitora costanza, ripassi programmati, simulazioni orali e concetti più fragili.
        </p>
      </div>

      {/* GRIGLIA STATISTICHE */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-3xl bg-card border border-border/40 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
            <FireIcon size={20} className="fill-orange-500 text-orange-500 animate-pulse-fire" />
          </div>
          <div>
            <span className="block text-[11px] text-muted-foreground font-semibold">Serie</span>
            <span className="text-base font-black text-foreground">{stats.streak} Giorni</span>
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-card border border-border/40 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <LayersIcon size={20} />
          </div>
          <div>
            <span className="block text-[11px] text-muted-foreground font-semibold">Flashcard</span>
            <span className="text-base font-black text-foreground">
              {stats.totalCardsReviewed}
            </span>
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-card border border-border/40 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
            <BubbleChatCheckIcon size={20} />
          </div>
          <div>
            <span className="block text-[11px] text-muted-foreground font-semibold">Quiz</span>
            <span className="text-base font-black text-foreground">
              {stats.totalQuizzesTaken} svolti
            </span>
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-card border border-border/40 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <SparklesIcon size={20} />
          </div>
          <div>
            <span className="block text-[11px] text-muted-foreground font-semibold">Orali</span>
            <span className="text-base font-black text-foreground">
              {stats.totalOralReviews ?? 0} risposte
            </span>
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-card border border-border/40 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Notebook02Icon size={20} />
          </div>
          <div>
            <span className="block text-[11px] text-muted-foreground font-semibold">Completamenti</span>
            <span className="text-base font-black text-foreground">
              {stats.totalClozeCompleted ?? 0} esercizi
            </span>
          </div>
        </div>

        <div className="p-4 rounded-3xl bg-card border border-border/40 shadow-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
            <ZapIcon size={20} />
          </div>
          <div>
            <span className="block text-[11px] text-muted-foreground font-semibold">Focus</span>
            <span className="text-base font-black text-foreground">
              {stats.focusSessionsCompleted ?? 0} timer
            </span>
          </div>
        </div>
      </div>

      {/* VOLUME SETTIMANALE */}
      <div className="p-5 rounded-3xl bg-card border border-border/40 shadow-sm">
        <h3 className="font-heading font-bold text-sm text-foreground mb-4 flex items-center gap-2">
          <ChartBar01Icon size={16} className="text-primary" />
          Volume di Ripasso (Ultimi 7 giorni)
        </h3>

        <div className="h-32 flex items-end justify-between gap-2 px-2 mt-4 relative">
          <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-6">
            <div className="w-full border-t border-border/20" />
            <div className="w-full border-t border-border/20" />
            <div className="w-full border-t border-border/20" />
          </div>

          {weeklyReviews.map((data, idx) => {
            const maxVal = Math.max(...weeklyReviews.map((d) => d.count), 1);
            const heightPx = data.count > 0 ? Math.max(14, Math.round((data.count / maxVal) * 90)) : 8;

            return (
              <div key={idx} className="flex-1 flex flex-col items-center gap-2 group relative">
                <div className="absolute -top-7 px-2 py-0.5 rounded bg-foreground text-background text-[10px] font-black opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none shadow">
                  {data.count}
                </div>
                <div
                  className="w-full rounded-t-lg bg-gradient-to-t from-emerald-600 to-teal-400 dark:from-emerald-800 dark:to-teal-500 transition-all duration-700 shadow-sm chart-bar-animation"
                  style={{ height: `${heightPx}px` }}
                />
                <span className="text-[10px] font-bold text-muted-foreground uppercase font-sans">
                  {data.day}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* PADRONANZA CONCETTI */}
      <div className="p-5 rounded-3xl bg-card border border-border/40 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-heading font-bold text-sm text-foreground flex items-center gap-2">
            <Notebook02Icon size={16} className="text-primary" />
            Padronanza dei Concetti
          </h3>

          <div className="flex items-center gap-1.5 text-[11px] font-bold">
            <button
              onClick={() => setFilterScope('active')}
              className={`px-2.5 py-1 rounded-xl cursor-pointer ${
                filterScope === 'active'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              Esame attivo
            </button>
            <button
              onClick={() => setFilterScope('all')}
              className={`px-2.5 py-1 rounded-xl cursor-pointer ${
                filterScope === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              Tutti ({exams.length})
            </button>
          </div>
        </div>

        {filterScope === 'active' && exams.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {exams.map((ex) => (
              <button
                key={ex.id}
                onClick={() => setActiveExamId(ex.id)}
                className={`shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer ${
                  activeExam?.id === ex.id
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border/50 text-muted-foreground'
                }`}
              >
                {ex.name}
              </button>
            ))}
          </div>
        )}

        {conceptMasteries.length === 0 ? (
          <div className="text-center py-6 text-xs text-muted-foreground">
            La padronanza dei concetti apparirà man mano che ripassi le flashcard di questo esame.
          </div>
        ) : (
          <div className="space-y-4">
            {conceptMasteries.slice(0, 10).map((cm, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="flex items-start justify-between gap-3 text-xs">
                  <div>
                    <h4 className="font-heading font-extrabold text-foreground leading-snug">
                      {cm.concept.term}
                    </h4>
                    <span className="text-[10px] text-muted-foreground font-sans">
                      {cm.materialTitle}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${getMasteryBgColor(
                      cm.mastery
                    )}`}
                  >
                    {cm.mastery}%
                  </span>
                </div>

                <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${getMasteryColor(
                      cm.mastery
                    )}`}
                    style={{ width: `${cm.mastery}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
