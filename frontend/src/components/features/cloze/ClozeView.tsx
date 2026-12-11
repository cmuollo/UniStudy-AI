import React, { useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { generatePracticeExtras } from '../../../services/api';
import { incrementClozeCompleted, incrementMaterialErrors, updateMaterial } from '../../../db/db';
import { MixedTextRenderer } from '../../ui/MathRenderer';
import {
  SparklesIcon,
  Tick01Icon,
  Cancel01Icon,
  ArrowRight01Icon,
  Help02Icon,
} from '@/components/ui/icons';

function normalizeClozeAnswer(val: string): string {
  return val
    .toLowerCase()
    .replace(/\$/g, '')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\/g, '')
    .replace(/\s+/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

const MATH_CHIPS = ['O(', 'Θ(', 'log_2(', 'n\\log n', '\\le', '\\sigma^2', '2^{bh(x)}-1'];

export const ClozeView: React.FC = () => {
  const {
    activeMaterial,
    activeExam,
    setActiveMaterial,
    refreshMaterials,
    refreshStats,
    navigateTo,
    goBack,
  } = useApp();

  const [index, setIndex] = useState(0);
  const [userInput, setUserInput] = useState('');
  const [checked, setChecked] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const items = activeMaterial.clozeItems || [];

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
        clozeItems: extras.clozeItems,
        oralQuestions: activeMaterial.oralQuestions?.length
          ? activeMaterial.oralQuestions
          : extras.oralQuestions,
      };
      await updateMaterial(updated);
      setActiveMaterial(updated);
      await refreshMaterials();
      setIndex(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossibile generare gli esercizi Cloze.'
      );
    } finally {
      setGenerating(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
        <h2 className="font-heading font-extrabold text-xl text-foreground mb-2">
          Esercizi di Completamento
        </h2>
        <p className="text-sm text-muted-foreground mb-6">
          Non ci sono ancora esercizi di completamento in questo capitolo. Puoi generarli subito dal tuo materiale.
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
          {generating ? 'Generazione in corso...' : 'Genera Completamento'}
        </button>
      </div>
    );
  }

  if (index >= items.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto w-full select-none">
        <div className="w-16 h-16 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-5 animate-bounce">
          <Tick01Icon size={32} />
        </div>
        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-2">
          Completamento Terminato!
        </h2>
        <p className="text-sm text-muted-foreground mb-6">
          Hai completato correttamente {correctCount} su {items.length} formule/teoremi chiave.
        </p>
        <div className="flex flex-col gap-3 w-full max-w-[240px]">
          <button
            onClick={() => {
              setIndex(0);
              setCorrectCount(0);
              setUserInput('');
              setChecked(false);
              setShowHint(false);
            }}
            className="w-full py-3.5 bg-primary text-primary-foreground font-bold rounded-2xl shadow-md text-sm cursor-pointer"
          >
            Ripeti Esercizi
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

  const current = items[index];
  const parts = current.statement.split('{{blank}}');

  const handleCheck = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userInput.trim() || checked) return;

    const normUser = normalizeClozeAnswer(userInput);
    const candidates = [current.answer, ...(current.acceptedAnswers || [])].map(
      normalizeClozeAnswer
    );
    const ok = candidates.some((c) => c === normUser);

    setIsCorrect(ok);
    setChecked(true);
    if (ok) {
      setCorrectCount((prev) => prev + 1);
    } else {
      incrementMaterialErrors(activeMaterial.id, 1).catch(() => {});
    }
    incrementClozeCompleted(1);
    refreshMaterials();
    refreshStats();
  };

  const handleMarkEquivalent = () => {
    if (!isCorrect) {
      setIsCorrect(true);
      setCorrectCount((prev) => prev + 1);
    }
  };

  const handleNext = () => {
    setIndex((prev) => prev + 1);
    setUserInput('');
    setChecked(false);
    setIsCorrect(false);
    setShowHint(false);
  };

  return (
    <div className="flex-1 flex flex-col p-4 max-w-md md:max-w-xl mx-auto w-full font-sans justify-between h-full min-h-0">
      {/* Progress */}
      <div className="select-none">
        <div className="flex justify-between items-center mb-2">
          <span className="text-xs font-bold text-muted-foreground">
            Esercizio {index + 1} di {items.length}
          </span>
          <span className="text-xs font-black text-blue-600 dark:text-blue-400">
            Corretti: {correctCount}
          </span>
        </div>
        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-500 rounded-full transition-all duration-300"
            style={{ width: `${((index + 1) / items.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto my-4 space-y-4 no-scrollbar pr-1">
        <div className="p-5 rounded-3xl bg-card border border-border/50 shadow-sm text-base leading-relaxed text-foreground">
          <MixedTextRenderer text={parts[0] || ''} />
          <span className="inline-block mx-1.5 px-3 py-0.5 rounded-xl bg-blue-500/15 border border-blue-500/40 text-blue-700 dark:text-blue-300 font-mono text-sm font-bold">
            {checked ? <MixedTextRenderer text={current.answer} /> : userInput.trim() || '___'}
          </span>
          <MixedTextRenderer text={parts[1] || ''} />
        </div>

        <form onSubmit={handleCheck} className="space-y-3">
          <input
            type="text"
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            disabled={checked}
            placeholder="Scrivi il termine, la complessità o la formula mancante..."
            className="w-full px-4 py-3.5 rounded-2xl border border-border bg-card text-sm font-mono focus:outline-none focus:border-primary"
          />

          {!checked && (
            <div className="flex flex-wrap gap-1.5">
              {MATH_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setUserInput((prev) => prev + chip)}
                  className="px-2.5 py-1 rounded-xl bg-muted hover:bg-muted/80 text-xs font-mono text-foreground cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {!checked && (
            <div className="flex gap-2">
              {current.hint && (
                <button
                  type="button"
                  onClick={() => setShowHint((prev) => !prev)}
                  className="px-4 py-3 rounded-2xl bg-muted text-foreground font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Help02Icon size={14} />
                  <span>Suggerimento</span>
                </button>
              )}
              <button
                type="submit"
                disabled={!userInput.trim()}
                className="flex-1 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-xs disabled:opacity-40 cursor-pointer shadow-md"
              >
                Verifica Risposta
              </button>
            </div>
          )}
        </form>

        {showHint && current.hint && !checked && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-foreground">
            <strong>Suggerimento:</strong> <MixedTextRenderer text={current.hint} />
          </div>
        )}

        {checked && (
          <div
            className={`p-4 rounded-2xl border space-y-2.5 ${
              isCorrect
                ? 'bg-emerald-500/10 border-emerald-500/30'
                : 'bg-rose-500/10 border-rose-500/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-extrabold flex items-center gap-1.5 ${
                  isCorrect
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {isCorrect ? <Tick01Icon size={15} /> : <Cancel01Icon size={15} />}
                {isCorrect ? (
                  'Esatto!'
                ) : (
                  <span>
                    Risposta attesa: <MixedTextRenderer text={current.answer} />
                  </span>
                )}
              </span>

              {!isCorrect && (
                <button
                  type="button"
                  onClick={handleMarkEquivalent}
                  className="text-[11px] font-bold underline text-foreground cursor-pointer"
                >
                  Considera equivalente
                </button>
              )}
            </div>

            <div className="text-xs text-foreground/85 leading-relaxed">
              <div className="flex items-center gap-1 text-primary font-bold mb-1">
                <SparklesIcon size={12} />
                <span>Spiegazione</span>
              </div>
              <MixedTextRenderer text={current.explanation} />
            </div>
          </div>
        )}
      </div>

      {/* Next Button */}
      <div className="py-2 shrink-0">
        <button
          onClick={handleNext}
          disabled={!checked}
          className="w-full py-4 bg-primary text-primary-foreground font-bold rounded-2xl shadow-lg disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm cursor-pointer"
        >
          <span>{index === items.length - 1 ? 'Vedi Riepilogo' : 'Prossimo Esercizio'}</span>
          <ArrowRight01Icon size={16} />
        </button>
      </div>
    </div>
  );
};
