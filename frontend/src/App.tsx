import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AppHeader } from './components/layout/AppHeader';
import { BottomNav } from './components/layout/BottomNav';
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
import './App.css';

const MainAppContent: React.FC = () => {
  const { currentScreen } = useApp();

  const renderActiveScreen = () => {
    switch (currentScreen) {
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
      <AppHeader />

      <main className={`flex-grow flex flex-col min-h-0 ${isImmersive ? 'pb-0 overflow-hidden' : 'pb-8'}`}>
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
