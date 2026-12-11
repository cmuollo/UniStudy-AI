import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Exam, Material, UserStats } from '../types';
import {
  applySyncSnapshot,
  exportSyncSnapshot,
  getExams,
  getMaterials,
  getStudentName,
  getUserStats,
  setStudentName as persistStudentName,
} from '../db/db';
import {
  getLastSuccessfulSyncAt,
  getLocalSyncUpdatedAt,
  getOrCreateSyncPin,
  pullSyncFromServer,
  pushSyncToServer,
  setLocalSyncUpdatedAt,
  setSyncPin,
} from '../services/sync';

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
  | 'cloze'
  | 'oral'
  | 'boss'
  | 'card-editor';

const ACTIVE_EXAM_KEY = 'unistudy_active_exam_id';

interface AppContextProps {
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
  syncPin: string;
  lastSyncedAt: number;
  syncNow: () => Promise<boolean>;
  linkDevicePin: (pin: string) => Promise<{ ok: boolean; found: boolean }>;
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
  'cloze',
  'oral',
  'boss',
  'card-editor',
];

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [studentName, setStudentNameState] = useState<string>(() => getStudentName());
  const [currentScreen, setCurrentScreen] = useState<ScreenType>(() =>
    getStudentName() ? 'home' : 'onboarding'
  );
  const [screenHistory, setScreenHistory] = useState<ScreenType[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [activeExamId, setActiveExamIdState] = useState<string | null>(() => {
    return localStorage.getItem(ACTIVE_EXAM_KEY);
  });
  const [materials, setMaterials] = useState<Material[]>([]);
  const [activeMaterial, setActiveMaterialState] = useState<Material | null>(null);
  const [stats, setStats] = useState<UserStats>(getUserStats());
  const [syncPin, setSyncPinState] = useState<string>(() => getOrCreateSyncPin());
  const [lastSyncedAt, setLastSyncedAt] = useState<number>(() => getLastSuccessfulSyncAt());
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isApplyingSyncRef = useRef(false);
  const pushInFlightRef = useRef(false);
  const pushQueuedRef = useRef(false);
  const localMutationSeqRef = useRef(0);

  const performSyncPush = async (pinOverride?: string): Promise<boolean> => {
    if (pushInFlightRef.current) {
      pushQueuedRef.current = true;
      return true;
    }
    pushInFlightRef.current = true;
    try {
      const pin = pinOverride || getOrCreateSyncPin();
      const snapshot = await exportSyncSnapshot();
      const hasContent =
        Boolean(snapshot.studentName) ||
        (Array.isArray(snapshot.exams) && snapshot.exams.length > 0);
      if (!hasContent) return false;
      const pushTimestamp = Math.max(Date.now(), getLocalSyncUpdatedAt());
      const ok = await pushSyncToServer(pin, snapshot, pushTimestamp);
      if (ok) {
        setLastSyncedAt(getLastSuccessfulSyncAt() || pushTimestamp);
      }
      return ok;
    } catch {
      return false;
    } finally {
      pushInFlightRef.current = false;
      if (pushQueuedRef.current) {
        pushQueuedRef.current = false;
        void performSyncPush();
      }
    }
  };

  const scheduleAutoSync = () => {
    if (isApplyingSyncRef.current) return;
    localMutationSeqRef.current += 1;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null;
      void performSyncPush();
    }, 1800);
  };

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('bilim_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return 'dark';
  });

  useEffect(() => {
    const init = async () => {
      const [loadedExams, loadedMaterials] = await Promise.all([getExams(), getMaterials()]);
      loadedMaterials.sort(
        (a, b) => (a.unitOrder ?? 9999) - (b.unitOrder ?? 9999) || a.createdAt - b.createdAt
      );
      setExams(loadedExams);
      setMaterials(loadedMaterials);

      const params = new URLSearchParams(window.location.search);
      const qScreen = params.get('screen') as ScreenType | null;
      const qExamId = params.get('examId');
      const qMaterialId = params.get('materialId');

      let resolvedExamId = activeExamId;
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
      } else if (!getStudentName()) {
        setCurrentScreen('onboarding');
      } else if (loadedExams.length === 0) {
        setCurrentScreen('wizard');
      }

      // Pull automatico silenzioso all'avvio se esiste uno stato remoto più recente e nessuna scrittura locale in corso
      const pin = getOrCreateSyncPin();
      setSyncPinState(pin);
      const seqBeforePull = localMutationSeqRef.current;
      const remote = await pullSyncFromServer(pin);
      if (
        remote?.found &&
        remote.state &&
        localMutationSeqRef.current === seqBeforePull &&
        remote.updatedAt > getLocalSyncUpdatedAt()
      ) {
        isApplyingSyncRef.current = true;
        try {
          await applySyncSnapshot(remote.state);
          setLocalSyncUpdatedAt(remote.updatedAt);
          setLastSyncedAt(getLastSuccessfulSyncAt() || Date.now());
          const [syncedExams, syncedMats] = await Promise.all([getExams(), getMaterials()]);
          syncedMats.sort(
            (a, b) => (a.unitOrder ?? 9999) - (b.unitOrder ?? 9999) || a.createdAt - b.createdAt
          );
          setExams(syncedExams);
          setMaterials(syncedMats);
          setStudentNameState(getStudentName());
          setStats(getUserStats());
          if (syncedExams.length > 0) {
            const firstId = remote.state.activeExamId || syncedExams[0].id;
            setActiveExamIdState(firstId);
            localStorage.setItem(ACTIVE_EXAM_KEY, firstId);
            if (!qScreen) setCurrentScreen('home');
          }
        } finally {
          isApplyingSyncRef.current = false;
        }
      }
    };

    const flushPendingSync = () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
        void performSyncPush();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPendingSync();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushPendingSync);

    init().catch((err) => console.error('Errore inizializzazione dati locali', err));
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushPendingSync);
    };
  }, []);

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
    scheduleAutoSync();
  };

  const setActiveExamId = (examId: string | null) => {
    setActiveExamIdState(examId);
    if (examId) {
      localStorage.setItem(ACTIVE_EXAM_KEY, examId);
    } else {
      localStorage.removeItem(ACTIVE_EXAM_KEY);
    }
  };

  const refreshExams = async () => {
    try {
      const loaded = await getExams();
      setExams(loaded);
      if (loaded.length === 0) {
        setActiveExamId(null);
      } else if (!activeExamId || !loaded.some((e) => e.id === activeExamId)) {
        setActiveExamId(loaded[0].id);
      }
      scheduleAutoSync();
    } catch (err) {
      console.error('Errore aggiornamento esami', err);
    }
  };

  const refreshMaterials = async () => {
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
      scheduleAutoSync();
    } catch (err) {
      console.error('Errore caricamento unità di studio', err);
    }
  };

  const refreshStats = () => {
    setStats(getUserStats());
    scheduleAutoSync();
  };

  const syncNow = async (): Promise<boolean> => {
    return performSyncPush();
  };

  const linkDevicePin = async (rawPin: string): Promise<{ ok: boolean; found: boolean }> => {
    const clean = rawPin.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{4,22}[A-Z0-9]$/.test(clean)) {
      return { ok: false, found: false };
    }
    const adopted = setSyncPin(clean);
    setSyncPinState(adopted);

    const remote = await pullSyncFromServer(adopted);
    if (remote?.found && remote.state) {
      isApplyingSyncRef.current = true;
      try {
        await applySyncSnapshot(remote.state);
        setLocalSyncUpdatedAt(remote.updatedAt || Date.now());
        setLastSyncedAt(getLastSuccessfulSyncAt() || Date.now());
        const [syncedExams, syncedMats] = await Promise.all([getExams(), getMaterials()]);
        syncedMats.sort(
          (a, b) => (a.unitOrder ?? 9999) - (b.unitOrder ?? 9999) || a.createdAt - b.createdAt
        );
        setExams(syncedExams);
        setMaterials(syncedMats);
        setStudentNameState(getStudentName());
        setStats(getUserStats());
        if (syncedExams.length > 0) {
          const nextId = remote.state.activeExamId || syncedExams[0].id;
          setActiveExamIdState(nextId);
          localStorage.setItem(ACTIVE_EXAM_KEY, nextId);
        }
      } finally {
        isApplyingSyncRef.current = false;
      }
      return { ok: true, found: true };
    }

    const pushed = await performSyncPush(adopted);
    return { ok: pushed, found: false };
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
              'cloze',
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
        syncPin,
        lastSyncedAt,
        syncNow,
        linkDevicePin,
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
