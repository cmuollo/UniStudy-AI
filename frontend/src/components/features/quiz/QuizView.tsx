import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import {
  getDocument,
  incrementMaterialErrors,
  saveQuizResult,
  updateMaterial,
} from '../../../db/db';
import { generateExtraQuiz } from '../../../services/api';
import { extractDocumentSelectionText } from '../../../services/clientParser';
import { DifficultyLevel, QuizQuestion } from '../../../types';
import { MixedTextRenderer } from '../../ui/MathRenderer';
import {
  ArrowRight01Icon,
  BubbleChatCheckIcon,
  Cancel01Icon,
  HourglassIcon,
  SparklesIcon,
  Tick01Icon,
} from '@/components/ui/icons';

function normalizeQuestionText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

const DIFFICULTY_OPTIONS: { value: DifficultyLevel; label: string }[] = [
  { value: 'base', label: 'Base' },
  { value: 'intermedio', label: 'Intermedio' },
  { value: 'avanzato', label: 'Avanzato' },
];

export const QuizView: React.FC = () => {
  const { activeMaterial, activeExam, setActiveMaterial, navigateTo, refreshMaterials, refreshStats } =
    useApp();

  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentQIndex, setCurrentQIndex] = useState<number>(0);

  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isAnswered, setIsAnswered] = useState<boolean>(false);
  const [score, setScore] = useState<number>(0);
  const [missedConceptIds, setMissedConceptIds] = useState<string[]>([]);

  const [startTime, setStartTime] = useState<number>(Date.now());
  const [timeTakenStr, setTimeTakenStr] = useState<string>('');

  const [difficulty, setDifficulty] = useState<DifficultyLevel>(
    () => activeMaterial?.difficultyLevel || 'intermedio'
  );
  const [generating, setGenerating] = useState<boolean>(false);
  const [quizError, setQuizError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeMaterial) return;
    const activeBatch =
      activeMaterial.quiz.length > 10
        ? activeMaterial.quiz.slice(-10)
        : activeMaterial.quiz;
    setQuestions(activeBatch);
    setDifficulty(activeMaterial.difficultyLevel || 'intermedio');
    setCurrentQIndex(0);
    setScore(0);
    setSelectedOption(null);
    setIsAnswered(false);
    setMissedConceptIds([]);
    setQuizError(null);
    setStartTime(Date.now());
  }, [activeMaterial?.id]);

  if (!activeMaterial) return null;

  const startBatch = (batch: QuizQuestion[]) => {
    setQuestions(batch);
    setCurrentQIndex(0);
    setScore(0);
    setSelectedOption(null);
    setIsAnswered(false);
    setMissedConceptIds([]);
    setStartTime(Date.now());
  };

  const handleGenerateMore = async () => {
    if (generating) return;
    setGenerating(true);
    setQuizError(null);

    try {
      let context = activeMaterial.sourceText?.trim() || '';
      if (!context) {
        const docIds =
          activeMaterial.documentIds && activeMaterial.documentIds.length > 0
            ? activeMaterial.documentIds
            : activeMaterial.documentId
            ? [activeMaterial.documentId]
            : [];
        if (docIds.length > 0) {
          const doc = await getDocument(docIds[0]);
          if (doc && doc.fileType !== 'image') {
            const extracted = await extractDocumentSelectionText(doc, {
              pages: activeMaterial.selectedPages,
              sectionIds: activeMaterial.selectedSectionIds,
            }).catch(() => null);
            if (extracted?.text?.trim()) {
              context = extracted.text.trim();
            }
          }
        }
      }

      if (!context) {
        const lessonBits = activeMaterial.guidedLesson
          ? `${activeMaterial.guidedLesson.intro}\n${activeMaterial.guidedLesson.keyConcepts
              .map((kc) => `${kc.heading}: ${kc.explanation}`)
              .join('\n')}`
          : '';
        context = [
          activeMaterial.title,
          activeMaterial.summary,
          activeMaterial.concepts.map((c) => `${c.term}: ${c.definition}`).join('\n'),
          lessonBits,
        ]
          .filter(Boolean)
          .join('\n\n');
      }

      const generated = await generateExtraQuiz({
        title: activeMaterial.title,
        content: context,
        examName: activeExam?.name,
        difficultyLevel: difficulty,
        existingQuestions: activeMaterial.quiz.map((q) => q.question),
        count: 8,
      });

      const existingSet = new Set(
        activeMaterial.quiz.map((q) => normalizeQuestionText(q.question))
      );
      const uniqueNew = generated.filter((q) => {
        const norm = normalizeQuestionText(q.question);
        if (!norm || existingSet.has(norm)) return false;
        existingSet.add(norm);
        return true;
      });

      if (uniqueNew.length === 0) {
        throw new Error(
          'Nessuna nuova domanda inedita ricevuta. Riprova tra qualche secondo.'
        );
      }

      const updatedMaterial = {
        ...activeMaterial,
        difficultyLevel: difficulty,
        quiz: [...activeMaterial.quiz, ...uniqueNew],
      };

      await updateMaterial(updatedMaterial);
      setActiveMaterial(updatedMaterial);
      await refreshMaterials();
      startBatch(uniqueNew);
    } catch (err) {
      setQuizError(
        err instanceof Error
          ? err.message
          : 'Impossibile generare nuove domande in questo momento.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleOptionSelect = (optionIdx: number) => {
    if (isAnswered) return;
    setSelectedOption(optionIdx);
    setIsAnswered(true);

    const q = questions[currentQIndex];
    if (optionIdx === q.correct) {
      setScore((prev) => prev + 1);
    } else {
      incrementMaterialErrors(activeMaterial.id, 1).catch(() => {});
      const associatedConcept =
        activeMaterial.concepts.find(
          (c) =>
            q.question.toLowerCase().includes(c.term.toLowerCase()) ||
            q.explanation.toLowerCase().includes(c.term.toLowerCase())
        ) || activeMaterial.concepts[0];

      if (associatedConcept) {
        setMissedConceptIds((prev) =>
          prev.includes(associatedConcept.id) ? prev : [...prev, associatedConcept.id]
        );
      }
    }
  };

  const handleNext = async () => {
    if (currentQIndex < questions.length - 1) {
      setCurrentQIndex((prev) => prev + 1);
      setSelectedOption(null);
      setIsAnswered(false);
    } else {
      const durationSeconds = Math.round((Date.now() - startTime) / 1000);
      const minutes = Math.floor(durationSeconds / 60);
      const seconds = durationSeconds % 60;
      setTimeTakenStr(`${minutes > 0 ? `${minutes}m ` : ''}${seconds}s`);

      await saveQuizResult(
        activeMaterial.id,
        score,
        missedConceptIds,
        questions.length
      );
      await refreshMaterials();
      refreshStats();

      setCurrentQIndex((prev) => prev + 1);
    }
  };

  const getOptionLetter = (idx: number) => ['A', 'B', 'C', 'D'][idx];

  const renderDifficultySelector = () => (
    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-card border border-border/60">
      <div className="flex items-center gap-1" role="group" aria-label="Difficoltà quiz">
        {DIFFICULTY_OPTIONS.map((opt) => {
          const active = difficulty === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setDifficulty(opt.value)}
              disabled={generating}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/70'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={handleGenerateMore}
        disabled={generating}
        className="px-3 py-1.5 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/25 text-blue-600 dark:text-blue-400 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
      >
        <SparklesIcon size={13} className={generating ? 'animate-spin' : ''} />
        <span>{generating ? 'Generazione...' : 'Genera nuove domande'}</span>
      </button>
    </div>
  );

  if (questions.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto w-full space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center">
          <BubbleChatCheckIcon size={30} />
        </div>
        <h2 className="font-heading font-extrabold text-xl text-foreground">
          Nessun quiz ancora pronto
        </h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Scegli il livello di difficoltà e genera subito un set di 8 domande a scelta multipla.
        </p>
        {quizError && (
          <p className="text-xs text-rose-500 font-medium">{quizError}</p>
        )}
        <div className="w-full">{renderDifficultySelector()}</div>
        <button
          type="button"
          onClick={() => navigateTo('unit-hub')}
          className="text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
        >
          Torna al livello
        </button>
      </div>
    );
  }

  if (currentQIndex >= questions.length && questions.length > 0) {
    const passingThreshold = Math.ceil(questions.length * 0.7);
    const isPassing = score >= passingThreshold;
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 text-center select-none bg-background font-sans max-w-md mx-auto w-full min-w-0 overflow-y-auto">
        <div className="w-20 h-20 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-5 animate-pulse shrink-0">
          <BubbleChatCheckIcon size={36} className="text-primary" />
        </div>

        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-1 tracking-tight">
          {isPassing ? 'Ottimo Punteggio!' : 'Buon Allenamento!'}
        </h2>
        <p className="text-xs text-muted-foreground mb-5">
          Quiz completato su {questions.length} domande.
        </p>

        <div className="p-6 rounded-[2.5rem] bg-card border border-border shadow-md w-full max-w-[280px] mb-5 flex flex-col items-center justify-center">
          <span className="block text-[10px] font-extrabold text-muted-foreground uppercase tracking-widest mb-1">
            Il tuo punteggio
          </span>
          <span className="text-5xl font-black bg-gradient-to-r from-emerald-600 to-teal-500 bg-clip-text text-transparent dark:from-emerald-400 dark:to-teal-300">
            {score} / {questions.length}
          </span>
          <div className="flex items-center gap-1.5 mt-3 text-xs text-muted-foreground font-semibold">
            <HourglassIcon size={12} />
            <span>Completato in {timeTakenStr}</span>
          </div>
        </div>

        {missedConceptIds.length > 0 ? (
          <div className="w-full max-w-[320px] p-4 rounded-2xl bg-rose-500/5 dark:bg-rose-500/10 border border-rose-500/15 text-left mb-5">
            <h4 className="text-xs font-bold text-rose-600 dark:text-rose-400 mb-2 uppercase tracking-wide">
              Punti da rafforzare
            </h4>
            <ul className="text-xs space-y-1 text-muted-foreground font-medium list-disc list-inside">
              {missedConceptIds.map((cId) => {
                const concept = activeMaterial.concepts.find((c) => c.id === cId);
                return (
                  <li key={cId} className="truncate">
                    {concept ? concept.term : 'Concetto Generale'}
                  </li>
                );
              })}
            </ul>
            <p className="text-[10px] text-muted-foreground/80 mt-2.5 italic leading-relaxed">
              Le flashcard collegate sono state messe in coda per il ripasso rapido.
            </p>
          </div>
        ) : (
          <div className="w-full max-w-[320px] p-4 rounded-2xl bg-emerald-500/5 dark:bg-emerald-500/10 border border-emerald-500/15 text-left mb-5">
            <h4 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-1 uppercase tracking-wide">
              Padronanza Completa!
            </h4>
            <p className="text-xs text-muted-foreground font-medium">
              Hai risposto correttamente a tutte le domande su questo livello.
            </p>
          </div>
        )}

        {quizError && (
          <p className="text-xs text-rose-500 font-medium mb-3">{quizError}</p>
        )}

        <div className="w-full max-w-[320px] mb-4">{renderDifficultySelector()}</div>

        <div className="flex flex-col gap-2.5 w-full max-w-[260px]">
          <button
            type="button"
            onClick={() => startBatch(questions)}
            className="w-full py-3.5 bg-primary text-primary-foreground font-bold rounded-2xl shadow-lg active:scale-95 transition-all cursor-pointer text-sm"
          >
            Ripeti Quiz
          </button>
          <button
            type="button"
            onClick={() => navigateTo('unit-hub')}
            className="w-full py-3.5 bg-muted text-foreground hover:bg-muted/80 font-bold rounded-2xl transition-all cursor-pointer text-sm"
          >
            Torna al Capitolo
          </button>
        </div>
      </div>
    );
  }

  const q = questions[currentQIndex];

  return (
    <div className="flex-1 flex flex-col px-4 py-3 max-w-md md:max-w-xl mx-auto w-full min-w-0 font-sans justify-between relative min-h-0 h-full gap-3">
      <div className="w-full select-none space-y-2.5">
        {renderDifficultySelector()}

        {quizError && (
          <p className="text-xs font-medium text-rose-500 px-1">{quizError}</p>
        )}

        <div className="flex justify-between items-center">
          <span className="text-xs font-bold text-muted-foreground">
            Domanda {currentQIndex + 1} di {questions.length}
          </span>
          <span className="text-xs font-black text-primary">Punteggio: {score}</span>
        </div>

        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-300"
            style={{ width: `${((currentQIndex + 1) / questions.length) * 100}%` }}
          />
        </div>
      </div>

      {q && (
        <div className="flex-grow flex flex-col justify-start overflow-y-auto select-text min-h-0 pr-1 no-scrollbar space-y-3.5">
          <div className="p-4 sm:p-5 rounded-3xl bg-card border border-border/40 shadow-sm flex-shrink-0">
            <h3 className="font-heading font-extrabold text-sm sm:text-base text-foreground leading-relaxed text-center w-full">
              <MixedTextRenderer text={q.question} />
            </h3>
          </div>

          <div className="grid gap-2.5 select-none flex-shrink-0">
            {q.options.map((opt, index) => {
              const isSelected = selectedOption === index;
              const isCorrect = q.correct === index;

              let optStyle = 'border-border/60 hover:border-primary/40 hover:bg-muted/30';
              let letterStyle = 'bg-muted text-muted-foreground';

              if (isAnswered) {
                if (isCorrect) {
                  optStyle =
                    'border-emerald-500/40 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300';
                  letterStyle = 'bg-emerald-500 text-white';
                } else if (isSelected) {
                  optStyle =
                    'border-rose-500/40 bg-rose-500/5 text-rose-700 dark:text-rose-300';
                  letterStyle = 'bg-rose-500 text-white';
                } else {
                  optStyle = 'opacity-50 border-border/40';
                }
              }

              return (
                <button
                  key={index}
                  type="button"
                  data-testid={`quiz-option-${index}`}
                  onClick={() => handleOptionSelect(index)}
                  disabled={isAnswered}
                  className={`w-full p-3.5 sm:p-4 rounded-2xl bg-card border text-left font-bold text-xs transition-all duration-200 active:scale-[0.99] flex items-center justify-between cursor-pointer group ${optStyle}`}
                >
                  <div className="flex items-center gap-3 pr-2 min-w-0 flex-1">
                    <span
                      className={`w-7 h-7 rounded-xl text-xs font-black flex items-center justify-center transition-all shrink-0 ${letterStyle}`}
                    >
                      {getOptionLetter(index)}
                    </span>
                    <span className="leading-snug text-foreground/90 font-medium flex-1 min-w-0 break-words">
                      <MixedTextRenderer text={opt} />
                    </span>
                  </div>

                  {isAnswered && (
                    <div className="flex items-center shrink-0">
                      {isCorrect && (
                        <Tick01Icon size={16} strokeWidth={2.0} className="text-emerald-500" />
                      )}
                      {!isCorrect && isSelected && (
                        <Cancel01Icon size={16} strokeWidth={2.0} className="text-rose-500" />
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {isAnswered && (
            <div className="p-4 rounded-2xl bg-primary/5 dark:bg-primary/10 border border-primary/15 animate-fade-in flex-shrink-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-primary mb-1">
                <SparklesIcon size={14} />
                <span>Spiegazione UniStudy</span>
              </div>
              <div className="text-xs leading-relaxed text-muted-foreground font-medium select-text w-full">
                <MixedTextRenderer text={q.explanation} />
              </div>
            </div>
          )}
        </div>
      )}

      <div className="select-none py-1.5">
        <button
          onClick={handleNext}
          disabled={!isAnswered}
          className="w-full py-3.5 bg-primary text-primary-foreground font-bold rounded-2xl shadow-lg hover:scale-[1.01] active:scale-95 disabled:scale-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 select-none cursor-pointer text-sm"
        >
          {currentQIndex === questions.length - 1 ? 'Vedi Risultato' : 'Prossima Domanda'}
          <ArrowRight01Icon size={16} strokeWidth={2.0} />
        </button>
      </div>
    </div>
  );
};
