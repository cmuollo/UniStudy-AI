import React, { useState, useEffect } from 'react';
import { useApp } from '../../../context/AppContext';
import { getCardStates, updateCardDifficulty, incrementBossSessions } from '../../../db/db';
import { CardState, Flashcard } from '../../../types';
import { MixedTextRenderer } from '../../ui/MathRenderer';
import {
  Tick01Icon,
  Cancel01Icon,
  HourglassIcon,
  ZapIcon,
  Notebook02Icon,
} from '@/components/ui/icons';

export const BossModeView: React.FC = () => {
  const { activeMaterial, navigateTo, refreshStats } = useApp();
  const [weakCards, setWeakCards] = useState<Flashcard[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(false);

  const [timer, setTimer] = useState<number>(3);
  const [timerActive, setTimerActive] = useState<boolean>(false);

  const [crushedCount, setCrushedCount] = useState<number>(0);
  const [stillHardCount, setStillHardCount] = useState<number>(0);

  const loadWeakCards = async () => {
    if (!activeMaterial) return;
    try {
      const states = await getCardStates(activeMaterial.id);
      const stateMap: Record<string, CardState> = {};
      states.forEach((s) => {
        stateMap[s.card_id] = s;
      });

      const weak = activeMaterial.flashcards.filter((c) => {
        const state = stateMap[c.id];
        return state && (state.difficulty === 'missed' || state.difficulty === 'shaky');
      });

      setWeakCards(weak);
      setCurrentIndex(0);
      setCrushedCount(0);
      setStillHardCount(0);
      setIsFlipped(false);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadWeakCards();
  }, [activeMaterial?.id]);

  useEffect(() => {
    if (weakCards.length === 0 || currentIndex >= weakCards.length) return;
    if (isFlipped) {
      setTimerActive(false);
      return;
    }
    setTimer(3);
    setTimerActive(true);
  }, [currentIndex, isFlipped, weakCards]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (timerActive && timer > 0) {
      interval = setInterval(() => {
        setTimer((prev) => prev - 1);
      }, 1000);
    } else if (timerActive && timer === 0) {
      setIsFlipped(true);
      setTimerActive(false);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [timerActive, timer]);

  useEffect(() => {
    if (currentIndex >= weakCards.length && weakCards.length > 0) {
      incrementBossSessions();
      refreshStats();
    }
  }, [currentIndex, weakCards.length]);

  if (!activeMaterial) return null;

  const handleAction = async (response: 'known' | 'missed') => {
    const currentCard = weakCards[currentIndex];
    const apiResponse = response === 'known' ? 'known' : 'missed';
    await updateCardDifficulty(currentCard.id, activeMaterial.id, apiResponse);

    if (response === 'known') {
      setCrushedCount((prev) => prev + 1);
    } else {
      setStillHardCount((prev) => prev + 1);
    }

    setIsFlipped(false);
    setTimeout(() => {
      setCurrentIndex((prev) => prev + 1);
    }, 220);
  };

  if (currentIndex >= weakCards.length && weakCards.length > 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none bg-background font-sans max-w-md mx-auto w-full">
        <div className="w-16 h-16 rounded-full bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center mb-6 animate-bounce">
          <ZapIcon size={32} className="fill-orange-500 text-orange-500" />
        </div>

        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-3 tracking-tight">
          Ripasso Intensivo Completato!
        </h2>
        <p className="text-sm text-muted-foreground max-w-[280px] mb-8">
          Hai ripassato {weakCards.length} carte deboli. Ottimo passo avanti verso l’esame!
        </p>

        <div className="grid grid-cols-2 gap-3 w-full max-w-[280px] mb-8">
          <div className="p-4 rounded-2xl bg-card border border-border/40 text-center shadow-sm">
            <span className="block text-2xl font-black text-emerald-600 dark:text-emerald-400">
              {crushedCount}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground uppercase">Superate</span>
          </div>
          <div className="p-4 rounded-2xl bg-card border border-border/40 text-center shadow-sm">
            <span className="block text-2xl font-black text-rose-600 dark:text-rose-400">
              {stillHardCount}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground uppercase">Ancora dure</span>
          </div>
        </div>

        <div className="flex flex-col gap-3 w-full max-w-[240px]">
          <button
            onClick={loadWeakCards}
            className="w-full py-3.5 bg-primary text-primary-foreground font-bold rounded-2xl shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer text-sm"
          >
            Ripeti Punti Deboli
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

  const remaining = weakCards.length - currentIndex;

  return (
    <div className="flex-1 flex flex-col p-4 max-w-md md:max-w-lg mx-auto w-full font-sans justify-between relative min-h-0 h-full bg-background">
      <div className="flex justify-between items-center select-none py-1.5 border-b border-border/30">
        <div className="flex items-center gap-1.5 font-bold text-sm text-foreground">
          <ZapIcon size={18} className="text-orange-500 fill-orange-500" />
          <span>Ripasso Intensivo</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            {crushedCount} Superate
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            {stillHardCount} Dure
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {remaining} Rimaste
          </span>
        </div>
      </div>

      {weakCards.length > 0 && !isFlipped && (
        <div className="flex flex-col items-center justify-center my-2 select-none">
          <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-rose-500 mb-1">
            <HourglassIcon size={12} className="animate-spin text-rose-500" />
            <span>Tempo di richiamo:</span>
          </div>
          <span className="text-3xl font-black text-rose-500 animate-pulse">{timer}s</span>
        </div>
      )}

      {weakCards.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 my-auto select-none">
          <Notebook02Icon size={40} className="text-muted-foreground/60 mb-4 animate-bounce" />
          <h4 className="font-heading font-bold text-base mb-1 text-foreground">
            Nessun punto debole rimasto!
          </h4>
          <p className="text-xs text-muted-foreground max-w-[240px] mb-4">
            Ottimo lavoro: al momento non hai schede segnate come Incerte o Da rivedere in questo capitolo.
          </p>
          <button
            onClick={() => navigateTo('unit-hub')}
            className="px-6 py-3 bg-primary text-primary-foreground font-bold rounded-2xl shadow-md text-xs cursor-pointer"
          >
            Torna al Capitolo
          </button>
        </div>
      ) : (
        <div
          onClick={() => {
            if (!isFlipped) setIsFlipped(true);
          }}
          className="flex-1 flex items-center justify-center my-4 cursor-pointer select-none card-perspective"
        >
          <div className={`w-full h-72 sm:h-80 rounded-[2.5rem] relative card-inner ${isFlipped ? 'flipped' : ''}`}>
            <div className="absolute inset-0 w-full h-full rounded-[2.5rem] bg-card border border-rose-500/15 shadow-lg p-7 flex flex-col justify-between card-front select-none">
              <div className="flex items-center justify-between text-[10px] font-bold text-rose-500/80 tracking-wider uppercase">
                <span>Richiamo Rapido</span>
                <span>Focus</span>
              </div>
              <div className="flex-1 flex items-center justify-center text-center my-4 overflow-y-auto">
                <h3 className="font-heading font-extrabold text-base text-foreground leading-relaxed px-2">
                  <MixedTextRenderer text={weakCards[currentIndex].front} />
                </h3>
              </div>
              <div className="text-center text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
                Tocca per vedere la risposta
              </div>
            </div>

            <div className="absolute inset-0 w-full h-full rounded-[2.5rem] bg-card border border-rose-500/15 shadow-lg p-7 flex flex-col justify-between card-back select-none">
              <div className="flex items-center justify-between text-[10px] font-bold text-muted-foreground tracking-wider uppercase">
                <span>Risposta</span>
                <span className="text-orange-500">Ripasso Intensivo</span>
              </div>
              <div className="flex-1 flex flex-col justify-center my-4 overflow-y-auto pr-1 no-scrollbar text-center select-text">
                <MixedTextRenderer text={weakCards[currentIndex].back} />
              </div>
              <div className="text-center text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
                Valuta la risposta qui sotto
              </div>
            </div>
          </div>
        </div>
      )}

      {weakCards.length > 0 && (
        <div
          className={`grid grid-cols-2 gap-3 transition-all duration-300 select-none pb-2 ${
            isFlipped
              ? 'opacity-100 transform translate-y-0'
              : 'opacity-0 transform translate-y-4 pointer-events-none'
          }`}
        >
          <button
            onClick={() => handleAction('missed')}
            className="flex flex-col items-center justify-center py-4 bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/20 rounded-2xl text-rose-600 dark:text-rose-400 font-bold transition-all cursor-pointer group"
          >
            <Cancel01Icon size={20} className="mb-0.5 group-hover:scale-110 transition-transform" />
            <span className="text-xs uppercase font-bold tracking-wide">Ancora Dura</span>
            <span className="text-[9px] font-medium text-rose-500/70 mt-0.5">Mantieni nei ripassi</span>
          </button>

          <button
            onClick={() => handleAction('known')}
            className="flex flex-col items-center justify-center py-4 bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/20 rounded-2xl text-emerald-600 dark:text-emerald-400 font-bold transition-all cursor-pointer group"
          >
            <Tick01Icon size={20} className="mb-0.5 group-hover:scale-110 transition-transform" />
            <span className="text-xs uppercase font-bold tracking-wide">Superata</span>
            <span className="text-[9px] font-medium text-emerald-500/70 mt-0.5">Rimuovi dai deboli</span>
          </button>
        </div>
      )}
    </div>
  );
};
