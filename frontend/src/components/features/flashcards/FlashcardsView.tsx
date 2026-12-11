import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../../context/AppContext';
import {
  deleteManualCard,
  ensureCardStates,
  getCardStates,
  incrementMaterialErrors,
  saveManualCard,
  updateCardDifficulty,
  updateMaterial,
} from '../../../db/db';
import { generateExtraFlashcards } from '../../../services/api';
import { CardState, Flashcard } from '../../../types';
import { MixedTextRenderer } from '../../ui/MathRenderer';
import {
  ShuffleIcon,
  Edit01Icon,
  Tick01Icon,
  Cancel01Icon,
  ArrowRight01Icon,
  BookOpen01Icon,
  SparklesIcon,
  PlusSignIcon,
  Trash01Icon,
} from '@/components/ui/icons';

export const FlashcardsView: React.FC = () => {
  const { activeMaterial, activeExam, navigateTo, refreshMaterials, refreshStats, setActiveMaterial } =
    useApp();
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [, setCardStates] = useState<Record<string, CardState>>({});
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(false);
  const [generatingExtra, setGeneratingExtra] = useState<boolean>(false);
  const [extraError, setExtraError] = useState<string | null>(null);
  const [editingInline, setEditingInline] = useState<boolean>(false);
  const [editFront, setEditFront] = useState<string>('');
  const [editBack, setEditBack] = useState<string>('');

  const [, setSessionReviewed] = useState<number>(0);
  const [sessionGotIt, setSessionGotIt] = useState<number>(0);
  const [sessionShaky, setSessionShaky] = useState<number>(0);
  const [sessionMissed, setSessionMissed] = useState<number>(0);

  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [swipeDirection, setSwipeDirection] = useState<'left' | 'right' | 'down' | null>(null);
  const [isAnimatingOut, setIsAnimatingOut] = useState(false);
  const [, setAnimateOutDirection] = useState<'left' | 'right' | 'down' | null>(null);

  const touchActiveRef = useRef(false);
  const touchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadCards = async () => {
    if (!activeMaterial) return;
    try {
      const states = await getCardStates(activeMaterial.id);
      const stateMap: Record<string, CardState> = {};
      states.forEach((s) => {
        stateMap[s.card_id] = s;
      });
      setCardStates(stateMap);

      const materialCards = [...activeMaterial.flashcards];
      const now = Date.now();
      const dueCards = materialCards.filter((c) => {
        const state = stateMap[c.id];
        return !state || state.nextReview <= now;
      });

      const cardsToUse = dueCards.length > 0 ? dueCards : materialCards;

      if (isShuffle) {
        for (let i = cardsToUse.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [cardsToUse[i], cardsToUse[j]] = [cardsToUse[j], cardsToUse[i]];
        }
      }

      setCards(cardsToUse);
      setCurrentIndex(0);
      setIsFlipped(false);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadCards();
  }, [activeMaterial?.id, activeMaterial?.flashcards?.length, isShuffle]);

  useEffect(() => {
    return () => {
      if (touchTimeoutRef.current) {
        clearTimeout(touchTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
    setIsDragging(false);
    setSwipeDirection(null);
    setIsAnimatingOut(false);
    setAnimateOutDirection(null);
  }, [currentIndex]);

  if (!activeMaterial) return null;

  const handleFlip = () => {
    setIsFlipped(!isFlipped);
  };

  const handleReview = async (response: 'missed' | 'shaky' | 'known') => {
    if (cards.length === 0) return;
    const currentCard = cards[currentIndex];

    const updatedState = await updateCardDifficulty(currentCard.id, activeMaterial.id, response);
    setCardStates((prev) => ({ ...prev, [currentCard.id]: updatedState }));

    setSessionReviewed((prev) => prev + 1);
    if (response === 'known') setSessionGotIt((prev) => prev + 1);
    else if (response === 'shaky') setSessionShaky((prev) => prev + 1);
    else {
      setSessionMissed((prev) => prev + 1);
      incrementMaterialErrors(activeMaterial.id, 1).catch(() => {});
    }

    setIsFlipped(false);
    setTimeout(() => {
      setCurrentIndex((prev) => prev + 1);
    }, 150);
  };

  const handleOpenInlineEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    const current = cards[currentIndex];
    if (!current) return;
    setEditFront(current.front);
    setEditBack(current.back);
    setEditingInline(true);
  };

  const handleSaveInlineEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const current = cards[currentIndex];
    if (!current || !editFront.trim() || !editBack.trim()) return;
    const updatedCard: Flashcard = {
      ...current,
      front: editFront.trim(),
      back: editBack.trim(),
    };
    await saveManualCard(activeMaterial.id, updatedCard);
    setCards((prev) => prev.map((c) => (c.id === updatedCard.id ? updatedCard : c)));
    await refreshMaterials();
    setEditingInline(false);
  };

  const handleDeleteCurrentCard = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const current = cards[currentIndex];
    if (!current) return;
    if (!window.confirm('Vuoi eliminare definitivamente questa flashcard?')) return;
    await deleteManualCard(activeMaterial.id, current.id);
    const remaining = cards.filter((c) => c.id !== current.id);
    setCards(remaining);
    setCurrentIndex((idx) => Math.max(0, Math.min(idx, Math.max(0, remaining.length - 1))));
    setIsFlipped(false);
    await refreshMaterials();
  };

  const handleGenerateExtra = async () => {
    if (generatingExtra) return;
    setGeneratingExtra(true);
    setExtraError(null);
    try {
      const baseText =
        activeMaterial.sourceText?.trim() ||
        `${activeMaterial.title}\n${activeMaterial.summary}\n${activeMaterial.concepts
          .map((c) => `${c.term}: ${c.definition}`)
          .join('\n')}`;
      const generated = await generateExtraFlashcards({
        title: activeMaterial.title,
        content: baseText,
        examName: activeExam?.name,
        difficultyLevel: activeMaterial.difficultyLevel || 'intermedio',
        existingFronts: activeMaterial.flashcards.map((c) => c.front),
        count: 6,
      });
      if (generated.length > 0) {
        const updated = {
          ...activeMaterial,
          flashcards: [...activeMaterial.flashcards, ...generated],
        };
        await updateMaterial(updated);
        await ensureCardStates(updated.id, generated);
        setActiveMaterial(updated);
        await refreshMaterials();
        setCards((prev) => [...prev, ...generated]);
        refreshStats();
      }
    } catch (err) {
      setExtraError(
        err instanceof Error ? err.message : 'Impossibile generare nuove flashcard al momento.'
      );
    } finally {
      setGeneratingExtra(false);
    }
  };

  const handleDragStart = (clientX: number, clientY: number) => {
    if (isAnimatingOut || cards.length === 0) return;
    setIsDragging(true);
    setDragStart({ x: clientX, y: clientY });
  };

  const handleDragMove = (clientX: number, clientY: number) => {
    if (!isDragging || isAnimatingOut) return;
    const dx = clientX - dragStart.x;
    const dy = clientY - dragStart.y;
    setDragOffset({ x: dx, y: dy });

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const threshold = 50;

    if (absX > absY && absX > threshold) {
      setSwipeDirection(dx > 0 ? 'right' : 'left');
    } else if (dy > absX && dy > threshold) {
      setSwipeDirection('down');
    } else {
      setSwipeDirection(null);
    }
  };

  const triggerSwipeAction = (dir: 'left' | 'right' | 'down') => {
    setIsAnimatingOut(true);
    setAnimateOutDirection(dir);

    if (dir === 'right') {
      setDragOffset({ x: 500, y: dragOffset.y });
    } else if (dir === 'left') {
      setDragOffset({ x: -500, y: dragOffset.y });
    } else if (dir === 'down') {
      setDragOffset({ x: dragOffset.x, y: 500 });
    }

    setTimeout(() => {
      if (dir === 'right') {
        handleReview('known');
      } else if (dir === 'left') {
        handleReview('missed');
      } else if (dir === 'down') {
        handleReview('shaky');
      }
    }, 200);
  };

  const handleDragEnd = () => {
    if (!isDragging || isAnimatingOut) return;
    setIsDragging(false);

    const absX = Math.abs(dragOffset.x);
    const absY = Math.abs(dragOffset.y);
    const threshold = 100;

    if (absX < 8 && absY < 8) {
      handleFlip();
      setDragOffset({ x: 0, y: 0 });
      setSwipeDirection(null);
      return;
    }

    if (absX > absY && absX > threshold) {
      triggerSwipeAction(dragOffset.x > 0 ? 'right' : 'left');
    } else if (dragOffset.y > absX && dragOffset.y > threshold) {
      triggerSwipeAction('down');
    } else {
      setDragOffset({ x: 0, y: 0 });
      setSwipeDirection(null);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (touchActiveRef.current) return;
    handleDragStart(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (touchActiveRef.current) return;
    handleDragMove(e.clientX, e.clientY);
  };

  const handleMouseUp = () => {
    if (touchActiveRef.current) return;
    handleDragEnd();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchActiveRef.current = true;
    if (touchTimeoutRef.current) clearTimeout(touchTimeoutRef.current);
    if (e.touches.length > 0) {
      handleDragStart(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length > 0) {
      handleDragMove(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    e.preventDefault();
    handleDragEnd();
    touchTimeoutRef.current = setTimeout(() => {
      touchActiveRef.current = false;
    }, 450);
  };

  const getCardSwipeStyle = () => {
    if (isDragging) {
      return {
        transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${dragOffset.x * 0.05}deg)`,
        transition: 'none',
      };
    }
    if (isAnimatingOut) {
      return {
        transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${dragOffset.x * 0.08}deg)`,
        opacity: 0,
        transition: 'transform 0.25s ease-out, opacity 0.25s ease-out',
      };
    }
    return {
      transform: 'translate3d(0, 0, 0) rotate(0deg)',
      transition: 'transform 0.45s cubic-bezier(0.175, 0.885, 0.32, 1.2) , opacity 0.3s ease',
    };
  };

  const renderSwipeOverlay = () => {
    if (!swipeDirection) return null;

    const opacity =
      swipeDirection === 'right' || swipeDirection === 'left'
        ? Math.min(0.9, Math.max(0, (Math.abs(dragOffset.x) - 15) / 80))
        : Math.min(0.9, Math.max(0, (Math.abs(dragOffset.y) - 15) / 80));

    if (opacity === 0) return null;

    return (
      <div
        className="absolute inset-0 rounded-[2.5rem] flex items-center justify-center z-30 pointer-events-none transition-all duration-150 select-none"
        style={{
          opacity,
          backgroundColor:
            swipeDirection === 'right'
              ? 'rgba(16, 185, 129, 0.12)'
              : swipeDirection === 'left'
              ? 'rgba(239, 68, 68, 0.12)'
              : 'rgba(245, 158, 11, 0.12)',
        }}
      >
        {swipeDirection === 'right' && (
          <div className="bg-card/95 border border-emerald-500/35 px-4 py-2 rounded-2xl flex items-center gap-2 shadow-md scale-105">
            <Tick01Icon className="text-emerald-500" size={16} strokeWidth={2.5} />
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              La so
            </span>
          </div>
        )}
        {swipeDirection === 'left' && (
          <div className="bg-card/95 border border-rose-500/35 px-4 py-2 rounded-2xl flex items-center gap-2 shadow-md scale-105">
            <Cancel01Icon className="text-rose-500" size={16} strokeWidth={2.5} />
            <span className="text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Da rivedere
            </span>
          </div>
        )}
        {swipeDirection === 'down' && (
          <div className="bg-card/95 border border-amber-500/35 px-4 py-2 rounded-2xl flex items-center gap-2 shadow-md scale-105">
            <ArrowRight01Icon className="text-amber-500 rotate-90" size={16} strokeWidth={2.5} />
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Incerta
            </span>
          </div>
        )}
      </div>
    );
  };

  if (currentIndex >= cards.length && cards.length > 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none bg-background font-sans max-w-md mx-auto w-full">
        <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-6 animate-bounce">
          <Tick01Icon size={32} strokeWidth={2.0} />
        </div>

        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-3 tracking-tight">
          Sessione Completata!
        </h2>
        <p className="text-sm text-muted-foreground max-w-[280px] mb-8">
          Ottimo lavoro. Gli intervalli di ripasso sono stati aggiornati per queste schede.
        </p>

        <div className="grid grid-cols-3 gap-3 w-full max-w-[320px] mb-8">
          <div className="p-3.5 rounded-2xl bg-card border border-border/40 text-center shadow-sm">
            <span className="block text-2xl font-black text-emerald-600 dark:text-emerald-400">
              {sessionGotIt}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground uppercase">Note</span>
          </div>
          <div className="p-3.5 rounded-2xl bg-card border border-border/40 text-center shadow-sm">
            <span className="block text-2xl font-black text-amber-600 dark:text-amber-400">
              {sessionShaky}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground uppercase">Incerte</span>
          </div>
          <div className="p-3.5 rounded-2xl bg-card border border-border/40 text-center shadow-sm">
            <span className="block text-2xl font-black text-rose-600 dark:text-rose-400">
              {sessionMissed}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground uppercase">Da rivedere</span>
          </div>
        </div>

        <div className="flex flex-col gap-3 w-full max-w-[240px]">
          <button
            onClick={() => {
              setSessionReviewed(0);
              setSessionGotIt(0);
              setSessionShaky(0);
              setSessionMissed(0);
              loadCards();
            }}
            className="w-full py-3.5 bg-primary text-primary-foreground font-bold rounded-2xl shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer text-sm"
          >
            Ripassa Ancora
          </button>
          <button
            onClick={() => navigateTo('unit-hub')}
            className="w-full py-3.5 bg-muted text-foreground hover:bg-muted/80 font-bold rounded-2xl transition-all cursor-pointer text-sm"
          >
            Torna al Capitolo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col p-4 max-w-md md:max-w-lg mx-auto w-full font-sans justify-between relative min-h-0 h-full">
      <div className="flex flex-wrap justify-between items-center gap-2 select-none py-1">
        <span className="text-xs font-bold px-3 py-1 bg-muted rounded-full text-foreground/80">
          {cards.length > 0 ? currentIndex + 1 : 0} / {cards.length}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsShuffle(!isShuffle)}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer text-[11px] font-bold ${
              isShuffle
                ? 'bg-primary/15 text-primary border-primary/30'
                : 'bg-card text-muted-foreground border-border hover:text-foreground'
            }`}
            title="Mescola schede"
          >
            <ShuffleIcon size={13} />
            <span>Mescola</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('card-editor')}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-primary/10 border border-primary/25 text-primary hover:bg-primary/15 transition-all cursor-pointer text-[11px] font-bold"
          >
            <PlusSignIcon size={13} />
            <span>+ Nuova Flashcard</span>
          </button>

          <button
            type="button"
            disabled={generatingExtra}
            onClick={handleGenerateExtra}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-card border border-border text-foreground hover:border-blue-500/40 transition-all cursor-pointer text-[11px] font-bold disabled:opacity-45"
          >
            <SparklesIcon size={13} className="text-blue-500" />
            <span>{generatingExtra ? 'Generazione...' : 'Genera altre Flashcard'}</span>
          </button>
        </div>
      </div>

      {extraError && (
        <div className="mt-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
          {extraError}
        </div>
      )}

      {editingInline && cards[currentIndex] && (
        <form
          onSubmit={handleSaveInlineEdit}
          className="my-2 p-4 arcade-card space-y-3 z-20"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-foreground">Modifica Flashcard</span>
            <button
              type="button"
              onClick={() => setEditingInline(false)}
              className="text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Annulla
            </button>
          </div>
          <textarea
            value={editFront}
            onChange={(e) => setEditFront(e.target.value)}
            rows={2}
            className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs focus:outline-none focus:border-primary resize-none"
            placeholder="Domanda..."
          />
          <textarea
            value={editBack}
            onChange={(e) => setEditBack(e.target.value)}
            rows={3}
            className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs focus:outline-none focus:border-primary resize-none"
            placeholder="Risposta..."
          />
          <button
            type="submit"
            disabled={!editFront.trim() || !editBack.trim()}
            className="w-full py-2.5 arcade-btn text-xs disabled:opacity-40"
          >
            Salva Modifiche
          </button>
        </form>
      )}

      {cards.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 my-auto select-none space-y-3">
          <BookOpen01Icon size={40} className="text-muted-foreground/60 mb-1" />
          <h4 className="font-heading font-bold text-base">Nessuna scheda disponibile</h4>
          <p className="text-xs text-muted-foreground max-w-[240px]">
            Genera una serie automatica dal tuo materiale oppure crea una flashcard manuale.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button
              type="button"
              disabled={generatingExtra}
              onClick={handleGenerateExtra}
              className="px-4 py-2.5 arcade-btn text-xs"
            >
              {generatingExtra ? 'Generazione...' : 'Genera altre Flashcard'}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('card-editor')}
              className="px-4 py-2.5 rounded-2xl border border-border bg-card text-foreground text-xs font-bold cursor-pointer"
            >
              + Nuova Flashcard
            </button>
          </div>
        </div>
      ) : (
        <div
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="flex-1 flex items-center justify-center my-4 cursor-grab active:cursor-grabbing select-none card-perspective touch-none"
        >
          <div className="w-full h-72 sm:h-80 relative" style={getCardSwipeStyle()}>
            <div className={`w-full h-full rounded-[2.5rem] relative card-inner ${isFlipped ? 'flipped' : ''}`}>
              {/* FRONTE */}
              <div className="absolute inset-0 w-full h-full rounded-[2.5rem] bg-card border border-border shadow-xl p-6 flex flex-col justify-between card-front overflow-hidden select-none">
                {renderSwipeOverlay()}
                <div className="flex items-center justify-between text-[10px] font-bold text-muted-foreground tracking-wider uppercase">
                  <span>Domanda</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleOpenInlineEdit}
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      aria-label="Modifica flashcard corrente"
                      title="Modifica flashcard"
                      className="p-1.5 rounded-lg bg-muted/70 hover:bg-muted text-foreground transition-colors cursor-pointer"
                    >
                      <Edit01Icon size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteCurrentCard}
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      aria-label="Elimina flashcard corrente"
                      title="Elimina flashcard"
                      className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 transition-colors cursor-pointer"
                    >
                      <Trash01Icon size={13} />
                    </button>
                  </div>
                </div>
                <div className="flex-1 flex items-center justify-center text-center my-4 overflow-y-auto pr-1 no-scrollbar select-none">
                  <h3 className="font-heading font-extrabold text-lg text-foreground px-2 leading-relaxed">
                    <MixedTextRenderer text={cards[currentIndex].front} />
                  </h3>
                </div>
                <div className="text-center text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
                  Tocca per girare · Scorri per valutare
                </div>
              </div>

              {/* RETRO */}
              <div className="absolute inset-0 w-full h-full rounded-[2.5rem] bg-card border border-border/60 shadow-lg p-7 flex flex-col justify-between card-back overflow-hidden select-none">
                {renderSwipeOverlay()}
                <div className="flex items-center justify-between text-[10px] font-bold text-muted-foreground tracking-wider uppercase">
                  <span>Risposta</span>
                  <span className="text-emerald-500">Spiegazione</span>
                </div>
                <div className="flex-1 flex flex-col justify-center my-4 overflow-y-auto pr-1 no-scrollbar text-center select-none">
                  <MixedTextRenderer text={cards[currentIndex].back} />
                </div>
                <div className="text-center text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
                  Tocca per girare · Scorri per valutare
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {cards.length > 0 && (
        <div
          className={`grid grid-cols-3 gap-2 transition-all duration-300 select-none pb-2 ${
            isFlipped
              ? 'opacity-100 transform translate-y-0'
              : 'opacity-0 transform translate-y-4 pointer-events-none'
          }`}
        >
          <button
            onClick={() => triggerSwipeAction('left')}
            className="flex flex-col items-center justify-center py-3 bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/20 rounded-2xl text-rose-600 dark:text-rose-400 font-bold transition-all cursor-pointer group"
          >
            <Cancel01Icon size={18} className="mb-0.5 group-hover:scale-110 transition-transform" />
            <span className="text-[10px] uppercase font-bold">Da rivedere</span>
            <span className="text-[9px] font-medium text-rose-500/80">10 min</span>
          </button>

          <button
            onClick={() => triggerSwipeAction('down')}
            className="flex flex-col items-center justify-center py-3 bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/20 rounded-2xl text-amber-600 dark:text-amber-400 font-bold transition-all cursor-pointer group"
          >
            <ArrowRight01Icon size={18} className="mb-0.5 rotate-90" />
            <span className="text-[10px] uppercase font-bold">Incerta</span>
            <span className="text-[9px] font-medium text-amber-500/80">1 giorno</span>
          </button>

          <button
            onClick={() => triggerSwipeAction('right')}
            className="flex flex-col items-center justify-center py-3 bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/20 rounded-2xl text-emerald-600 dark:text-emerald-400 font-bold transition-all cursor-pointer group"
          >
            <Tick01Icon size={18} className="mb-0.5 group-hover:scale-110 transition-transform" />
            <span className="text-[10px] uppercase font-bold">La so</span>
            <span className="text-[9px] font-medium text-emerald-500/80">Prossimo</span>
          </button>
        </div>
      )}
    </div>
  );
};
