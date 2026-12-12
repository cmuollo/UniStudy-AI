export type ExamColor = 'blue' | 'emerald' | 'teal' | 'amber' | 'rose' | 'cyan';

export type SourceCategory = 'book' | 'slides' | 'handwritten';
export type DifficultyLevel = 'base' | 'intermedio' | 'avanzato';
export type LessonMode = 'mini' | 'full';

export interface CatalogCourse {
  id: string;
  name: string;
  code?: string;
  cfu?: number;
  year?: string;
  semester?: string;
  curricula: string[];
  isCustom?: boolean;
}

export interface StoredDocument {
  id: string;
  examId: string;
  name: string;
  fileType: 'pdf' | 'tex' | 'docx' | 'md' | 'txt' | 'image';
  sourceCategory: SourceCategory;
  sizeBytes: number;
  totalPages: number;
  sections: DocumentSection[];
  skippedPages?: number[];
  blob?: Blob;
  rawText?: string;
  previewDataUrl?: string;
  createdAt: number;
}

export interface Exam {
  id: string;
  name: string;
  code?: string;
  writtenDate: string | null; // YYYY-MM-DD
  oralDate: string | null;    // YYYY-MM-DD
  targetGrade: string;        // '18'..'30', '30L'
  totalPages?: number;
  color: ExamColor;
  createdAt: number;
  cfu?: number;
  curriculum?: string;
  knowledgeLevel?: DifficultyLevel;
  deadlineDays?: number;
}

export interface Concept {
  id: string;
  term: string;
  definition: string;
  formula: string | null;
  hasFormula: boolean;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  concept_id: string;
  difficulty: 'missed' | 'shaky' | 'known' | null;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correct: number; // Indice 0-3
  explanation: string;
}

export interface ClozeItem {
  id: string;
  statement: string;          // Contiene {{blank}}
  answer: string;
  acceptedAnswers: string[];
  hint?: string;
  explanation: string;
  concept_id: string;
}

export interface OralQuestion {
  id: string;
  question: string;
  followUp?: string;
  keyPoints: string[];
  idealAnswer: string;
  concept_id: string;
}

export interface LessonSection {
  heading: string;
  explanation: string;
  intuition: string;
  formula?: string | null;
}

export interface GuidedLesson {
  title: string;
  intro: string;
  estimatedMinutes: number;
  keyConcepts: LessonSection[];
  workedExample: string;
  commonPitfalls: string[];
  examTips: string[];
  generatedAt: number;
}

export interface Material {
  id: string;
  examId: string;
  title: string;
  summary: string;
  concepts: Concept[];
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
  clozeItems?: ClozeItem[];
  oralQuestions?: OralQuestion[];
  oralStates?: Record<string, CardState>;
  guidedLesson?: GuidedLesson;
  sourceText?: string;
  pageRange?: string;
  pageCount?: number;
  completed?: boolean;
  createdAt: number;
  isTruncated?: boolean;
  unitOrder?: number;
  lessonMode?: LessonMode;
  difficultyLevel?: DifficultyLevel;
  alreadyStudied?: boolean;
  documentId?: string;
  documentIds?: string[];
  selectedPages?: number[];
  selectedSectionIds?: string[];
  isPlannedOnly?: boolean;
  errorsCount?: number;
}

export interface CardState {
  card_id: string;
  material_id: string;
  itemType?: 'flashcard' | 'oral';
  difficulty: 'missed' | 'shaky' | 'known' | null;
  nextReview: number; // Timestamp ms
  reviewCount: number;
  intervalDays: number;
  easeFactor?: number;
  repetitions?: number;
  lastQuality?: number;
}

export interface QuizHistory {
  id: string;
  material_id: string;
  score: number;
  totalQuestions?: number;
  date: number;
  weakConcepts: string[];
}

export interface ChatMessage {
  id: string;
  examId: string;
  materialId: string | null;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export interface DocumentSection {
  id: string;
  title: string;
  startPage: number;
  endPage: number;
  charCount?: number;
  excludedByDefault?: boolean;
}

export interface InspectFileResult {
  filename: string;
  fileType: string;
  totalPages: number;
  sections: DocumentSection[];
}

export interface UserStats {
  streak: number;
  lastStudied: string | null; // 'YYYY-MM-DD'
  totalCardsReviewed: number;
  totalQuizzesTaken: number;
  bossSessionsCompleted: number;
  totalOralReviews?: number;
  totalClozeCompleted?: number;
  focusSessionsCompleted?: number;
}
