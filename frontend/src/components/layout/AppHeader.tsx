import React from 'react';
import { useApp } from '../../context/AppContext';
import {
  ArrowLeft01Icon,
  Settings01Icon,
  Sun03Icon,
  Moon02Icon,
  FireIcon,
} from '@/components/ui/icons';

export const AppHeader: React.FC = () => {
  const { currentScreen, goBack, navigateTo, theme, toggleTheme, stats, activeMaterial, activeExam } =
    useApp();

  const isInnerScreen = [
    'wizard',
    'exam-edit',
    'detail',
    'unit-hub',
    'lesson',
    'tutor',
    'flashcards',
    'quiz',
    'cloze',
    'oral',
    'boss',
    'settings',
  ].includes(currentScreen);

  const getTitle = () => {
    switch (currentScreen) {
      case 'wizard':
        return 'Nuovo Esame';
      case 'exam-edit':
        return 'Modifica Esame';
      case 'home':
        return (
          <span className="font-heading font-extrabold text-xl tracking-tight flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-[0_0_10px_#3B82F6]" />
            <span className="bg-gradient-to-r from-blue-600 to-blue-400 dark:from-white dark:to-blue-400 bg-clip-text text-transparent">
              UniStudy
            </span>
          </span>
        );
      case 'planner':
        return 'Piano di Studio';
      case 'upload':
        return 'Carica Materiale';
      case 'progress':
        return 'Progressi';
      case 'settings':
        return 'Impostazioni';
      case 'detail':
        return activeExam ? activeExam.name : 'Percorso di Studio';
      case 'unit-hub':
        return activeMaterial ? activeMaterial.title : 'Unità';
      case 'lesson':
        return 'Lezione Guidata';
      case 'tutor':
        return activeExam ? `Tutor AI · ${activeExam.name}` : 'Tutor AI';
      case 'flashcards':
        return 'Flashcard';
      case 'quiz':
        return 'Quiz Rapido';
      case 'cloze':
        return 'Completamento';
      case 'oral':
        return 'Simulazione Orale';
      case 'boss':
        return 'Ripasso Intensivo';
      case 'card-editor':
        return 'Modifica Schede';
      default:
        return 'UniStudy';
    }
  };

  return (
    <header className="safe-header sticky top-0 z-50 flex items-center justify-between w-full px-4 py-3 bg-background/90 backdrop-blur-md border-b border-border select-none">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {isInnerScreen && (
          <button
            onClick={goBack}
            className="flex items-center justify-center p-2 rounded-xl bg-muted/40 hover:bg-muted/80 text-foreground transition-all cursor-pointer"
            aria-label="Torna indietro"
          >
            <ArrowLeft01Icon size={20} strokeWidth={1.5} />
          </button>
        )}

        <h1 className="font-heading font-bold text-base sm:text-lg tracking-tight text-foreground truncate max-w-[230px] md:max-w-[420px]">
          {getTitle()}
        </h1>
      </div>

      <div className="flex items-center gap-2">
        {stats.streak > 0 && (
          <div
            onClick={() => navigateTo('progress')}
            className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-500/10 dark:bg-orange-500/15 border border-orange-500/20 text-orange-600 dark:text-orange-400 cursor-pointer hover:scale-105 active:scale-95 transition-all select-none"
            title="La tua serie giornaliera di studio"
          >
            <FireIcon size={16} strokeWidth={2.0} className="fill-orange-500 text-orange-500 animate-pulse-fire" />
            <span className="text-xs font-bold font-sans">{stats.streak}g</span>
          </div>
        )}

        <button
          onClick={toggleTheme}
          className="flex items-center justify-center p-2 rounded-xl hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
          aria-label="Cambia tema chiaro/scuro"
          title="Cambia tema"
        >
          {theme === 'dark' ? (
            <Sun03Icon size={20} strokeWidth={1.5} className="text-amber-400" />
          ) : (
            <Moon02Icon size={20} strokeWidth={1.5} className="text-blue-600" />
          )}
        </button>

        {!isInnerScreen && (
          <button
            onClick={() => navigateTo('settings')}
            className="flex items-center justify-center p-2 rounded-xl hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
            aria-label="Apri impostazioni"
            title="Impostazioni"
          >
            <Settings01Icon size={20} strokeWidth={1.5} />
          </button>
        )}
      </div>
    </header>
  );
};
