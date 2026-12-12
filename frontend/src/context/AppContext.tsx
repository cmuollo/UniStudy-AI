import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { Exam, Material, UserStats } from '../types';
import {
  getExams,
  getMaterials,
  getStudentName,
  getUserStats,
  loadUserStatsFromCloud,
  persistActiveExamIdCloud,
  setStudentName as persistStudentName,
} from '../db/db';
import { isSupabaseConfigured, supabase } from '../services/supabase';

export type ScreenType =
  | 'onboarding'
  | 'wizard'
  | 'exam-edit'
  | 'home'
  | 'planner'
  | 'upload'
  | 'progress'
  | 'settings'
  | 'detail'
  | 'unit-hub'
  | 'lesson'
  | 'tutor'
  | 'flashcards'
  | 'quiz'
  | 'oral'
  | 'boss'
  | 'card-editor';

const ACTIVE_EXAM_KEY = 'unistudy_active_exam_id';

interface AppContextProps {
  authUser: User | null;
  authLoading: boolean;
  passwordRecoveryMode: boolean;
  authRedirectError: string | null;
  clearPasswordRecovery: () => void;
  clearAuthRedirectError: () => void;
  signOut: () => Promise<void>;
  currentScreen: ScreenType;
  screenHistory: ScreenType[];
  navigateTo: (screen: ScreenType) => void;
  goBack: () => void;
  studentName: string;
  updateStudentName: (name: string) => void;
  exams: Exam[];
  activeExamId: string | null;
  activeExam: Exam | null;
  setActiveExamId: (examId: string | null) => void;
  refreshExams: () => Promise<void>;
  materials: Material[];
  examMaterials: Material[];
  activeMaterial: Material | null;
  setActiveMaterial: (material: Material | null) => void;
  refreshMaterials: () => Promise<void>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  stats: UserStats;
  refreshStats: () => void;
}

const AppContext = createContext<AppContextProps | undefined>(undefined);

const VALID_SCREENS: ScreenType[] = [
  'onboarding',
  'wizard',
  'exam-edit',
  'home',
  'planner',
  'upload',
  'progress',
  'settings',
  'detail',
  'unit-hub',
  'lesson',
  'tutor',
  'flashcards',
  'quiz',
  'oral',
  'boss',
  'card-editor',
];

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState<boolean>(false);
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const searchParams = new URLSearchParams(window.location.search);
    const hashRaw = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    const hashParams = new URLSearchParams(hashRaw);
    const errCode = searchParams.get('error_code') || hashParams.get('error_code');
    const errDesc = searchParams.get('error_description') || hashParams.get('error_description');
    if (errCode || errDesc) {
      window.history.replaceState({}, '', window.location.pathname);
      if (errCode === 'otp_expired' || (errDesc || '').toLowerCase().includes('expired')) {
        return 'Il link ricevuto via email è scaduto o già stato utilizzato. Richiedine uno nuovo con "Password dimenticata?" o accedi.';
      }
      return errDesc || 'Link di verifica non valido. Riprova o richiedi un nuovo link.';
    }
    return null;
  });

  const [studentName, setStudentNameState] = useState<string>(() => getStudentName());
  const [currentScreen, setCurrentScreen] = useState<ScreenType>('home');
  const [screenHistory, setScreenHistory] = useState<ScreenType[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [activeExamId, setActiveExamIdState] = useState<string | null>(() => {
    return localStorage.getItem(ACTIVE_EXAM_KEY);
  });
  const [materials, setMaterials] = useState<Material[]>([]);
  const [activeMaterial, setActiveMaterialState] = useState<Material | null>(null);
  const [stats, setStats] = useState<UserStats>(() => getUserStats());

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('bilim_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return 'dark';
  });

  const hydrateUserData = useCallback(async () => {
    try {
      const [cloudProfile, loadedExams, loadedMaterials] = await Promise.all([
        loadUserStatsFromCloud(),
        getExams(),
        getMaterials(),
      ]);

      loadedMaterials.sort(
        (a, b) => (a.unitOrder ?? 9999) - (b.unitOrder ?? 9999) || a.createdAt - b.createdAt
      );

      setStudentNameState(cloudProfile.studentName);
      setStats(cloudProfile.stats);
      setExams(loadedExams);
      setMaterials(loadedMaterials);

      const params = new URLSearchParams(window.location.search);
      const qScreen = params.get('screen') as ScreenType | null;
      const qExamId = params.get('examId');
      const qMaterialId = params.get('materialId');

      let resolvedExamId = cloudProfile.activeExamId || localStorage.getItem(ACTIVE_EXAM_KEY);
      if (qExamId && loadedExams.some((e) => e.id === qExamId)) {
        resolvedExamId = qExamId;
      } else if (!resolvedExamId || !loadedExams.some((e) => e.id === resolvedExamId)) {
        resolvedExamId = loadedExams[0]?.id ?? null;
      }

      if (resolvedExamId) {
        setActiveExamIdState(resolvedExamId);
        localStorage.setItem(ACTIVE_EXAM_KEY, resolvedExamId);
      } else {
        setActiveExamIdState(null);
        localStorage.removeItem(ACTIVE_EXAM_KEY);
      }

      if (qMaterialId) {
        const targetMat = loadedMaterials.find((m) => m.id === qMaterialId);
        if (targetMat) {
          setActiveMaterialState(targetMat);
          setActiveExamIdState(targetMat.examId);
          localStorage.setItem(ACTIVE_EXAM_KEY, targetMat.examId);
        }
      }

      if (qScreen && VALID_SCREENS.includes(qScreen)) {
        setCurrentScreen(qScreen);
      } else if (!cloudProfile.studentName) {
        setCurrentScreen('onboarding');
      } else if (loadedExams.length === 0) {
        setCurrentScreen('wizard');
      } else {
        setCurrentScreen('home');
      }
    } catch (err) {
      console.error('Errore caricamento dati utente Supabase:', err);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false);
      return;
    }

    let active = true;

    const bootstrapAuth = async () => {
      try {
        const { data } = await supabase!.auth.getSession();
        if (!active) return;
        const user = data.session?.user ?? null;
        setAuthUser(user);
        if (user) {
          await hydrateUserData();
        }
      } catch (err) {
        console.error('Errore verifica sessione Supabase:', err);
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    bootstrapAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
      }

      const nextUser = session?.user ?? null;
      setAuthUser(nextUser);

      if (event === 'SIGNED_OUT' || !nextUser) {
        setExams([]);
        setMaterials([]);
        setActiveMaterialState(null);
        setActiveExamIdState(null);
        setStudentNameState('');
        setScreenHistory([]);
        setCurrentScreen('home');
        return;
      }

      if (event === 'SIGNED_IN') {
        void hydrateUserData();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [hydrateUserData]);

  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('bilim_theme', theme);
  }, [theme]);

  const updateStudentName = (name: string) => {
    const trimmed = name.trim();
    persistStudentName(trimmed);
    setStudentNameState(trimmed);
  };

  const setActiveExamId = (examId: string | null) => {
    setActiveExamIdState(examId);
    void persistActiveExamIdCloud(examId);
  };

  const refreshExams = async () => {
    if (!authUser) return;
    try {
      const loaded = await getExams();
      setExams(loaded);
      if (loaded.length === 0) {
        setActiveExamId(null);
      } else if (!activeExamId || !loaded.some((e) => e.id === activeExamId)) {
        setActiveExamId(loaded[0].id);
      }
    } catch (err) {
      console.error('Errore aggiornamento esami', err);
    }
  };

  const refreshMaterials = async () => {
    if (!authUser) return;
    try {
      const data = await getMaterials();
      data.sort(
        (a, b) => (a.unitOrder ?? 9999) - (b.unitOrder ?? 9999) || a.createdAt - b.createdAt
      );
      setMaterials(data);

      if (activeMaterial) {
        const updated = data.find((m) => m.id === activeMaterial.id);
        setActiveMaterialState(updated || null);
      }
    } catch (err) {
      console.error('Errore caricamento unità di studio', err);
    }
  };

  const refreshStats = () => {
    setStats(getUserStats());
  };

  const signOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setPasswordRecoveryMode(false);
    setAuthUser(null);
    setExams([]);
    setMaterials([]);
    setActiveMaterialState(null);
    setActiveExamIdState(null);
    setStudentNameState('');
  };

  const clearPasswordRecovery = () => {
    setPasswordRecoveryMode(false);
  };

  const clearAuthRedirectError = () => {
    setAuthRedirectError(null);
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const navigateTo = (screen: ScreenType) => {
    if (screen !== currentScreen) {
      setScreenHistory((prev) => [...prev, currentScreen]);
      setCurrentScreen(screen);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const goBack = () => {
    if (currentScreen === 'unit-hub') {
      setScreenHistory((prev) =>
        prev.filter(
          (s) =>
            ![
              'lesson',
              'tutor',
              'flashcards',
              'quiz',
              'oral',
              'boss',
              'card-editor',
            ].includes(s)
        )
      );
      setCurrentScreen('detail');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    if (currentScreen === 'detail') {
      setScreenHistory([]);
      setCurrentScreen('home');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    if (screenHistory.length > 0) {
      const prev = screenHistory[screenHistory.length - 1];
      setScreenHistory((prevHistory) => prevHistory.slice(0, -1));
      setCurrentScreen(prev);
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else {
      setCurrentScreen('home');
    }
  };

  const setActiveMaterial = (material: Material | null) => {
    setActiveMaterialState(material);
  };

  const activeExam = useMemo(
    () => exams.find((e) => e.id === activeExamId) ?? exams[0] ?? null,
    [exams, activeExamId]
  );

  const examMaterials = useMemo(() => {
    if (!activeExam) return [];
    return materials.filter((m) => m.examId === activeExam.id);
  }, [materials, activeExam]);

  return (
    <AppContext.Provider
      value={{
        authUser,
        authLoading,
        passwordRecoveryMode,
        authRedirectError,
        clearPasswordRecovery,
        clearAuthRedirectError,
        signOut,
        currentScreen,
        screenHistory,
        navigateTo,
        goBack,
        studentName,
        updateStudentName,
        exams,
        activeExamId: activeExam?.id ?? null,
        activeExam,
        setActiveExamId,
        refreshExams,
        materials,
        examMaterials,
        activeMaterial,
        setActiveMaterial,
        refreshMaterials,
        theme,
        toggleTheme,
        stats,
        refreshStats,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp deve essere usato dentro AppProvider');
  }
  return context;
};
