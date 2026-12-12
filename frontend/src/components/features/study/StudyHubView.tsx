import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import {
  deleteMaterial,
  getCardStates,
  getDocument,
  getQuizHistory,
  updateMaterial,
} from '../../../db/db';
import { ingestMaterial, ocrHandwrittenPages } from '../../../services/api';
import {
  compressImageForVision,
  extractDocumentSelectionText,
  renderPdfPageForVision,
} from '../../../services/clientParser';
import { CardState, QuizHistory } from '../../../types';
import { MixedTextRenderer } from '../../ui/MathRenderer';
import {
  SparklesIcon,
  LayersIcon,
  BubbleChatCheckIcon,
  ZapIcon,
  Trash01Icon,
  Calendar01Icon,
  BookOpen02Icon,
  ArrowRight01Icon,
  Tick01Icon,
  Help02Icon,
  Edit01Icon,
} from '@/components/ui/icons';

export const StudyHubView: React.FC = () => {
  const {
    activeMaterial,
    activeExam,
    studentName,
    navigateTo,
    goBack,
    refreshMaterials,
    setActiveMaterial,
  } = useApp();
  const [dueCount, setDueCount] = useState<number>(0);
  const [weakCount, setWeakCount] = useState<number>(0);
  const [oralDueCount, setOralDueCount] = useState<number>(0);
  const [bestScore, setBestScore] = useState<number | null>(null);
  const [bestTotal, setBestTotal] = useState<number>(8);
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeMaterial) return;
    const fetchMaterialDetails = async () => {
      try {
        const states: CardState[] = await getCardStates(activeMaterial.id);
        const history: QuizHistory[] = await getQuizHistory(activeMaterial.id);
        const now = Date.now();

        const flashStates = states.filter((s) => s.itemType !== 'oral');
        const due = flashStates.filter((s) => s.nextReview <= now).length;
        setDueCount(due);

        const weak = flashStates.filter(
          (s) => s.difficulty === 'missed' || s.difficulty === 'shaky'
        ).length;
        setWeakCount(weak);

        const oralStates = states.filter((s) => s.itemType === 'oral');
        const totalOral = activeMaterial.oralQuestions?.length || 0;
        if (oralStates.length > 0) {
          setOralDueCount(oralStates.filter((s) => s.nextReview <= now).length);
        } else {
          setOralDueCount(totalOral);
        }

        if (history.length > 0) {
          const best = history.reduce((top, cur) =>
            cur.score >= top.score ? cur : top
          );
          setBestScore(best.score);
          setBestTotal(best.totalQuestions || activeMaterial.quiz.length || 8);
        } else {
          setBestScore(null);
          setBestTotal(activeMaterial.quiz.length || 8);
        }
      } catch (err) {
        console.error('Errore caricamento dettagli capitolo', err);
      }
    };

    fetchMaterialDetails();
  }, [activeMaterial]);

  if (!activeMaterial) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <p className="text-muted-foreground mb-4 text-sm">Nessun capitolo selezionato.</p>
        <button
          onClick={goBack}
          className="px-5 py-2.5 bg-primary text-primary-foreground rounded-2xl text-xs font-bold cursor-pointer"
        >
          Torna indietro
        </button>
      </div>
    );
  }

  const handleToggleCompleted = async () => {
    const updated = { ...activeMaterial, completed: !activeMaterial.completed };
    await updateMaterial(updated);
    setActiveMaterial(updated);
    await refreshMaterials();
  };

  const handleDelete = async () => {
    if (
      window.confirm(
        `Vuoi eliminare definitivamente "${activeMaterial.title}"? Verranno rimossi flashcard, quiz, esercizi e chat collegate.`
      )
    ) {
      try {
        await deleteMaterial(activeMaterial.id);
        await refreshMaterials();
        navigateTo('detail');
      } catch (err) {
        console.error(err);
        alert('Impossibile eliminare il capitolo.');
      }
    }
  };

  const handlePreparePlannedUnit = async () => {
    if (!activeMaterial || !activeExam || preparing) return;
    setPreparing(true);
    setPrepareError(null);
    try {
      const docIds =
        activeMaterial.documentIds && activeMaterial.documentIds.length > 0
          ? activeMaterial.documentIds
          : activeMaterial.documentId
          ? [activeMaterial.documentId]
          : [];
      let rawText = activeMaterial.sourceText || '';
      let pageCount = activeMaterial.pageCount || 10;
      const pageRange = activeMaterial.pageRange || 'Livello selezionato';

      if (docIds.length > 0) {
        const doc = await getDocument(docIds[0]);
        if (doc) {
          if (doc.sourceCategory === 'handwritten' || doc.fileType === 'image') {
            const images: string[] = [];
            if (doc.fileType === 'image' && doc.blob) {
              images.push(await compressImageForVision(doc.blob));
            } else if (doc.fileType === 'pdf' && doc.blob) {
              const pages = (activeMaterial.selectedPages || [1]).slice(0, 5);
              for (const p of pages) {
                images.push(await renderPdfPageForVision(doc.blob, p));
              }
            }
            if (images.length > 0) {
              rawText = await ocrHandwrittenPages(images, activeExam.name);
            }
          } else {
            const extracted = await extractDocumentSelectionText(doc, {
              pages: activeMaterial.selectedPages,
              sectionIds: activeMaterial.selectedSectionIds,
            });
            if (extracted.text.trim()) {
              rawText = extracted.text;
              pageCount = Math.max(1, extracted.pageCount);
            }
          }
        }
      }

      if (!rawText.trim()) {
        rawText = `Livello di studio: ${activeMaterial.title}. Corso: ${activeExam.name}. Obiettivo voto: ${activeExam.targetGrade}.`;
      }

      const ingested = await ingestMaterial({
        title: activeMaterial.title,
        examId: activeExam.id,
        examName: activeExam.name,
        rawContent: rawText,
        sourceType: 'text',
        difficultyLevel: activeMaterial.difficultyLevel || 'intermedio',
        lessonMode: activeMaterial.lessonMode || 'full',
        studentName: studentName || undefined,
        targetGrade: activeExam.targetGrade,
        pageCount,
        pageRange,
      });

      const updated = {
        ...ingested,
        id: activeMaterial.id,
        unitOrder: activeMaterial.unitOrder,
        alreadyStudied: activeMaterial.alreadyStudied,
        difficultyLevel: activeMaterial.difficultyLevel,
        lessonMode: activeMaterial.lessonMode,
        documentId: activeMaterial.documentId || docIds[0],
        documentIds: docIds,
        selectedPages: activeMaterial.selectedPages,
        selectedSectionIds: activeMaterial.selectedSectionIds,
        errorsCount: activeMaterial.errorsCount ?? 0,
        isPlannedOnly: false,
      };
      await updateMaterial(updated);
      setActiveMaterial(updated);
      await refreshMaterials();
    } catch (err) {
      setPrepareError(
        err instanceof Error ? err.message : 'Impossibile generare i contenuti per questa unità.'
      );
    } finally {
      setPreparing(false);
    }
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const isLevelUngenerated = Boolean(
    activeMaterial.isPlannedOnly ||
      (!activeMaterial.guidedLesson &&
        activeMaterial.flashcards.length === 0 &&
        activeMaterial.quiz.length === 0)
  );

  return (
    <div className="flex-1 px-4 pt-4 safe-page-bottom font-sans max-w-md md:max-w-2xl mx-auto w-full min-w-0">
      {/* TITOLO & METADATI */}
      <div className="mb-5">
        {activeExam && (
          <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-primary/10 text-primary mb-2">
            {activeExam.name} · Obiettivo {activeExam.targetGrade}
          </span>
        )}
        <h2 className="font-heading font-extrabold text-xl md:text-2xl text-foreground mb-2 leading-tight">
          {activeMaterial.title}
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <Calendar01Icon size={13} />
            <span>Caricato il {formatDate(activeMaterial.createdAt)}</span>
          </div>
          {activeMaterial.pageRange && (
            <span className="px-2 py-0.5 rounded-full bg-muted font-semibold text-foreground/80 text-[10px]">
              {activeMaterial.pageRange}
            </span>
          )}
          {activeMaterial.isTruncated && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-semibold text-[10px]">
              Estratto focalizzato
            </span>
          )}
          {activeMaterial.difficultyLevel && (
            <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 font-semibold text-[10px]">
              Livello:{' '}
              {activeMaterial.difficultyLevel === 'avanzato'
                ? 'Avanzato'
                : activeMaterial.difficultyLevel === 'base'
                ? 'Base'
                : 'Intermedio'}
            </span>
          )}
          {(activeMaterial.errorsCount ?? 0) > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 font-bold text-[10px]">
              {activeMaterial.errorsCount} errori registrati
            </span>
          )}
        </div>
      </div>

      {isLevelUngenerated ? (
        <div className="mb-6 p-6 rounded-3xl bg-card border border-blue-500/35 shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/15 text-blue-500 flex items-center justify-center">
            <SparklesIcon size={24} />
          </div>
          <div className="space-y-1.5">
            <h3 className="font-heading font-extrabold text-lg text-foreground">
              Livello pronto per la generazione
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              In un solo passaggio prepari la lezione guidata completa, le flashcard SM-2, 8–10 quiz a crocette e le domande per l’esame orale.
            </p>
          </div>
          {prepareError && (
            <p className="text-xs text-rose-500 font-medium">{prepareError}</p>
          )}
          <button
            type="button"
            onClick={handlePreparePlannedUnit}
            disabled={preparing}
            className="w-full py-3.5 px-4 arcade-btn text-sm disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <SparklesIcon size={16} />
            <span>
              {preparing ? 'Generazione in corso...' : 'Genera Lezione e Materiali'}
            </span>
          </button>
        </div>
      ) : (
        <>
          {/* TOGGLE COMPLETAMENTO */}
          <div className="mb-5">
            <button
              onClick={handleToggleCompleted}
              className={`w-full py-2.5 px-4 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                activeMaterial.completed
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-card border-border/60 text-muted-foreground hover:text-foreground'
              }`}
            >
              <Tick01Icon size={15} />
              <span>
                {activeMaterial.completed
                  ? 'Livello segnato come completato'
                  : 'Segna livello come completato'}
              </span>
            </button>
          </div>

          {/* RIASSUNTO AI */}
          <div className="mb-6 p-5 rounded-3xl bg-card border border-border/40 shadow-sm relative overflow-hidden">
            <div className="flex items-center gap-2 text-xs font-bold text-primary mb-2.5">
              <SparklesIcon size={14} className="animate-pulse" />
              <span className="uppercase tracking-wider">Sintesi del Livello</span>
            </div>
            <div className="font-serif text-sm leading-relaxed text-foreground/90">
              <MixedTextRenderer text={activeMaterial.summary} />
            </div>
          </div>

          {/* MODALITÀ DI STUDIO */}
          <div className="space-y-3">
            <h3 className="font-heading font-bold text-base text-foreground px-1">
              Scegli come studiare
            </h3>

            {/* 1. Lezione Guidata */}
            <button
              onClick={() => navigateTo('lesson')}
              className="w-full flex items-center justify-between p-4 rounded-3xl bg-card border border-border/40 hover:border-blue-500/40 hover:shadow-sm transition-all active:scale-[0.99] group text-left cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <BookOpen02Icon size={22} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-heading font-bold text-sm text-foreground group-hover:text-blue-600 dark:group-hover:text-blue-400">
                    Lezione Guidata
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Spiegazione graduale, intuizione, formule ed errori comuni
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold text-[10px]">
                  {activeMaterial.guidedLesson ? 'Pronta' : 'Genera'}
                </span>
                <ArrowRight01Icon size={16} className="text-muted-foreground/40" />
              </div>
            </button>

            {/* 2. Tutor AI */}
            <button
              onClick={() => navigateTo('tutor')}
              className="w-full flex items-center justify-between p-4 rounded-3xl bg-card border border-border/40 hover:border-cyan-500/40 hover:shadow-sm transition-all active:scale-[0.99] group text-left cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                  <Help02Icon size={22} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-heading font-bold text-sm text-foreground group-hover:text-cyan-600 dark:group-hover:text-cyan-400">
                    Tutor AI
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Sblocca dubbi su formule e dimostrazioni passo-passo
                  </p>
                </div>
              </div>
              <ArrowRight01Icon size={16} className="text-muted-foreground/40 shrink-0" />
            </button>

            {/* 3. Flashcard + Gestisci */}
            <div className="space-y-2">
              <button
                onClick={() => navigateTo('flashcards')}
                className="w-full flex items-center justify-between p-4 rounded-3xl bg-card border border-border/40 hover:border-emerald-500/40 hover:shadow-sm transition-all active:scale-[0.99] group text-left cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <LayersIcon size={22} />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-heading font-bold text-sm text-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                      Flashcard Interattive
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      {activeMaterial.flashcards.length} carte · Ripetizione spaziata
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {dueCount > 0 ? (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500 text-white font-bold text-[10px]">
                      {dueCount} da ripassare
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-muted text-muted-foreground font-bold text-[10px]">
                      In pari
                    </span>
                  )}
                  <ArrowRight01Icon size={16} className="text-muted-foreground/40" />
                </div>
              </button>

              <div className="flex justify-end px-1">
                <button
                  type="button"
                  onClick={() => navigateTo('card-editor')}
                  className="text-[11px] font-bold text-blue-500 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Edit01Icon size={12} />
                  <span>Gestisci o aggiungi flashcard</span>
                </button>
              </div>
            </div>

            {/* 4. Quiz Scritto */}
            <button
              onClick={() => navigateTo('quiz')}
              className="w-full flex items-center justify-between p-4 rounded-3xl bg-card border border-border/40 hover:border-teal-500/40 hover:shadow-sm transition-all active:scale-[0.99] group text-left cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <BubbleChatCheckIcon size={22} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-heading font-bold text-sm text-foreground group-hover:text-teal-600 dark:group-hover:text-teal-400">
                    Quiz Scelta Multipla
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {activeMaterial.quiz.length} domande · Difficoltà adattiva
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {bestScore !== null ? (
                  <span className="px-2.5 py-1 rounded-full bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 font-bold text-[10px]">
                    Record: {bestScore}/{bestTotal}
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-muted text-muted-foreground font-bold text-[10px]">
                    Nuovo
                  </span>
                )}
                <ArrowRight01Icon size={16} className="text-muted-foreground/40" />
              </div>
            </button>

            {/* 5. Simulazione Orale */}
            <button
              onClick={() => navigateTo('oral')}
              className="w-full flex items-center justify-between p-4 rounded-3xl bg-card border border-border/40 hover:border-amber-500/40 hover:shadow-sm transition-all active:scale-[0.99] group text-left cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <SparklesIcon size={22} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-heading font-bold text-sm text-foreground group-hover:text-amber-600 dark:group-hover:text-amber-400">
                    Simulazione Orale
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Domande reali da esame + risposta ideale + autovalutazione 1–5
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold text-[10px]">
                  {oralDueCount > 0 ? `${oralDueCount} pronte` : `${activeMaterial.oralQuestions?.length || 0} dom.`}
                </span>
                <ArrowRight01Icon size={16} className="text-muted-foreground/40" />
              </div>
            </button>

            {/* 6. Ripasso Intensivo */}
            <button
              onClick={() => navigateTo('boss')}
              disabled={weakCount === 0}
              className="w-full flex items-center justify-between p-4 rounded-3xl bg-card border border-border/40 hover:border-orange-500/40 hover:shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-[0.99] group text-left cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <ZapIcon size={22} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-heading font-bold text-sm text-foreground group-hover:text-orange-600 dark:group-hover:text-orange-400">
                    Ripasso Intensivo
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Timer rapido 3s · Colpisci subito i punti deboli
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {weakCount > 0 ? (
                  <span className="px-2.5 py-1 rounded-full bg-orange-500 text-white font-bold text-[10px] animate-pulse">
                    {weakCount} deboli
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-muted text-muted-foreground font-bold text-[10px]">
                    0 deboli
                  </span>
                )}
                <ArrowRight01Icon size={16} className="text-muted-foreground/40" />
              </div>
            </button>
          </div>
        </>
      )}

      {/* ELIMINA CAPITOLO */}
      <div className="mt-10 flex justify-center px-4 select-none">
        <button
          onClick={handleDelete}
          className="flex items-center justify-center gap-2 text-xs font-bold text-rose-500/80 hover:text-rose-500 hover:bg-rose-500/5 px-4 py-2.5 rounded-2xl border border-rose-500/15 transition-all cursor-pointer"
        >
          <Trash01Icon size={14} />
          Elimina Capitolo
        </button>
      </div>
    </div>
  );
};
