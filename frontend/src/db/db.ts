import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  CardState,
  CatalogCourse,
  ChatMessage,
  Exam,
  Flashcard,
  Material,
  QuizHistory,
  StoredDocument,
  UserStats,
} from '../types';
import unisaCatalogData from '../data/unisaCatalog.json';
import { SyncSnapshotPayload, setLocalSyncUpdatedAt } from '../services/sync';

function touchLocalMutation() {
  setLocalSyncUpdatedAt(Date.now());
}

function scopeMaterialItemId(
  materialId: string,
  rawId: string | undefined,
  fallbackPrefix: string,
  index: number
): string {
  const base = rawId && rawId.trim() ? rawId.trim() : `${fallbackPrefix}_${index + 1}`;
  return base.startsWith(`${materialId}__`) ? base : `${materialId}__${base}`;
}

interface UniStudyDB extends DBSchema {
  exams: {
    key: string;
    value: Exam;
  };
  materials: {
    key: string;
    value: Material;
    indexes: { 'by-exam': string };
  };
  card_state: {
    key: string;
    value: CardState;
    indexes: { 'by-material': string };
  };
  quiz_history: {
    key: string;
    value: QuizHistory;
    indexes: { 'by-material': string };
  };
  chat_messages: {
    key: string;
    value: ChatMessage;
    indexes: { 'by-exam': string; 'by-material': string };
  };
  documents: {
    key: string;
    value: StoredDocument;
    indexes: { 'by-exam': string };
  };
  catalog_courses: {
    key: string;
    value: CatalogCourse;
  };
}

const DB_NAME = 'bilim_db';
const DB_VERSION = 3;
const STUDENT_NAME_KEY = 'unistudy_user_name';
const ACTIVE_EXAM_KEY = 'unistudy_active_exam_id';
const CATALOG_VERSION_KEY = 'unistudy_catalog_version';
const CATALOG_VERSION = 'ie227-2026-v2';

function futureDateISO(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return d.toISOString().split('T')[0];
}

let dbPromise: Promise<IDBPDatabase<UniStudyDB>> | null = null;

export async function getDB(): Promise<IDBPDatabase<UniStudyDB>> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const db = await openDB<UniStudyDB>(DB_NAME, DB_VERSION, {
      async upgrade(db, oldVersion, _newVersion, transaction) {
        if (!db.objectStoreNames.contains('exams')) {
          db.createObjectStore('exams', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('materials')) {
          const matStore = db.createObjectStore('materials', { keyPath: 'id' });
          matStore.createIndex('by-exam', 'examId');
        } else if (oldVersion < 2) {
          const matStore = transaction.objectStore('materials');
          if (!matStore.indexNames.contains('by-exam')) {
            matStore.createIndex('by-exam', 'examId');
          }
        }

        if (!db.objectStoreNames.contains('card_state')) {
          const cardStore = db.createObjectStore('card_state', { keyPath: 'card_id' });
          cardStore.createIndex('by-material', 'material_id');
        }

        if (!db.objectStoreNames.contains('quiz_history')) {
          const quizStore = db.createObjectStore('quiz_history', { keyPath: 'id' });
          quizStore.createIndex('by-material', 'material_id');
        }

        if (!db.objectStoreNames.contains('chat_messages')) {
          const chatStore = db.createObjectStore('chat_messages', { keyPath: 'id' });
          chatStore.createIndex('by-exam', 'examId');
          chatStore.createIndex('by-material', 'materialId');
        }

        if (!db.objectStoreNames.contains('documents')) {
          const docStore = db.createObjectStore('documents', { keyPath: 'id' });
          docStore.createIndex('by-exam', 'examId');
        }

        if (!db.objectStoreNames.contains('catalog_courses')) {
          db.createObjectStore('catalog_courses', { keyPath: 'id' });
        }

        // Pulizia vecchi dati demo pre-v3
        if (oldVersion > 0 && oldVersion < 3) {
          const examsStore = transaction.objectStore('exams');
          await examsStore.delete('exam_ds');
          await examsStore.delete('exam_daa');

          const materialsStore = transaction.objectStore('materials');
          await materialsStore.delete('mat_ds_1');
          await materialsStore.delete('mat_daa_1');

          const quizStore = transaction.objectStore('quiz_history');
          await quizStore.delete('qh_seed_1');
          await quizStore.delete('qh_seed_2');

          const cardStore = transaction.objectStore('card_state');
          for (const demoMatId of ['mat_ds_1', 'mat_daa_1']) {
            const keys = await cardStore.index('by-material').getAllKeys(demoMatId);
            for (const key of keys) {
              await cardStore.delete(key);
            }
          }
        }
      },
    });

    // Popola o aggiorna il catalogo UNISA preservando eventuali corsi personalizzati
    const currentCatalogVer = localStorage.getItem(CATALOG_VERSION_KEY);
    const catalogCount = await db.count('catalog_courses');
    if ((catalogCount === 0 || currentCatalogVer !== CATALOG_VERSION) && Array.isArray(unisaCatalogData)) {
      const existingCourses = await db.getAll('catalog_courses');
      const tx = db.transaction('catalog_courses', 'readwrite');
      const store = tx.objectStore('catalog_courses');
      for (const existing of existingCourses) {
        if (!existing.isCustom) {
          await store.delete(existing.id);
        }
      }
      for (const course of unisaCatalogData as CatalogCourse[]) {
        await store.put(course);
      }
      await tx.done;
      localStorage.setItem(CATALOG_VERSION_KEY, CATALOG_VERSION);
    }

    // Migra eventuali vecchi materiali orfani senza examId
    const existingExams = await db.getAll('exams');
    const existingMaterials = await db.getAll('materials');
    if (existingExams.length === 0 && existingMaterials.some((m) => !m.examId)) {
      const defaultExam: Exam = {
        id: 'exam_migrated',
        name: 'Esame Principale',
        writtenDate: futureDateISO(21),
        oralDate: futureDateISO(28),
        targetGrade: '28',
        totalPages: 120,
        color: 'blue',
        createdAt: Date.now(),
      };
      const tx = db.transaction(['exams', 'materials'], 'readwrite');
      await tx.objectStore('exams').put(defaultExam);
      for (const mat of existingMaterials) {
        if (!mat.examId) {
          await tx.objectStore('materials').put({ ...mat, examId: defaultExam.id });
        }
      }
      await tx.done;
    }

    return db;
  })();

  return dbPromise;
}

// ----------------------------------------------------
// STATISTICHE UTENTE & STREAK
// ----------------------------------------------------
const STATS_KEY = 'bilim_user_stats';

export function getUserStats(): UserStats {
  const data = localStorage.getItem(STATS_KEY);
  if (data) {
    try {
      const parsed = JSON.parse(data);
      return {
        streak: parsed.streak ?? 0,
        lastStudied: parsed.lastStudied ?? null,
        totalCardsReviewed: parsed.totalCardsReviewed ?? 0,
        totalQuizzesTaken: parsed.totalQuizzesTaken ?? 0,
        bossSessionsCompleted: parsed.bossSessionsCompleted ?? 0,
        totalOralReviews: parsed.totalOralReviews ?? 0,
        totalClozeCompleted: parsed.totalClozeCompleted ?? 0,
        focusSessionsCompleted: parsed.focusSessionsCompleted ?? 0,
      };
    } catch {
      // Fallback
    }
  }
  const defaultStats: UserStats = {
    streak: 0,
    lastStudied: null,
    totalCardsReviewed: 0,
    totalQuizzesTaken: 0,
    bossSessionsCompleted: 0,
    totalOralReviews: 0,
    totalClozeCompleted: 0,
    focusSessionsCompleted: 0,
  };
  localStorage.setItem(STATS_KEY, JSON.stringify(defaultStats));
  return defaultStats;
}

export function getStudentName(): string {
  return localStorage.getItem(STUDENT_NAME_KEY) ?? '';
}

export function setStudentName(name: string, skipSyncTimestamp = false): void {
  const trimmed = name.trim();
  if (trimmed) {
    localStorage.setItem(STUDENT_NAME_KEY, trimmed);
  } else {
    localStorage.removeItem(STUDENT_NAME_KEY);
  }
  if (!skipSyncTimestamp) {
    touchLocalMutation();
  }
}

export function saveUserStats(stats: UserStats, skipSyncTimestamp = false) {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  if (!skipSyncTimestamp) {
    touchLocalMutation();
  }
}

export function recordStudySession(): UserStats {
  const stats = getUserStats();
  const todayStr = new Date().toISOString().split('T')[0];

  if (stats.lastStudied === todayStr) {
    return stats;
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().split('T')[0];

  if (stats.lastStudied === yesterdayStr) {
    stats.streak += 1;
  } else {
    stats.streak = 1;
  }

  stats.lastStudied = todayStr;
  saveUserStats(stats);
  return stats;
}

// ----------------------------------------------------
// CRUD ESAMI
// ----------------------------------------------------

export async function getExams(): Promise<Exam[]> {
  const db = await getDB();
  const exams = await db.getAll('exams');
  return exams.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveExam(exam: Exam): Promise<void> {
  const db = await getDB();
  await db.put('exams', exam);
  touchLocalMutation();
}

export async function deleteExam(examId: string): Promise<void> {
  const db = await getDB();
  const materials = await db.getAllFromIndex('materials', 'by-exam', examId);
  for (const m of materials) {
    await deleteMaterial(m.id);
  }
  const tx = db.transaction(['exams', 'chat_messages', 'documents'], 'readwrite');
  await tx.objectStore('exams').delete(examId);
  const chatKeys = await tx.objectStore('chat_messages').index('by-exam').getAllKeys(examId);
  for (const key of chatKeys) {
    await tx.objectStore('chat_messages').delete(key);
  }
  const docKeys = await tx.objectStore('documents').index('by-exam').getAllKeys(examId);
  for (const key of docKeys) {
    await tx.objectStore('documents').delete(key);
  }
  await tx.done;
  touchLocalMutation();
}

// ----------------------------------------------------
// CATALOGO CORSI & DOCUMENTI CARICATI
// ----------------------------------------------------

export async function getCatalogCourses(): Promise<CatalogCourse[]> {
  const db = await getDB();
  const courses = await db.getAll('catalog_courses');
  return courses.sort((a, b) => a.name.localeCompare(b.name, 'it'));
}

export async function saveCatalogCourse(course: CatalogCourse): Promise<void> {
  const db = await getDB();
  await db.put('catalog_courses', course);
}

export async function deleteCatalogCourse(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('catalog_courses', id);
}

export async function getExamDocuments(examId: string): Promise<StoredDocument[]> {
  const db = await getDB();
  const docs = await db.getAllFromIndex('documents', 'by-exam', examId);
  return docs.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getDocument(id: string): Promise<StoredDocument | undefined> {
  const db = await getDB();
  return db.get('documents', id);
}

export async function saveDocument(doc: StoredDocument): Promise<void> {
  const db = await getDB();
  await db.put('documents', doc);
}

export async function deleteDocument(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('documents', id);
}

// ----------------------------------------------------
// CRUD MATERIALI / CAPITOLI
// ----------------------------------------------------

export async function getMaterials(): Promise<Material[]> {
  const db = await getDB();
  return db.getAll('materials');
}

export async function getMaterial(id: string): Promise<Material | undefined> {
  const db = await getDB();
  return db.get('materials', id);
}

export async function addMaterial(material: Material): Promise<void> {
  const db = await getDB();

  if (!material.id) {
    material.id = `mat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
  if (!material.createdAt) {
    material.createdAt = Date.now();
  }

  // Isola gli ID di flashcard e domande orali per unità così più unità sullo stesso corso non collidono su card_state
  material.flashcards = (material.flashcards || []).map((card, idx) => ({
    ...card,
    id: scopeMaterialItemId(material.id, card.id, 'fc', idx),
  }));
  material.oralQuestions = (material.oralQuestions || []).map((oq, idx) => ({
    ...oq,
    id: scopeMaterialItemId(material.id, oq.id, 'or', idx),
  }));

  const tx = db.transaction(['materials', 'card_state'], 'readwrite');
  await tx.objectStore('materials').put(material);

  const stateStore = tx.objectStore('card_state');
  const now = Date.now();
  for (const card of material.flashcards) {
    const existing = await stateStore.get(card.id);
    if (!existing) {
      await stateStore.put({
        card_id: card.id,
        material_id: material.id,
        itemType: 'flashcard',
        difficulty: null,
        nextReview: now,
        reviewCount: 0,
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
      });
    }
  }
  for (const oq of material.oralQuestions || []) {
    const existing = await stateStore.get(oq.id);
    if (!existing) {
      await stateStore.put({
        card_id: oq.id,
        material_id: material.id,
        itemType: 'oral',
        difficulty: null,
        nextReview: now,
        reviewCount: 0,
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
      });
    }
  }
  await tx.done;
  touchLocalMutation();
}

export async function updateMaterial(material: Material): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['materials', 'card_state'], 'readwrite');
  const matStore = tx.objectStore('materials');
  const prevMaterial = await matStore.get(material.id);

  const prevCardIds = new Set((prevMaterial?.flashcards || []).map((c) => c.id));
  const prevOralIds = new Set((prevMaterial?.oralQuestions || []).map((o) => o.id));

  // Mantieni invariati gli ID già associati a questa unità; isola eventuali nuovi ID generati da Gemini (es. fc_1, or_1)
  material.flashcards = (material.flashcards || []).map((card, idx) => ({
    ...card,
    id: prevCardIds.has(card.id)
      ? card.id
      : scopeMaterialItemId(material.id, card.id, 'fc', idx),
  }));
  material.oralQuestions = (material.oralQuestions || []).map((oq, idx) => ({
    ...oq,
    id: prevOralIds.has(oq.id)
      ? oq.id
      : scopeMaterialItemId(material.id, oq.id, 'or', idx),
  }));

  await matStore.put(material);

  const stateStore = tx.objectStore('card_state');
  const now = Date.now();
  for (const card of material.flashcards) {
    const existing = await stateStore.get(card.id);
    if (!existing) {
      await stateStore.put({
        card_id: card.id,
        material_id: material.id,
        itemType: 'flashcard',
        difficulty: null,
        nextReview: now,
        reviewCount: 0,
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
      });
    }
  }
  for (const oq of material.oralQuestions || []) {
    const existing = await stateStore.get(oq.id);
    if (!existing) {
      await stateStore.put({
        card_id: oq.id,
        material_id: material.id,
        itemType: 'oral',
        difficulty: null,
        nextReview: now,
        reviewCount: 0,
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
      });
    }
  }
  await tx.done;
  touchLocalMutation();
}

export async function deleteMaterial(id: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['materials', 'card_state', 'quiz_history', 'chat_messages'],
    'readwrite'
  );

  await tx.objectStore('materials').delete(id);

  const cardStore = tx.objectStore('card_state');
  const cardStates = await cardStore.index('by-material').getAllKeys(id);
  for (const key of cardStates) {
    await cardStore.delete(key);
  }

  const quizStore = tx.objectStore('quiz_history');
  const quizKeys = await quizStore.index('by-material').getAllKeys(id);
  for (const key of quizKeys) {
    await quizStore.delete(key);
  }

  const chatStore = tx.objectStore('chat_messages');
  const chatKeys = await chatStore.index('by-material').getAllKeys(id);
  for (const key of chatKeys) {
    await chatStore.delete(key);
  }

  await tx.done;
}

export async function getCardStates(materialId: string): Promise<CardState[]> {
  const db = await getDB();
  return db.getAllFromIndex('card_state', 'by-material', materialId);
}

export async function getQuizHistory(materialId: string): Promise<QuizHistory[]> {
  const db = await getDB();
  return db.getAllFromIndex('quiz_history', 'by-material', materialId);
}

export async function getAllQuizHistory(): Promise<QuizHistory[]> {
  const db = await getDB();
  return db.getAll('quiz_history');
}

// ----------------------------------------------------
// CHAT TUTOR AI
// ----------------------------------------------------

export async function getChatMessages(
  examId: string,
  materialId: string | null
): Promise<ChatMessage[]> {
  const db = await getDB();
  const all = await db.getAllFromIndex('chat_messages', 'by-exam', examId);
  return all
    .filter((m) => (materialId ? m.materialId === materialId : m.materialId === null))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function addChatMessage(msg: ChatMessage): Promise<void> {
  const db = await getDB();
  await db.put('chat_messages', msg);
}

export async function clearChatMessages(
  examId: string,
  materialId: string | null
): Promise<void> {
  const db = await getDB();
  const all = await db.getAllFromIndex('chat_messages', 'by-exam', examId);
  const tx = db.transaction('chat_messages', 'readwrite');
  for (const m of all) {
    if (materialId ? m.materialId === materialId : m.materialId === null) {
      await tx.objectStore('chat_messages').delete(m.id);
    }
  }
  await tx.done;
}

// ----------------------------------------------------
// MOTORE SPACED REPETITION SM-2
// ----------------------------------------------------

function computeSM2(
  prevEase: number,
  prevReps: number,
  prevInterval: number,
  quality: number
): { easeFactor: number; repetitions: number; intervalDays: number; nextReview: number } {
  const q = Math.max(0, Math.min(5, quality));
  const now = Date.now();

  let ef = prevEase + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (ef < 1.3) ef = 1.3;

  if (q < 3) {
    return {
      easeFactor: Number(ef.toFixed(2)),
      repetitions: 0,
      intervalDays: 0,
      nextReview: now + 10 * 60 * 1000, // 10 minuti
    };
  }

  const repetitions = prevReps + 1;
  let intervalDays = 1;
  if (repetitions === 1) {
    intervalDays = 1;
  } else if (repetitions === 2) {
    intervalDays = 6;
  } else {
    intervalDays = Math.max(1, Math.round(prevInterval * ef));
  }

  return {
    easeFactor: Number(ef.toFixed(2)),
    repetitions,
    intervalDays,
    nextReview: now + intervalDays * 24 * 60 * 60 * 1000,
  };
}

export async function updateCardDifficulty(
  cardId: string,
  materialId: string,
  response: 'missed' | 'shaky' | 'known'
): Promise<CardState> {
  const db = await getDB();
  const tx = db.transaction(['card_state'], 'readwrite');
  const store = tx.objectStore('card_state');

  let state = await store.get(cardId);
  if (!state) {
    state = {
      card_id: cardId,
      material_id: materialId,
      itemType: 'flashcard',
      difficulty: null,
      nextReview: Date.now(),
      reviewCount: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
    };
  }

  const quality = response === 'known' ? 5 : response === 'shaky' ? 3 : 1;
  const sm2 = computeSM2(
    state.easeFactor ?? 2.5,
    state.repetitions ?? 0,
    state.intervalDays ?? 0,
    quality
  );

  state.reviewCount += 1;
  state.difficulty = response;
  state.itemType = 'flashcard';
  state.easeFactor = sm2.easeFactor;
  state.repetitions = sm2.repetitions;
  state.intervalDays = sm2.intervalDays;
  state.nextReview = sm2.nextReview;
  state.lastQuality = quality;

  await store.put(state);
  await tx.done;

  const stats = getUserStats();
  stats.totalCardsReviewed += 1;
  saveUserStats(stats);
  recordStudySession();

  return state;
}

export async function updateOralReview(
  questionId: string,
  materialId: string,
  quality: 1 | 2 | 3 | 4 | 5
): Promise<CardState> {
  const db = await getDB();
  const tx = db.transaction(['card_state'], 'readwrite');
  const store = tx.objectStore('card_state');

  let state = await store.get(questionId);
  if (!state) {
    state = {
      card_id: questionId,
      material_id: materialId,
      itemType: 'oral',
      difficulty: null,
      nextReview: Date.now(),
      reviewCount: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
    };
  }

  const sm2 = computeSM2(
    state.easeFactor ?? 2.5,
    state.repetitions ?? 0,
    state.intervalDays ?? 0,
    quality
  );

  state.reviewCount += 1;
  state.itemType = 'oral';
  state.difficulty = quality >= 4 ? 'known' : quality === 3 ? 'shaky' : 'missed';
  state.easeFactor = sm2.easeFactor;
  state.repetitions = sm2.repetitions;
  state.intervalDays = sm2.intervalDays;
  state.nextReview = sm2.nextReview;
  state.lastQuality = quality;

  await store.put(state);
  await tx.done;

  const stats = getUserStats();
  stats.totalOralReviews = (stats.totalOralReviews ?? 0) + 1;
  saveUserStats(stats);
  recordStudySession();

  return state;
}

export function incrementClozeCompleted(count = 1) {
  const stats = getUserStats();
  stats.totalClozeCompleted = (stats.totalClozeCompleted ?? 0) + count;
  saveUserStats(stats);
  recordStudySession();
}

export function incrementFocusSessions() {
  const stats = getUserStats();
  stats.focusSessionsCompleted = (stats.focusSessionsCompleted ?? 0) + 1;
  saveUserStats(stats);
  recordStudySession();
}

export async function incrementMaterialErrors(materialId: string, delta = 1): Promise<void> {
  if (delta <= 0) return;
  const db = await getDB();
  const tx = db.transaction(['materials'], 'readwrite');
  const store = tx.objectStore('materials');
  const mat = await store.get(materialId);
  if (mat) {
    mat.errorsCount = (mat.errorsCount ?? 0) + delta;
    await store.put(mat);
  }
  await tx.done;
  touchLocalMutation();
}

// Creazione / modifica manuale flashcard
export async function saveManualCard(materialId: string, card: Flashcard): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['materials', 'card_state'], 'readwrite');

  const material = await tx.objectStore('materials').get(materialId);
  if (material) {
    const scopedCardId = material.flashcards.some((f) => f.id === card.id)
      ? card.id
      : scopeMaterialItemId(materialId, card.id, 'fc_manual', material.flashcards.length);
    const nextCard = { ...card, id: scopedCardId };
    const cardIndex = material.flashcards.findIndex((f) => f.id === scopedCardId);
    if (cardIndex >= 0) {
      material.flashcards[cardIndex] = nextCard;
    } else {
      material.flashcards.push(nextCard);
    }
    await tx.objectStore('materials').put(material);

    const stateStore = tx.objectStore('card_state');
    const existingState = await stateStore.get(scopedCardId);
    if (!existingState) {
      await stateStore.put({
        card_id: scopedCardId,
        material_id: materialId,
        itemType: 'flashcard',
        difficulty: null,
        nextReview: Date.now(),
        reviewCount: 0,
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
      });
    }
  }
  await tx.done;
  touchLocalMutation();
}

export async function deleteManualCard(materialId: string, cardId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['materials', 'card_state'], 'readwrite');

  const material = await tx.objectStore('materials').get(materialId);
  if (material) {
    material.flashcards = material.flashcards.filter((f) => f.id !== cardId);
    await tx.objectStore('materials').put(material);
    await tx.objectStore('card_state').delete(cardId);
  }
  await tx.done;
  touchLocalMutation();
}

export async function ensureCardStates(materialId: string, cards: Flashcard[]): Promise<void> {
  if (!cards || cards.length === 0) return;
  const db = await getDB();
  const tx = db.transaction(['card_state'], 'readwrite');
  const store = tx.objectStore('card_state');
  const now = Date.now();
  let createdAny = false;
  for (const card of cards) {
    const existing = await store.get(card.id);
    if (!existing) {
      createdAny = true;
      await store.put({
        card_id: card.id,
        material_id: materialId,
        itemType: 'flashcard',
        difficulty: null,
        nextReview: now,
        reviewCount: 0,
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
      });
    }
  }
  await tx.done;
  if (createdAny) {
    touchLocalMutation();
  }
}

// ----------------------------------------------------
// QUIZ & INTEGRAZIONE SM-2
// ----------------------------------------------------
export async function saveQuizResult(
  materialId: string,
  score: number,
  weakConcepts: string[]
): Promise<QuizHistory> {
  const db = await getDB();
  const id = `qh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const result: QuizHistory = {
    id,
    material_id: materialId,
    score,
    date: Date.now(),
    weakConcepts,
  };

  const tx = db.transaction(['quiz_history', 'card_state', 'materials'], 'readwrite');
  await tx.objectStore('quiz_history').put(result);

  if (weakConcepts.length > 0) {
    const material = await tx.objectStore('materials').get(materialId);
    if (material) {
      const cardStateStore = tx.objectStore('card_state');
      for (const card of material.flashcards) {
        if (weakConcepts.includes(card.concept_id)) {
          const state = await cardStateStore.get(card.id);
          if (state) {
            state.difficulty = 'missed';
            state.nextReview = Date.now() + 10 * 60 * 1000;
            await cardStateStore.put(state);
          }
        }
      }
    }
  }

  await tx.done;

  const stats = getUserStats();
  stats.totalQuizzesTaken += 1;
  saveUserStats(stats);
  recordStudySession();

  return result;
}

export function incrementBossSessions() {
  const stats = getUserStats();
  stats.bossSessionsCompleted += 1;
  saveUserStats(stats);
  recordStudySession();
}

// ----------------------------------------------------
// BACKUP ESPORTAZIONE / IMPORTAZIONE JSON
// ----------------------------------------------------
export async function exportAllDataJSON(): Promise<string> {
  const db = await getDB();
  const exams = await db.getAll('exams');
  const materials = await db.getAll('materials');
  const cardStates = await db.getAll('card_state');
  const quizHistory = await db.getAll('quiz_history');
  const chatMessages = await db.getAll('chat_messages');
  const userStats = getUserStats();

  return JSON.stringify(
    {
      version: 'UniStudy_v2.0',
      exams,
      materials,
      cardStates,
      quizHistory,
      chatMessages,
      userStats,
    },
    null,
    2
  );
}

export async function importAllDataJSON(jsonStr: string): Promise<void> {
  const data = JSON.parse(jsonStr);
  if (data.version !== 'UniStudy_v2.0' && data.version !== 'Bilim_v1.0') {
    throw new Error('Formato backup non riconosciuto.');
  }

  const db = await getDB();
  const tx = db.transaction(
    ['exams', 'materials', 'card_state', 'quiz_history', 'chat_messages'],
    'readwrite'
  );

  await tx.objectStore('exams').clear();
  await tx.objectStore('materials').clear();
  await tx.objectStore('card_state').clear();
  await tx.objectStore('quiz_history').clear();
  await tx.objectStore('chat_messages').clear();

  const exams: Exam[] =
    Array.isArray(data.exams) && data.exams.length > 0
      ? data.exams
      : [
          {
            id: 'exam_imported',
            name: 'Esame Importato',
            writtenDate: null,
            oralDate: null,
            targetGrade: '28',
            totalPages: 120,
            color: 'blue',
            createdAt: Date.now(),
          },
        ];

  for (const ex of exams) {
    await tx.objectStore('exams').put(ex);
  }
  const fallbackExamId = exams[0].id;

  for (const material of data.materials || []) {
    await tx.objectStore('materials').put({
      ...material,
      examId: material.examId || fallbackExamId,
    });
  }
  for (const state of data.cardStates || []) {
    await tx.objectStore('card_state').put(state);
  }
  for (const history of data.quizHistory || []) {
    await tx.objectStore('quiz_history').put(history);
  }
  for (const msg of data.chatMessages || []) {
    await tx.objectStore('chat_messages').put(msg);
  }

  await tx.done;

  if (data.userStats) {
    saveUserStats(data.userStats);
  }
}

export async function exportSyncSnapshot(): Promise<SyncSnapshotPayload> {
  const db = await getDB();
  const [exams, materials, cardStates, quizHistory, chatMessages] = await Promise.all([
    db.getAll('exams'),
    db.getAll('materials'),
    db.getAll('card_state'),
    db.getAll('quiz_history'),
    db.getAll('chat_messages'),
  ]);

  // Escludi sempre il testo sorgente esteso dei libri dallo snapshot sync (< 1 MB per Vercel Hobby)
  const lightMaterials = materials.map((m) => ({
    ...m,
    sourceText: '',
  }));

  return {
    version: 2,
    studentName: getStudentName(),
    activeExamId: localStorage.getItem(ACTIVE_EXAM_KEY),
    exams,
    materials: lightMaterials,
    cardStates,
    quizHistory,
    chatMessages,
    stats: getUserStats(),
  };
}

export async function applySyncSnapshot(snapshot: SyncSnapshotPayload): Promise<void> {
  if (!snapshot || typeof snapshot !== 'object') return;
  const db = await getDB();
  const tx = db.transaction(
    ['exams', 'materials', 'card_state', 'quiz_history', 'chat_messages'],
    'readwrite'
  );

  // Preserva eventuale sourceText già presente localmente in IndexedDB (non sincronizzato via Redis)
  const existingMaterials = await tx.objectStore('materials').getAll();
  const localSourceById = new Map<string, string>(
    existingMaterials.map((m) => [m.id, m.sourceText || ''])
  );

  await tx.objectStore('exams').clear();
  await tx.objectStore('materials').clear();
  await tx.objectStore('card_state').clear();
  await tx.objectStore('quiz_history').clear();
  await tx.objectStore('chat_messages').clear();

  for (const ex of (snapshot.exams || []) as Exam[]) {
    if (ex && ex.id) await tx.objectStore('exams').put(ex);
  }
  for (const mat of (snapshot.materials || []) as Material[]) {
    if (mat && mat.id) {
      await tx.objectStore('materials').put({
        ...mat,
        sourceText: mat.sourceText || localSourceById.get(mat.id) || '',
      });
    }
  }
  for (const st of (snapshot.cardStates || []) as CardState[]) {
    if (st && st.card_id) await tx.objectStore('card_state').put(st);
  }
  for (const qh of (snapshot.quizHistory || []) as QuizHistory[]) {
    if (qh && qh.id) await tx.objectStore('quiz_history').put(qh);
  }
  for (const msg of (snapshot.chatMessages || []) as ChatMessage[]) {
    if (msg && msg.id) await tx.objectStore('chat_messages').put(msg);
  }

  await tx.done;

  if (typeof snapshot.studentName === 'string' && snapshot.studentName.trim()) {
    setStudentName(snapshot.studentName, true);
  }
  if (snapshot.activeExamId) {
    localStorage.setItem(ACTIVE_EXAM_KEY, snapshot.activeExamId);
  }
  if (snapshot.stats && typeof snapshot.stats === 'object') {
    saveUserStats(snapshot.stats as UserStats, true);
  }
}

export async function resetAppDatabase(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['exams', 'materials', 'card_state', 'quiz_history', 'chat_messages', 'documents'],
    'readwrite'
  );
  await tx.objectStore('exams').clear();
  await tx.objectStore('materials').clear();
  await tx.objectStore('card_state').clear();
  await tx.objectStore('quiz_history').clear();
  await tx.objectStore('chat_messages').clear();
  await tx.objectStore('documents').clear();
  await tx.done;

  localStorage.removeItem(STATS_KEY);
  localStorage.removeItem(ACTIVE_EXAM_KEY);
}

export async function clearAllData(): Promise<void> {
  await resetAppDatabase();
}
