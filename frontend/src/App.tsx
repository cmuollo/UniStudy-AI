import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AppHeader } from './components/layout/AppHeader';
import { BottomNav } from './components/layout/BottomNav';
import { OnboardingView } from './components/features/onboarding/OnboardingView';
import { ExamWizardView } from './components/features/wizard/ExamWizardView';
import { ExamEditView } from './components/features/exam/ExamEditView';
import { ExamPathView } from './components/features/exam/ExamPathView';
import { HomeView } from './components/features/home/HomeView';
import { PlannerView } from './components/features/planner/PlannerView';
import { UploadView } from './components/features/upload/UploadView';
import { StudyHubView } from './components/features/study/StudyHubView';
import { LessonView } from './components/features/lesson/LessonView';
import { TutorView } from './components/features/tutor/TutorView';
import { FlashcardsView } from './components/features/flashcards/FlashcardsView';
import { QuizView } from './components/features/quiz/QuizView';
import { ClozeView } from './components/features/cloze/ClozeView';
import { OralSimView } from './components/features/oral/OralSimView';
import { BossModeView } from './components/features/boss/BossModeView';
import { ProgressView } from './components/features/progress/ProgressView';
import { SettingsView } from './components/features/settings/SettingsView';
import { CardEditorView } from './components/features/flashcards/CardEditorView';
import { AuthView } from './components/features/auth/AuthView';
import { Brain02Icon } from './components/ui/icons';
import './App.css';

const MainAppContent: React.FC = () => {
  const { currentScreen, authUser, authLoading, passwordRecoveryMode } = useApp();

  if (authLoading) {
    return (
      <div className="safe-layout items-center justify-center p-6 text-center select-none">
        <div className="w-16 h-16 rounded-3xl bg-blue-500/10 border border-blue-500/25 text-blue-500 flex items-center justify-center mb-4 animate-pulse">
          <Brain02Icon size={32} />
        </div>
        <p className="text-sm font-bold text-foreground">Caricamento account...</p>
      </div>
    );
  }

  if (!authUser || passwordRecoveryMode) {
    return (
      <div className="safe-layout !pb-0">
        <main className="flex-grow flex flex-col min-h-0">
          <AuthView />
        </main>
      </div>
    );
  }

  const renderActiveScreen = () => {
    switch (currentScreen) {
      case 'onboarding':
        return <OnboardingView />;
      case 'wizard':
        return <ExamWizardView />;
      case 'exam-edit':
        return <ExamEditView />;
      case 'home':
        return <HomeView />;
      case 'planner':
        return <PlannerView />;
      case 'upload':
        return <UploadView />;
      case 'progress':
        return <ProgressView />;
      case 'settings':
        return <SettingsView />;
      case 'detail':
        return <ExamPathView />;
      case 'unit-hub':
        return <StudyHubView />;
      case 'lesson':
        return <LessonView />;
      case 'tutor':
        return <TutorView />;
      case 'flashcards':
        return <FlashcardsView />;
      case 'quiz':
        return <QuizView />;
      case 'cloze':
        return <ClozeView />;
      case 'oral':
        return <OralSimView />;
      case 'boss':
        return <BossModeView />;
      case 'card-editor':
        return <CardEditorView />;
      default:
        return <HomeView />;
    }
  };

  const isImmersive = [
    'onboarding',
    'flashcards',
    'quiz',
    'cloze',
    'oral',
    'boss',
    'card-editor',
    'tutor',
  ].includes(currentScreen);

  return (
    <div className={`safe-layout ${isImmersive ? '!pb-0 h-[100dvh] overflow-hidden' : ''}`}>
      {currentScreen !== 'onboarding' && <AppHeader />}

      <main className={`flex-grow flex flex-col min-h-0 ${isImmersive ? 'pb-0 overflow-hidden' : 'safe-page-bottom'}`}>
        {renderActiveScreen()}
      </main>

      <BottomNav />
    </div>
  );
};

function App() {
  return (
    <AppProvider>
      <MainAppContent />
    </AppProvider>
  );
}

export default App;
