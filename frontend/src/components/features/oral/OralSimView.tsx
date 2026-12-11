import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { getCardStates, updateMaterial, updateOralReview } from '../../../db/db';
import { generatePracticeExtras } from '../../../services/api';
import { CardState, OralQuestion } from '../../../types';
import { MixedTextRenderer, RichStudyRenderer } from '../../ui/MathRenderer';
import { SparklesIcon, Tick01Icon, BookOpen02Icon } from '@/components/ui/icons';

const RATING_LABELS: { q: 1 | 2 | 3 | 4 | 5; label: string; sub: string; cls: string }[] = [
  {
    q: 1,
    label: '1',
    sub: 'Vuoto',
    cls: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400',
  },
  {
    q: 2,
    label: '2',
    sub: 'Confusa',
    cls: 'border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-400',
  },
  {
    q: 3,
    label: '3',
    sub: 'Incerta',
    cls: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  {
    q: 4,
    label: '4',
    sub: 'Buona',
    cls: 'border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-400',
  },
  {
    q: 5,
    label: '5',
    sub: 'Da 30L',
    cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
];

export const OralSimView: React.FC = () => {
  const {
    activeMaterial,
    activeExam,
    setActiveMaterial,
    refreshMaterials,
    refreshStats,
    navigateTo,
    goBack,
  } = useApp();

  const [orderedQuestions, setOrderedQuestions] = useState<OralQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [userDraft, setUserDraft] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [lastIntervalMsg, setLastIntervalMsg] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedCount, setCompletedCount] = useState(0);

  useEffect(() => {
    if (!activeMaterial) return;
    const load = async () => {
      const questions = activeMaterial.oralQuestions || [];
      if (questions.length === 0) {
        setOrderedQuestions([]);
        return;
      }
      const states: CardState[] = await getCardStates(activeMaterial.id);
      const map: Record<string, CardState> = {};
      states.forEach((s) => {
        map[s.card_id] = s;
      });
      const now = Date.now();
      const due = questions.filter((q) => !map[q.id] || map[q.id].nextReview <= now);
      const later = questions.filter((q) => map[q.id] && map[q.id].nextReview > now);
      setOrderedQuestions([...due, ...later]);
      setIndex(0);
      setRevealed(false);
      setUserDraft('');
      setCompletedCount(0);
    };
    load();
  }, [activeMaterial?.id, activeMaterial?.oralQuestions?.length]);

  if (!activeMaterial) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-muted-foreground mb-4">Nessun capitolo selezionato.</p>
        <button
          onClick={goBack}
          className="px-5 py-2.5 bg-primary text-primary-foreground rounded-2xl text-xs font-bold cursor-pointer"
        >
          Torna indietro
        </button>
      </div>
    );
  }

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const content =
        activeMaterial.sourceText?.trim() ||
        `${activeMaterial.title}\n${activeMaterial.summary}\n${activeMaterial.concepts
          .map((c) => `${c.term}: ${c.definition}`)
          .join('\n')}`;
      const extras = await generatePracticeExtras({
        title: activeMaterial.title,
        content,
        examName: activeExam?.name,
        difficultyLevel: activeMaterial.difficultyLevel || 'intermedio',
      });
      const updated = {
        ...activeMaterial,
        oralQuestions: extras.oralQuestions,
        clozeItems: activeMaterial.clozeItems?.length
          ? activeMaterial.clozeItems
          : extras.clozeItems,
      };
      await updateMaterial(updated);
      setActiveMaterial(updated);
      await refreshMaterials();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossibile generare le domande d’esame orale.'
      );
    } finally {
      setGenerating(false);
    }
  };

  if (orderedQuestions.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
        <div className="w-16 h-16 rounded-3xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-4">
          <BookOpen02Icon size={30} />
        </div>
        <h2 className="font-heading font-extrabold text-xl text-foreground mb-2">
          Simulazione Esame Orale
        </h2>
        <p className="text-sm text-muted-foreground mb-6">
          Non ci sono ancora domande orali per questo capitolo. Generale dal tuo materiale per allenare esposizione e dimostrazioni.
        </p>
        {error && (
          <div className="mb-4 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}
        <button
          onClick={handleGenerate}
          disabled={generating}
          className="px-6 py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-lg cursor-pointer disabled:opacity-50"
        >
          {generating ? 'Generazione in corso...' : 'Genera Domande Orale'}
        </button>
      </div>
    );
  }

  if (index >= orderedQuestions.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto w-full select-none">
        <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-5 animate-bounce">
          <Tick01Icon size={32} />
        </div>
        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-2">
          Simulazione Orale Completata!
        </h2>
        <p className="text-sm text-muted-foreground mb-4">
          Hai completato {completedCount} domande d’orale. I prossimi ripassi sono stati programmati in base alla tua autovalutazione.
        </p>
        {lastIntervalMsg && (
          <p className="text-xs font-semibold text-primary mb-6">{lastIntervalMsg}</p>
        )}
        <div className="flex flex-col gap-3 w-full max-w-[240px]">
          <button
            onClick={() => {
              setIndex(0);
              setRevealed(false);
              setUserDraft('');
              setCompletedCount(0);
            }}
            className="w-full py-3.5 bg-primary text-primary-foreground font-bold rounded-2xl shadow-md text-sm cursor-pointer"
          >
            Ripeti Simulazione
          </button>
          <button
            onClick={() => navigateTo('unit-hub')}
            className="w-full py-3.5 bg-muted text-foreground font-bold rounded-2xl text-sm cursor-pointer"
          >
            Torna al Capitolo
          </button>
        </div>
      </div>
    );
  }

  const currentQ = orderedQuestions[index];

  const handleRate = async (quality: 1 | 2 | 3 | 4 | 5) => {
    const state = await updateOralReview(currentQ.id, activeMaterial.id, quality);
    refreshStats();
    setCompletedCount((prev) => prev + 1);
    const msg =
      state.intervalDays === 0
        ? 'Ripasso programmato tra 10 minuti.'
        : `Prossimo ripasso tra ${state.intervalDays} ${state.intervalDays === 1 ? 'giorno' : 'giorni'}.`;
    setLastIntervalMsg(msg);
    setRevealed(false);
    setUserDraft('');
    setIndex((prev) => prev + 1);
  };

  return (
    <div className="flex-1 flex flex-col p-4 max-w-md md:max-w-2xl mx-auto w-full font-sans justify-between h-full min-h-0">
      {/* Progress */}
      <div className="select-none">
        <div className="flex justify-between items-center mb-2">
          <span className="text-xs font-bold text-muted-foreground">
            Domanda Orale {index + 1} di {orderedQuestions.length}
          </span>
          {lastIntervalMsg && (
            <span className="text-[11px] font-bold text-primary truncate max-w-[200px]">
              {lastIntervalMsg}
            </span>
          )}
        </div>
        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-amber-500 rounded-full transition-all duration-300"
            style={{ width: `${((index + 1) / orderedQuestions.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto my-4 space-y-4 no-scrollbar pr-1">
        {/* Domanda del professore */}
        <div className="p-5 rounded-3xl bg-card border border-amber-500/25 shadow-sm space-y-2.5">
          <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
            Domanda del Docente
          </span>
          <h3 className="font-heading font-extrabold text-base md:text-lg text-foreground leading-relaxed">
            <MixedTextRenderer text={currentQ.question} />
          </h3>
          {currentQ.followUp && (
            <p className="text-xs text-muted-foreground italic pt-1 border-t border-border/30">
              Possibile rilancio: <MixedTextRenderer text={currentQ.followUp} />
            </p>
          )}
        </div>

        {/* Scaletta / risposta dello studente */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-foreground">
            La tua scaletta o risposta (o esponila ad alta voce):
          </label>
          <textarea
            value={userDraft}
            onChange={(e) => setUserDraft(e.target.value)}
            placeholder="Scrivi i punti chiave, le ipotesi del teorema o la traccia della dimostrazione..."
            rows={4}
            className="w-full px-4 py-3 rounded-2xl border border-border bg-card text-sm focus:outline-none focus:border-primary resize-none"
          />
        </div>

        {!revealed ? (
          <button
            onClick={() => setRevealed(true)}
            className="w-full py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-md hover:scale-[1.01] active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <SparklesIcon size={16} />
            <span>Rivela Risposta Ideale & Punti Chiave</span>
          </button>
        ) : (
          <div className="space-y-4 animate-fade-in">
            {currentQ.keyPoints.length > 0 && (
              <div className="p-4 rounded-2xl bg-emerald-500/8 border border-emerald-500/20 space-y-2">
                <span className="block text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Punti chiave attesi per un voto alto
                </span>
                <ul className="space-y-1.5 list-disc list-inside text-xs sm:text-sm text-foreground/90">
                  {currentQ.keyPoints.map((kp, kIdx) => (
                    <li key={kIdx}>
                      <MixedTextRenderer text={kp} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="p-5 rounded-3xl bg-card border border-border/60 shadow-sm space-y-2">
              <span className="block text-[11px] font-extrabold uppercase tracking-wider text-primary">
                Risposta Modello Strutturata
              </span>
              <div className="text-sm text-foreground/90 leading-relaxed">
                <RichStudyRenderer text={currentQ.idealAnswer} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Autovalutazione (1-5) */}
      {revealed && (
        <div className="pt-2 pb-1 shrink-0 space-y-2 select-none">
          <p className="text-[11px] font-bold text-center text-muted-foreground uppercase tracking-wider">
            Autovalutazione (1 = Da rifare subito · 5 = Esposizione impeccabile)
          </p>
          <div className="grid grid-cols-5 gap-2">
            {RATING_LABELS.map((item) => (
              <button
                key={item.q}
                onClick={() => handleRate(item.q)}
                className={`py-2.5 px-1 rounded-2xl border font-bold flex flex-col items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer ${item.cls}`}
              >
                <span className="text-base font-black leading-none">{item.label}</span>
                <span className="text-[9px] font-semibold mt-1">{item.sub}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
