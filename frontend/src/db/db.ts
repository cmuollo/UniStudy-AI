import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  CardState,
  CatalogCourse,
  ChatMessage,
  DifficultyLevel,
  Exam,
  ExamColor,
  Flashcard,
  GuidedLesson,
  LessonMode,
  Material,
  OralQuestion,
  QuizHistory,
  QuizQuestion,
  StoredDocument,
  UserStats,
} from '../types';
import unisaCatalogData from '../data/unisaCatalog.json';
import { getSupabaseClient, isSupabaseConfigured, requireSupabaseUser } from '../services/supabase';

interface UnitSourceRecord {
  unit_id: string;
  sourceText: string;
}

interface UniStudyLocalDB extends DBSchema {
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
  unit_sources: {
    key: string;
    value: UnitSourceRecord;
  };
}

const DB_NAME = 'bilim_db';
const DB_VERSION = 4;
const STUDENT_NAME_KEY = 'unistudy_user_name';
const ACTIVE_EXAM_KEY = 'unistudy_active_exam_id';
const STATS_KEY = 'bilim_user_stats';
const CATALOG_VERSION_KEY = 'unistudy_catalog_version';
const CATALOG_VERSION = 'ie227-2026-v2';

function scopeMaterialItemId(
  materialId: string,
  rawId: string | undefined,
  fallbackPrefix: string,
  index: number
): string {
  const base = rawId && rawId.trim() ? rawId.trim() : `${fallbackPrefix}_${index + 1}`;
  return base.startsWith(`${materialId}__`) ? base : `${materialId}__${base}`;
}

let dbPromise: Promise<IDBPDatabase<UniStudyLocalDB>> | null = null;

export async function getDB(): Promise<IDBPDatabase<UniStudyLocalDB>> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const db = await openDB<UniStudyLocalDB>(DB_NAME, DB_VERSION, {
      async upgrade(upgradeDb) {
        if (!upgradeDb.objectStoreNames.contains('chat_messages')) {
          const chatStore = upgradeDb.createObjectStore('chat_messages', { keyPath: 'id' });
          chatStore.createIndex('by-exam', 'examId');
          chatStore.createIndex('by-material', 'materialId');
        }

        if (!upgradeDb.objectStoreNames.contains('documents')) {
          const docStore = upgradeDb.createObjectStore('documents', { keyPath: 'id' });
          docStore.createIndex('by-exam', 'examId');
        }

        if (!upgradeDb.objectStoreNames.contains('catalog_courses')) {
          upgradeDb.createObjectStore('catalog_courses', { keyPath: 'id' });
        }

        if (!upgradeDb.objectStoreNames.contains('unit_sources')) {
          upgradeDb.createObjectStore('unit_sources', { keyPath: 'unit_id' });
        }
      },
    });

    const currentCatalogVer = localStorage.getItem(CATALOG_VERSION_KEY);
    const catalogCount = await db.count('catalog_courses');
    if (
      (catalogCount === 0 || currentCatalogVer !== CATALOG_VERSION) &&
      Array.isArray(unisaCatalogData)
    ) {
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

    return db;
  })();

  return dbPromise;
}

async function saveLocalUnitSource(unitId: string, sourceText?: string): Promise<void> {
  if (!sourceText || !sourceText.trim()) return;
  const db = await getDB();
  await db.put('unit_sources', { unit_id: unitId, sourceText });
}

async function getLocalUnitSourcesMap(): Promise<Map<string, string>> {
  const db = await getDB();
  const rows = await db.getAll('unit_sources');
  return new Map(rows.map((r) => [r.unit_id, r.sourceText]));
}

// ----------------------------------------------------
// STATISTICHE UTENTE & STREAK (Supabase + Cache locale)
// ----------------------------------------------------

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
        focusSessionsCompleted: parsed.focusSessionsCompleted ?? 0,
      };
    } catch {
      // Fallback ai valori di default
    }
  }
  const defaultStats: UserStats = {
    streak: 0,
    lastStudied: null,
    totalCardsReviewed: 0,
    totalQuizzesTaken: 0,
    bossSessionsCompleted: 0,
    totalOralReviews: 0,
    focusSessionsCompleted: 0,
  };
  localStorage.setItem(STATS_KEY, JSON.stringify(defaultStats));
  return defaultStats;
}

export function getStudentName(): string {
  return localStorage.getItem(STUDENT_NAME_KEY) ?? '';
}

async function upsertCloudUserStats(params: {
  studentName?: string;
  activeExamId?: string | null;
  stats?: UserStats;
}): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const client = getSupabaseClient();
    const { data } = await client.auth.getUser();
    const user = data.user;
    if (!user) return;

    const currentStats = params.stats ?? getUserStats();
    const currentName =
      params.studentName !== undefined ? params.studentName : getStudentName();
    const currentActiveExam =
      params.activeExamId !== undefined
        ? params.activeExamId
        : localStorage.getItem(ACTIVE_EXAM_KEY);

    const { error } = await client.from('user_stats').upsert(
      {
        user_id: user.id,
        student_name: currentName,
        active_exam_id: currentActiveExam || null,
        streak: currentStats.streak ?? 0,
        last_studied: currentStats.lastStudied ?? null,
        total_cards_reviewed: currentStats.totalCardsReviewed ?? 0,
        total_quizzes_taken: currentStats.totalQuizzesTaken ?? 0,
        boss_sessions_completed: currentStats.bossSessionsCompleted ?? 0,
        total_oral_reviews: currentStats.totalOralReviews ?? 0,
        focus_sessions_completed: currentStats.focusSessionsCompleted ?? 0,
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      console.error('Errore salvataggio statistiche Supabase:', error.message);
    }
  } catch (err) {
    console.error('Errore salvataggio statistiche cloud:', err);
  }
}

export function setStudentName(name: string): void {
  const trimmed = name.trim();
  if (trimmed) {
    localStorage.setItem(STUDENT_NAME_KEY, trimmed);
  } else {
    localStorage.removeItem(STUDENT_NAME_KEY);
  }
  void upsertCloudUserStats({ studentName: trimmed });
}

export async function persistStudentNameCloud(name: string): Promise<void> {
  const trimmed = name.trim();
  if (trimmed) {
    localStorage.setItem(STUDENT_NAME_KEY, trimmed);
  } else {
    localStorage.removeItem(STUDENT_NAME_KEY);
  }
  await upsertCloudUserStats({ studentName: trimmed });
}

export async function persistActiveExamIdCloud(examId: string | null): Promise<void> {
  if (examId) {
    localStorage.setItem(ACTIVE_EXAM_KEY, examId);
  } else {
    localStorage.removeItem(ACTIVE_EXAM_KEY);
  }
  await upsertCloudUserStats({ activeExamId: examId });
}

export function saveUserStats(stats: UserStats) {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  void upsertCloudUserStats({ stats });
}

async function saveUserStatsBlocking(stats: UserStats): Promise<void> {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  await upsertCloudUserStats({ stats });
}

export async function loadUserStatsFromCloud(): Promise<{
  studentName: string;
  activeExamId: string | null;
  stats: UserStats;
}> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();
  const { data, error } = await client
    .from('user_stats')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) {
    throw new Error(translateDbError('Impossibile caricare il profilo', error));
  }

  const metadataName =
    typeof user.user_metadata?.student_name === 'string'
      ? user.user_metadata.student_name.trim()
      : '';

  if (data) {
    const cloudStats: UserStats = {
      streak: data.streak ?? 0,
      lastStudied: data.last_studied ?? null,
      totalCardsReviewed: data.total_cards_reviewed ?? 0,
      totalQuizzesTaken: data.total_quizzes_taken ?? 0,
      bossSessionsCompleted: data.boss_sessions_completed ?? 0,
      totalOralReviews: data.total_oral_reviews ?? 0,
      focusSessionsCompleted: data.focus_sessions_completed ?? 0,
    };
    const resolvedName = (data.student_name || metadataName || '').trim();
    const resolvedActiveExam = data.active_exam_id ?? null;

    if (resolvedName) {
      localStorage.setItem(STUDENT_NAME_KEY, resolvedName);
    } else {
      localStorage.removeItem(STUDENT_NAME_KEY);
    }
    if (resolvedActiveExam) {
      localStorage.setItem(ACTIVE_EXAM_KEY, resolvedActiveExam);
    } else {
      localStorage.removeItem(ACTIVE_EXAM_KEY);
    }
    localStorage.setItem(STATS_KEY, JSON.stringify(cloudStats));

    return {
      studentName: resolvedName,
      activeExamId: resolvedActiveExam,
      stats: cloudStats,
    };
  }

  const freshStats: UserStats = {
    streak: 0,
    lastStudied: null,
    totalCardsReviewed: 0,
    totalQuizzesTaken: 0,
    bossSessionsCompleted: 0,
    totalOralReviews: 0,
    focusSessionsCompleted: 0,
  };
  if (metadataName) {
    localStorage.setItem(STUDENT_NAME_KEY, metadataName);
  } else {
    localStorage.removeItem(STUDENT_NAME_KEY);
  }
  localStorage.removeItem(ACTIVE_EXAM_KEY);
  localStorage.setItem(STATS_KEY, JSON.stringify(freshStats));

  await upsertCloudUserStats({
    studentName: metadataName,
    activeExamId: null,
    stats: freshStats,
  });

  return {
    studentName: metadataName,
    activeExamId: null,
    stats: freshStats,
  };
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
// MAPPERS POSTGRESQL <-> FRONTEND
// ----------------------------------------------------

type DbRow = Record<string, unknown>;

function toInt(val: unknown, fallback: number): number {
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num) : fallback;
}

function toIntOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num) : null;
}

function translateDbError(prefix: string, err: { message?: string; code?: string }): string {
  const msg = err?.message || 'Errore sconosciuto';
  const lower = msg.toLowerCase();
  if (
    err?.code === '42P01' ||
    err?.code === 'PGRST205' ||
    lower.includes('does not exist') ||
    lower.includes('could not find the table')
  ) {
    return `${prefix}: tabelle Supabase non ancora inizializzate (esegui supabase/schema.sql su Supabase).`;
  }
  if (
    err?.code === '42501' ||
    lower.includes('permission denied') ||
    lower.includes('row-level security')
  ) {
    return `${prefix}: permessi mancanti sulle tabelle Supabase (42501). Esegui lo script GRANT + RLS in supabase/schema.sql dal SQL Editor di Supabase.`;
  }
  return `${prefix}: ${msg}`;
}

function rowToExam(row: DbRow): Exam {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    code: row.code ? String(row.code) : undefined,
    writtenDate: row.written_date ? String(row.written_date) : null,
    oralDate: row.oral_date ? String(row.oral_date) : null,
    targetGrade: String(row.target_grade || '28'),
    totalPages: typeof row.total_pages === 'number' ? row.total_pages : undefined,
    color: (row.color as ExamColor) || 'blue',
    cfu: typeof row.cfu === 'number' ? row.cfu : undefined,
    curriculum: row.curriculum ? String(row.curriculum) : undefined,
    knowledgeLevel: (row.knowledge_level as DifficultyLevel) || 'intermedio',
    deadlineDays: typeof row.deadline_days === 'number' ? row.deadline_days : undefined,
    createdAt: Number(row.created_at) || Date.now(),
  };
}

function examToRow(exam: Exam, userId: string): DbRow {
  return {
    id: exam.id,
    user_id: userId,
    name: exam.name,
    code: exam.code || null,
    written_date: exam.writtenDate || null,
    oral_date: exam.oralDate || null,
    target_grade: exam.targetGrade,
    total_pages: toIntOrNull(exam.totalPages),
    color: exam.color || 'blue',
    cfu: toIntOrNull(exam.cfu),
    curriculum: exam.curriculum || null,
    knowledge_level: exam.knowledgeLevel || 'intermedio',
    deadline_days: toIntOrNull(exam.deadlineDays),
    created_at: toInt(exam.createdAt, Date.now()),
  };
}

function rowToFlashcard(row: DbRow): Flashcard {
  return {
    id: String(row.id),
    front: String(row.front || ''),
    back: String(row.back || ''),
    concept_id: String(row.concept_id || 'c_general'),
    difficulty: (row.difficulty as Flashcard['difficulty']) ?? null,
  };
}

function rowToCardState(row: DbRow): CardState {
  return {
    card_id: String(row.id),
    material_id: String(row.unit_id),
    itemType: 'flashcard',
    difficulty: (row.difficulty as CardState['difficulty']) ?? null,
    nextReview: Number(row.next_review) || Date.now(),
    reviewCount: Number(row.review_count) || 0,
    intervalDays: Number(row.interval_days) || 0,
    easeFactor: typeof row.ease_factor === 'number' ? row.ease_factor : 2.5,
    repetitions: Number(row.repetitions) || 0,
    lastQuality: typeof row.last_quality === 'number' ? row.last_quality : undefined,
  };
}

function rowToMaterial(row: DbRow, flashcards: Flashcard[], sourceText?: string): Material {
  const docId = row.document_id ? String(row.document_id) : undefined;
  const docIds = Array.isArray(row.document_ids)
    ? (row.document_ids as string[])
    : docId
    ? [docId]
    : [];

  return {
    id: String(row.id),
    examId: String(row.exam_id),
    title: String(row.title || ''),
    summary: String(row.summary || ''),
    concepts: Array.isArray(row.concepts) ? row.concepts : [],
    flashcards,
    quiz: Array.isArray(row.quiz_data) ? (row.quiz_data as QuizQuestion[]) : [],
    oralQuestions: Array.isArray(row.oral_data) ? (row.oral_data as OralQuestion[]) : [],
    oralStates:
      row.oral_states && typeof row.oral_states === 'object'
        ? (row.oral_states as Record<string, CardState>)
        : {},
    guidedLesson: (row.lesson_content as GuidedLesson | null) || undefined,
    sourceText: sourceText || '',
    pageRange: row.page_range ? String(row.page_range) : undefined,
    pageCount: typeof row.page_count === 'number' ? row.page_count : undefined,
    completed: Boolean(row.completed),
    createdAt: Number(row.created_at) || Date.now(),
    isTruncated: Boolean(row.is_truncated),
    unitOrder: typeof row.unit_order === 'number' ? row.unit_order : 1,
    lessonMode: (row.lesson_mode as LessonMode) || 'full',
    difficultyLevel: (row.difficulty_level as DifficultyLevel) || 'intermedio',
    alreadyStudied: Boolean(row.already_studied),
    isPlannedOnly: Boolean(row.is_planned_only),
    documentId: docId || docIds[0],
    documentIds: docIds,
    selectedPages: Array.isArray(row.selected_pages) ? (row.selected_pages as number[]) : [],
    selectedSectionIds: Array.isArray(row.selected_section_ids)
      ? (row.selected_section_ids as string[])
      : [],
    errorsCount: typeof row.errors_count === 'number' ? row.errors_count : 0,
  };
}

function materialToUnitRow(material: Material, userId: string): DbRow {
  const docIds =
    material.documentIds && material.documentIds.length > 0
      ? material.documentIds
      : material.documentId
      ? [material.documentId]
      : [];
  return {
    id: material.id,
    user_id: userId,
    exam_id: material.examId,
    title: material.title,
    summary: material.summary || '',
    concepts: material.concepts || [],
    unit_order: toInt(material.unitOrder, 1),
    completed: Boolean(material.completed),
    lesson_content: material.guidedLesson || null,
    quiz_data: material.quiz || [],
    oral_data: material.oralQuestions || [],
    oral_states: material.oralStates || {},
    page_range: material.pageRange || null,
    page_count: toIntOrNull(material.pageCount),
    difficulty_level: material.difficultyLevel || 'intermedio',
    lesson_mode: material.lessonMode || 'full',
    already_studied: Boolean(material.alreadyStudied),
    is_planned_only: Boolean(material.isPlannedOnly),
    is_truncated: Boolean(material.isTruncated),
    document_id: material.documentId || docIds[0] || null,
    document_ids: docIds,
    selected_pages: material.selectedPages || [],
    selected_section_ids: material.selectedSectionIds || [],
    errors_count: toInt(material.errorsCount, 0),
    created_at: toInt(material.createdAt, Date.now()),
  };
}

function newFlashcardRow(
  card: Flashcard,
  unitId: string,
  userId: string,
  createdAtOffset = 0
): DbRow {
  const now = Date.now();
  return {
    id: card.id,
    user_id: userId,
    unit_id: unitId,
    front: card.front,
    back: card.back,
    concept_id: card.concept_id || 'c_general',
    difficulty: card.difficulty ?? null,
    next_review: now,
    review_count: 0,
    interval_days: 0,
    ease_factor: 2.5,
    repetitions: 0,
    last_quality: null,
    created_at: now + createdAtOffset,
  };
}

// ----------------------------------------------------
// CRUD ESAMI (Supabase)
// ----------------------------------------------------

export async function getExams(): Promise<Exam[]> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();
  const { data, error } = await client
    .from('exams')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(translateDbError('Errore caricamento esami', error));
  }
  return (data || []).map((r) => rowToExam(r as DbRow));
}

export async function saveExam(exam: Exam): Promise<void> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();
  const { error } = await client
    .from('exams')
    .upsert(examToRow(exam, user.id), { onConflict: 'id' });

  if (error) {
    throw new Error(translateDbError('Impossibile salvare l’esame', error));
  }
}

export async function deleteExam(examId: string): Promise<void> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { data: unitRows } = await client
    .from('units')
    .select('id')
    .eq('user_id', user.id)
    .eq('exam_id', examId);

  const { error } = await client
    .from('exams')
    .delete()
    .eq('id', examId)
    .eq('user_id', user.id);

  if (error) {
    throw new Error(translateDbError('Impossibile eliminare l’esame', error));
  }

  const db = await getDB();
  const tx = db.transaction(['chat_messages', 'documents', 'unit_sources'], 'readwrite');
  const chatKeys = await tx.objectStore('chat_messages').index('by-exam').getAllKeys(examId);
  for (const key of chatKeys) {
    await tx.objectStore('chat_messages').delete(key);
  }
  const docKeys = await tx.objectStore('documents').index('by-exam').getAllKeys(examId);
  for (const key of docKeys) {
    await tx.objectStore('documents').delete(key);
  }
  for (const u of unitRows || []) {
    await tx.objectStore('unit_sources').delete(String(u.id));
  }
  await tx.done;
}

// ----------------------------------------------------
// CATALOGO CORSI & DOCUMENTI CARICATI (Locale IndexedDB)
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
// CRUD UNITÀ / LIVELLI & FLASHCARD (Supabase)
// ----------------------------------------------------

export async function getMaterials(): Promise<Material[]> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const [unitsRes, cardsRes, localSources] = await Promise.all([
    client
      .from('units')
      .select('*')
      .eq('user_id', user.id)
      .order('unit_order', { ascending: true })
      .order('created_at', { ascending: true }),
    client
      .from('flashcards')
      .select('id, unit_id, front, back, concept_id, difficulty, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true }),
    getLocalUnitSourcesMap(),
  ]);

  if (unitsRes.error) {
    throw new Error(translateDbError('Errore caricamento unità', unitsRes.error));
  }
  if (cardsRes.error) {
    throw new Error(translateDbError('Errore caricamento flashcard', cardsRes.error));
  }

  const cardsByUnit = new Map<string, Flashcard[]>();
  for (const raw of cardsRes.data || []) {
    const row = raw as DbRow;
    const uId = String(row.unit_id);
    const list = cardsByUnit.get(uId) || [];
    list.push(rowToFlashcard(row));
    cardsByUnit.set(uId, list);
  }

  return (unitsRes.data || []).map((raw) => {
    const row = raw as DbRow;
    const uId = String(row.id);
    return rowToMaterial(row, cardsByUnit.get(uId) || [], localSources.get(uId));
  });
}

function normalizeMaterialIds(material: Material): Material {
  const id =
    material.id || `mat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const createdAt = material.createdAt || Date.now();
  return {
    ...material,
    id,
    createdAt,
    flashcards: (material.flashcards || []).map((card, idx) => ({
      ...card,
      id: scopeMaterialItemId(id, card.id, 'fc', idx),
    })),
    oralQuestions: (material.oralQuestions || []).map((oq, idx) => ({
      ...oq,
      id: scopeMaterialItemId(id, oq.id, 'or', idx),
    })),
  };
}

export async function addMaterial(material: Material): Promise<void> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();
  const normalized = normalizeMaterialIds(material);

  Object.assign(material, normalized);

  await saveLocalUnitSource(normalized.id, normalized.sourceText);

  const { error: unitErr } = await client
    .from('units')
    .upsert(materialToUnitRow(normalized, user.id), { onConflict: 'id' });

  if (unitErr) {
    throw new Error(translateDbError('Impossibile salvare il livello', unitErr));
  }

  if (normalized.flashcards.length > 0) {
    const { data: existingCards } = await client
      .from('flashcards')
      .select('id')
      .eq('user_id', user.id)
      .eq('unit_id', normalized.id);
    const existingSet = new Set((existingCards || []).map((c) => String(c.id)));
    const newRows = normalized.flashcards
      .filter((c) => !existingSet.has(c.id))
      .map((card, idx) => newFlashcardRow(card, normalized.id, user.id, idx));

    if (newRows.length > 0) {
      const { error: cardErr } = await client.from('flashcards').insert(newRows);
      if (cardErr) {
        throw new Error(translateDbError('Impossibile salvare le flashcard', cardErr));
      }
    }
  }
}

export async function addMaterialsBatch(materialsList: Material[]): Promise<void> {
  if (!materialsList || materialsList.length === 0) return;

  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const normalizedList = materialsList.map((mat, idx) =>
    normalizeMaterialIds({
      ...mat,
      createdAt: mat.createdAt || Date.now() + idx,
    })
  );

  for (const mat of normalizedList) {
    if (mat.sourceText && mat.sourceText.trim()) {
      await saveLocalUnitSource(mat.id, mat.sourceText);
    }
  }

  const unitRows = normalizedList.map((mat) => materialToUnitRow(mat, user.id));
  const CHUNK_SIZE = 25;
  for (let i = 0; i < unitRows.length; i += CHUNK_SIZE) {
    const chunk = unitRows.slice(i, i + CHUNK_SIZE);
    const { error: unitsErr } = await client
      .from('units')
      .upsert(chunk, { onConflict: 'id' });

    if (unitsErr) {
      throw new Error(translateDbError('Impossibile creare i livelli del percorso', unitsErr));
    }
  }

  const cardRows: DbRow[] = [];
  let offset = 0;
  for (const mat of normalizedList) {
    for (const card of mat.flashcards) {
      cardRows.push(newFlashcardRow(card, mat.id, user.id, offset++));
    }
  }

  for (let i = 0; i < cardRows.length; i += CHUNK_SIZE) {
    const chunk = cardRows.slice(i, i + CHUNK_SIZE);
    const { error: cardsErr } = await client
      .from('flashcards')
      .upsert(chunk, { onConflict: 'id' });
    if (cardsErr) {
      throw new Error(translateDbError('Impossibile salvare le flashcard iniziali', cardsErr));
    }
  }
}

export async function updateMaterial(material: Material): Promise<void> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { data: existingCardsData } = await client
    .from('flashcards')
    .select('id')
    .eq('user_id', user.id)
    .eq('unit_id', material.id);

  const existingCardIds = new Set((existingCardsData || []).map((c) => String(c.id)));

  const scopedFlashcards = (material.flashcards || []).map((card, idx) => ({
    ...card,
    id: existingCardIds.has(card.id)
      ? card.id
      : scopeMaterialItemId(material.id, card.id, 'fc', idx),
  }));

  const scopedOral = (material.oralQuestions || []).map((oq, idx) => ({
    ...oq,
    id: oq.id && oq.id.startsWith(`${material.id}__`)
      ? oq.id
      : scopeMaterialItemId(material.id, oq.id, 'or', idx),
  }));

  const updatedMaterial: Material = {
    ...material,
    flashcards: scopedFlashcards,
    oralQuestions: scopedOral,
  };
  Object.assign(material, updatedMaterial);

  await saveLocalUnitSource(updatedMaterial.id, updatedMaterial.sourceText);

  const { error: unitErr } = await client
    .from('units')
    .upsert(materialToUnitRow(updatedMaterial, user.id), { onConflict: 'id' });

  if (unitErr) {
    throw new Error(translateDbError('Impossibile aggiornare il livello', unitErr));
  }

  // Inserisce SOLO le nuove flashcard preservando interamente gli stati SM-2 esistenti
  const missingRows = scopedFlashcards
    .filter((card) => !existingCardIds.has(card.id))
    .map((card, idx) => newFlashcardRow(card, updatedMaterial.id, user.id, idx));

  if (missingRows.length > 0) {
    const { error: cardErr } = await client.from('flashcards').insert(missingRows);
    if (cardErr) {
      throw new Error(translateDbError('Impossibile aggiungere le nuove flashcard', cardErr));
    }
  }
}

export async function deleteMaterial(id: string): Promise<void> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { error } = await client
    .from('units')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) {
    throw new Error(translateDbError('Impossibile eliminare il livello', error));
  }

  const db = await getDB();
  const tx = db.transaction(['chat_messages', 'unit_sources'], 'readwrite');
  const chatKeys = await tx.objectStore('chat_messages').index('by-material').getAllKeys(id);
  for (const key of chatKeys) {
    await tx.objectStore('chat_messages').delete(key);
  }
  await tx.objectStore('unit_sources').delete(id);
  await tx.done;
}

export async function getCardStates(materialId: string): Promise<CardState[]> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const [cardsRes, unitRes] = await Promise.all([
    client
      .from('flashcards')
      .select('*')
      .eq('user_id', user.id)
      .eq('unit_id', materialId),
    client
      .from('units')
      .select('oral_states')
      .eq('user_id', user.id)
      .eq('id', materialId)
      .maybeSingle(),
  ]);

  if (cardsRes.error) {
    throw new Error(`Errore lettura stati flashcard: ${cardsRes.error.message}`);
  }

  const states: CardState[] = (cardsRes.data || []).map((r) => rowToCardState(r as DbRow));
  const oralStatesMap = unitRes.data?.oral_states as Record<string, CardState> | undefined;
  if (oralStatesMap && typeof oralStatesMap === 'object') {
    for (const val of Object.values(oralStatesMap)) {
      if (val && val.card_id) states.push(val);
    }
  }
  return states;
}

export async function getAllCardStates(): Promise<CardState[]> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const [cardsRes, unitsRes] = await Promise.all([
    client.from('flashcards').select('*').eq('user_id', user.id),
    client.from('units').select('oral_states').eq('user_id', user.id),
  ]);

  if (cardsRes.error) {
    throw new Error(`Errore lettura stati SM-2: ${cardsRes.error.message}`);
  }

  const states: CardState[] = (cardsRes.data || []).map((r) => rowToCardState(r as DbRow));
  for (const u of unitsRes.data || []) {
    const oralStatesMap = (u as DbRow).oral_states as Record<string, CardState> | undefined;
    if (oralStatesMap && typeof oralStatesMap === 'object') {
      for (const val of Object.values(oralStatesMap)) {
        if (val && val.card_id) states.push(val);
      }
    }
  }
  return states;
}

export async function getQuizHistory(materialId: string): Promise<QuizHistory[]> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();
  const { data, error } = await client
    .from('quiz_history')
    .select('*')
    .eq('user_id', user.id)
    .eq('unit_id', materialId)
    .order('date', { ascending: false });

  if (error) {
    throw new Error(`Errore caricamento cronologia quiz: ${error.message}`);
  }
  return (data || []).map((raw) => {
    const row = raw as DbRow;
    return {
      id: String(row.id),
      material_id: String(row.unit_id),
      score: Number(row.score) || 0,
      totalQuestions: typeof row.total_questions === 'number' ? row.total_questions : 8,
      date: Number(row.date) || Date.now(),
      weakConcepts: Array.isArray(row.weak_concepts) ? (row.weak_concepts as string[]) : [],
    };
  });
}

export async function getAllQuizHistory(): Promise<QuizHistory[]> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();
  const { data, error } = await client
    .from('quiz_history')
    .select('*')
    .eq('user_id', user.id)
    .order('date', { ascending: false });

  if (error) {
    throw new Error(`Errore caricamento storico quiz: ${error.message}`);
  }
  return (data || []).map((raw) => {
    const row = raw as DbRow;
    return {
      id: String(row.id),
      material_id: String(row.unit_id),
      score: Number(row.score) || 0,
      totalQuestions: typeof row.total_questions === 'number' ? row.total_questions : 8,
      date: Number(row.date) || Date.now(),
      weakConcepts: Array.isArray(row.weak_concepts) ? (row.weak_concepts as string[]) : [],
    };
  });
}

// ----------------------------------------------------
// CHAT TUTOR AI (Locale IndexedDB)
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
// MOTORE SPACED REPETITION SM-2 (Supabase Blocking)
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
      nextReview: now + 10 * 60 * 1000,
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
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { data: currentRow, error: readErr } = await client
    .from('flashcards')
    .select('*')
    .eq('user_id', user.id)
    .eq('id', cardId)
    .maybeSingle();

  if (readErr) {
    throw new Error(`Errore lettura flashcard: ${readErr.message}`);
  }

  const prevEase = typeof currentRow?.ease_factor === 'number' ? currentRow.ease_factor : 2.5;
  const prevReps = Number(currentRow?.repetitions) || 0;
  const prevInterval = Number(currentRow?.interval_days) || 0;
  const prevReviews = Number(currentRow?.review_count) || 0;

  const quality = response === 'known' ? 5 : response === 'shaky' ? 3 : 1;
  const sm2 = computeSM2(prevEase, prevReps, prevInterval, quality);
  const nextReviewCount = prevReviews + 1;

  if (currentRow) {
    const { error: updateErr } = await client
      .from('flashcards')
      .update({
        difficulty: response,
        review_count: nextReviewCount,
        ease_factor: sm2.easeFactor,
        repetitions: sm2.repetitions,
        interval_days: sm2.intervalDays,
        next_review: sm2.nextReview,
        last_quality: quality,
      })
      .eq('id', cardId)
      .eq('user_id', user.id);

    if (updateErr) {
      throw new Error(`Errore aggiornamento SM-2: ${updateErr.message}`);
    }
  }

  const stats = getUserStats();
  stats.totalCardsReviewed += 1;
  const todayStr = new Date().toISOString().split('T')[0];
  if (stats.lastStudied !== todayStr) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split('T')[0];
    stats.streak = stats.lastStudied === yesterdayStr ? stats.streak + 1 : 1;
    stats.lastStudied = todayStr;
  }
  await saveUserStatsBlocking(stats);

  return {
    card_id: cardId,
    material_id: materialId,
    itemType: 'flashcard',
    difficulty: response,
    nextReview: sm2.nextReview,
    reviewCount: nextReviewCount,
    intervalDays: sm2.intervalDays,
    easeFactor: sm2.easeFactor,
    repetitions: sm2.repetitions,
    lastQuality: quality,
  };
}

export async function updateOralReview(
  questionId: string,
  materialId: string,
  quality: 1 | 2 | 3 | 4 | 5
): Promise<CardState> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { data: unitRow, error: readErr } = await client
    .from('units')
    .select('oral_states')
    .eq('user_id', user.id)
    .eq('id', materialId)
    .maybeSingle();

  if (readErr) {
    throw new Error(`Errore lettura stato orale: ${readErr.message}`);
  }

  const oralStates = {
    ...((unitRow?.oral_states as Record<string, CardState>) || {}),
  };

  const prev = oralStates[questionId] || {
    card_id: questionId,
    material_id: materialId,
    itemType: 'oral' as const,
    difficulty: null,
    nextReview: Date.now(),
    reviewCount: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
  };

  const sm2 = computeSM2(
    prev.easeFactor ?? 2.5,
    prev.repetitions ?? 0,
    prev.intervalDays ?? 0,
    quality
  );

  const nextState: CardState = {
    card_id: questionId,
    material_id: materialId,
    itemType: 'oral',
    difficulty: quality >= 4 ? 'known' : quality === 3 ? 'shaky' : 'missed',
    reviewCount: (prev.reviewCount ?? 0) + 1,
    easeFactor: sm2.easeFactor,
    repetitions: sm2.repetitions,
    intervalDays: sm2.intervalDays,
    nextReview: sm2.nextReview,
    lastQuality: quality,
  };

  oralStates[questionId] = nextState;

  const { error: updErr } = await client
    .from('units')
    .update({ oral_states: oralStates })
    .eq('id', materialId)
    .eq('user_id', user.id);

  if (updErr) {
    throw new Error(`Errore salvataggio valutazione orale: ${updErr.message}`);
  }

  const stats = getUserStats();
  stats.totalOralReviews = (stats.totalOralReviews ?? 0) + 1;
  saveUserStats(stats);
  recordStudySession();

  return nextState;
}

export function incrementFocusSessions() {
  const stats = getUserStats();
  stats.focusSessionsCompleted = (stats.focusSessionsCompleted ?? 0) + 1;
  saveUserStats(stats);
  recordStudySession();
}

export async function incrementMaterialErrors(materialId: string, delta = 1): Promise<void> {
  if (delta <= 0) return;
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { data } = await client
    .from('units')
    .select('errors_count')
    .eq('user_id', user.id)
    .eq('id', materialId)
    .maybeSingle();

  const nextCount = (Number(data?.errors_count) || 0) + delta;
  await client
    .from('units')
    .update({ errors_count: nextCount })
    .eq('id', materialId)
    .eq('user_id', user.id);
}

// Creazione / modifica manuale flashcard (preservando stato SM-2)
export async function saveManualCard(materialId: string, card: Flashcard): Promise<void> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { data: existingCards } = await client
    .from('flashcards')
    .select('id')
    .eq('user_id', user.id)
    .eq('unit_id', materialId);

  const existingIds = new Set((existingCards || []).map((c) => String(c.id)));
  const scopedCardId = existingIds.has(card.id)
    ? card.id
    : scopeMaterialItemId(materialId, card.id, 'fc_manual', existingIds.size);

  if (existingIds.has(scopedCardId)) {
    const { error } = await client
      .from('flashcards')
      .update({
        front: card.front,
        back: card.back,
        concept_id: card.concept_id || 'c_custom',
      })
      .eq('id', scopedCardId)
      .eq('user_id', user.id);
    if (error) {
      throw new Error(`Impossibile aggiornare la flashcard: ${error.message}`);
    }
  } else {
    const row = newFlashcardRow({ ...card, id: scopedCardId }, materialId, user.id, 0);
    const { error } = await client.from('flashcards').insert(row);
    if (error) {
      throw new Error(`Impossibile creare la flashcard: ${error.message}`);
    }
  }
}

export async function deleteManualCard(materialId: string, cardId: string): Promise<void> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { error } = await client
    .from('flashcards')
    .delete()
    .eq('id', cardId)
    .eq('unit_id', materialId)
    .eq('user_id', user.id);

  if (error) {
    throw new Error(`Impossibile eliminare la flashcard: ${error.message}`);
  }
}

export async function ensureCardStates(materialId: string, cards: Flashcard[]): Promise<void> {
  if (!cards || cards.length === 0) return;
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const { data: existingRows } = await client
    .from('flashcards')
    .select('id')
    .eq('user_id', user.id)
    .eq('unit_id', materialId);

  const existingSet = new Set((existingRows || []).map((r) => String(r.id)));
  const missing = cards
    .filter((c) => !existingSet.has(c.id))
    .map((c, idx) => newFlashcardRow(c, materialId, user.id, idx));

  if (missing.length > 0) {
    const { error } = await client.from('flashcards').insert(missing);
    if (error) {
      throw new Error(`Impossibile inizializzare le schede SM-2: ${error.message}`);
    }
  }
}

// ----------------------------------------------------
// QUIZ & INTEGRAZIONE SM-2
// ----------------------------------------------------

export async function saveQuizResult(
  materialId: string,
  score: number,
  weakConcepts: string[],
  totalQuestions = 8
): Promise<QuizHistory> {
  const client = getSupabaseClient();
  const user = await requireSupabaseUser();
  const id = `qh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();

  const { error } = await client.from('quiz_history').insert({
    id,
    user_id: user.id,
    unit_id: materialId,
    score,
    total_questions: totalQuestions,
    date: now,
    weak_concepts: weakConcepts,
  });

  if (error) {
    throw new Error(`Impossibile salvare il risultato del quiz: ${error.message}`);
  }

  if (weakConcepts.length > 0) {
    await client
      .from('flashcards')
      .update({
        difficulty: 'missed',
        next_review: now + 10 * 60 * 1000,
      })
      .eq('user_id', user.id)
      .eq('unit_id', materialId)
      .in('concept_id', weakConcepts);
  }

  const stats = getUserStats();
  stats.totalQuizzesTaken += 1;
  const todayStr = new Date().toISOString().split('T')[0];
  if (stats.lastStudied !== todayStr) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split('T')[0];
    stats.streak = stats.lastStudied === yesterdayStr ? stats.streak + 1 : 1;
    stats.lastStudied = todayStr;
  }
  await saveUserStatsBlocking(stats);

  return {
    id,
    material_id: materialId,
    score,
    totalQuestions,
    date: now,
    weakConcepts,
  };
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
  const [exams, materials, cardStates, quizHistory] = await Promise.all([
    getExams(),
    getMaterials(),
    getAllCardStates(),
    getAllQuizHistory(),
  ]);
  const db = await getDB();
  const chatMessages = await db.getAll('chat_messages');
  const userStats = getUserStats();

  return JSON.stringify(
    {
      version: 'UniStudy_v3.0',
      exams,
      materials: materials.map(({ sourceText: _omit, ...rest }) => rest),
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
  if (
    data.version !== 'UniStudy_v3.0' &&
    data.version !== 'UniStudy_v2.0' &&
    data.version !== 'Bilim_v1.0'
  ) {
    throw new Error('Formato backup non riconosciuto.');
  }

  const client = getSupabaseClient();
  const user = await requireSupabaseUser();

  const exams: Exam[] = Array.isArray(data.exams) ? data.exams : [];
  for (const ex of exams) {
    await saveExam(ex);
  }

  const mats: Material[] = Array.isArray(data.materials) ? data.materials : [];
  for (const m of mats) {
    await addMaterial(m);
  }

  for (const qh of (data.quizHistory || []) as QuizHistory[]) {
    if (!qh?.id || !qh?.material_id) continue;
    await client.from('quiz_history').upsert(
      {
        id: qh.id,
        user_id: user.id,
        unit_id: qh.material_id,
        score: qh.score ?? 0,
        total_questions: qh.totalQuestions ?? 8,
        date: qh.date ?? Date.now(),
        weak_concepts: qh.weakConcepts || [],
      },
      { onConflict: 'id' }
    );
  }

  const db = await getDB();
  const tx = db.transaction('chat_messages', 'readwrite');
  for (const msg of (data.chatMessages || []) as ChatMessage[]) {
    if (msg?.id) await tx.objectStore('chat_messages').put(msg);
  }
  await tx.done;

  if (data.userStats) {
    await saveUserStatsBlocking(data.userStats);
  }
}

export async function resetAppDatabase(): Promise<void> {
  if (isSupabaseConfigured) {
    const client = getSupabaseClient();
    const user = await requireSupabaseUser();
    await client.from('exams').delete().eq('user_id', user.id);
    await client.from('quiz_history').delete().eq('user_id', user.id);
  }

  const db = await getDB();
  const tx = db.transaction(['chat_messages', 'documents', 'unit_sources'], 'readwrite');
  await tx.objectStore('chat_messages').clear();
  await tx.objectStore('documents').clear();
  await tx.objectStore('unit_sources').clear();
  await tx.done;

  localStorage.removeItem(STATS_KEY);
  localStorage.removeItem(ACTIVE_EXAM_KEY);
  localStorage.removeItem(STUDENT_NAME_KEY);

  await upsertCloudUserStats({
    studentName: '',
    activeExamId: null,
    stats: {
      streak: 0,
      lastStudied: null,
      totalCardsReviewed: 0,
      totalQuizzesTaken: 0,
      bossSessionsCompleted: 0,
      totalOralReviews: 0,
      focusSessionsCompleted: 0,
    },
  });
}

export async function clearAllData(): Promise<void> {
  await resetAppDatabase();
}
