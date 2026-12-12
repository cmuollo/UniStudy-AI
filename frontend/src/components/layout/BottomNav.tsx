import React from 'react';
import { useApp, ScreenType } from '../../context/AppContext';
import {
  Notebook01Icon,
  Calendar01Icon,
  Upload02Icon,
  ChartBar01Icon,
} from '@/components/ui/icons';

export const BottomNav: React.FC = () => {
  const { currentScreen, navigateTo } = useApp();

  const hideNav = [
    'onboarding',
    'wizard',
    'exam-edit',
    'flashcards',
    'quiz',
    'oral',
    'boss',
    'card-editor',
    'tutor',
  ].includes(currentScreen);

  if (hideNav) return null;

  const tabs: { screen: ScreenType; label: string; icon: React.ComponentType<Record<string, unknown>> }[] = [
    { screen: 'home', label: 'Esami', icon: Notebook01Icon },
    { screen: 'planner', label: 'Piano', icon: Calendar01Icon },
    { screen: 'upload', label: 'Carica', icon: Upload02Icon },
    { screen: 'progress', label: 'Progressi', icon: ChartBar01Icon },
  ];

  return (
    <nav className="safe-bottom-nav fixed bottom-0 left-0 right-0 z-50 w-full sm:max-w-xl mx-auto px-4 pt-2.5 pb-[calc(0.9rem+env(safe-area-inset-bottom,0px))] sm:py-2.5 sm:mb-4 sm:rounded-3xl bg-card/95 backdrop-blur-xl border-t sm:border border-border flex items-center justify-around shadow-2xl select-none">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive =
          currentScreen === tab.screen ||
          (tab.screen === 'home' && ['detail', 'unit-hub', 'lesson', 'settings'].includes(currentScreen));

        return (
          <button
            key={tab.screen}
            onClick={() => navigateTo(tab.screen)}
            className="flex flex-col items-center justify-center gap-1.5 min-h-[48px] min-w-[68px] py-1.5 px-3 rounded-2xl relative transition-all duration-300 group cursor-pointer"
          >
            {isActive && (
              <span className="absolute inset-0 bg-primary/10 rounded-2xl scale-100 transition-all duration-300" />
            )}

            <div
              className={`relative z-10 transition-transform duration-300 ${
                isActive ? 'scale-110 text-primary' : 'text-muted-foreground group-hover:text-foreground'
              }`}
            >
              <Icon size={22} strokeWidth={isActive ? 2.0 : 1.5} />
            </div>

            <span
              className={`relative z-10 text-[11px] font-bold font-sans tracking-wide transition-all ${
                isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'
              }`}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
