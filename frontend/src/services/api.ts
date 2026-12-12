import {
  DifficultyLevel,
  Flashcard,
  GuidedLesson,
  InspectFileResult,
  LessonMode,
  Material,
  OralQuestion,
  QuizQuestion,
} from '../types';

export const API_BASE: string =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? 'http://localhost:8000/api' : '/api');

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  if (response.status === 413) {
    return 'Il contenuto selezionato è troppo esteso per essere elaborato in una sola volta. Seleziona meno pagine o un capitolo più breve.';
  }
  try {
    const data = await response.json();
    if (data && typeof data.detail === 'string' && data.detail.trim()) {
      return data.detail;
    }
  } catch {
    // ignore json parse failure
  }
  return fallback;
}

export async function checkServerHealth(): Promise<{
  ok: boolean;
  geminiConfigured?: boolean;
  pushConfigured?: boolean;
}> {
  try {
    const response = await fetch(`${API_BASE}/health`, { method: 'GET' });
    if (!response.ok) return { ok: false };
    const data = await response.json();
    return {
      ok: data.status === 'ok',
      geminiConfigured: Boolean(data.geminiConfigured),
      pushConfigured: Boolean(data.pushConfigured),
    };
  } catch {
    return { ok: false };
  }
}

export async function scrapeUrlText(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/scrape`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  } catch {
    throw new Error('Impossibile contattare il servizio. Controlla la connessione Internet e riprova.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(response, 'Impossibile estrarre il contenuto dalla pagina web.')
    );
  }

  const data = await response.json();
  return data.text;
}

export async function inspectDocumentFile(
  file: File,
  onProgress?: (pct: number) => void
): Promise<InspectFileResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 70));
      }
    };

    xhr.onload = () => {
      if (onProgress) onProgress(100);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as InspectFileResult);
        } catch {
          reject(new Error('Risposta non valida durante l’analisi del documento.'));
        }
      } else if (xhr.status === 413) {
        reject(
          new Error(
            'Il file è troppo grande per essere analizzato in una sola volta. Prova a dividerlo in parti più piccole.'
          )
        );
      } else {
        try {
          const err = JSON.parse(xhr.responseText);
          reject(new Error(err.detail || 'Impossibile analizzare la struttura del file.'));
        } catch {
          reject(new Error('Impossibile analizzare la struttura del file.'));
        }
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'Connessione non riuscita durante la lettura del file. Controlla la rete e riprova.'
        )
      );
    };

    xhr.open('POST', `${API_BASE}/inspect-file`);
    xhr.send(formData);
  });
}

export async function ocrHandwrittenPages(images: string[], examName: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/ocr-pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ images, examName }),
    });
  } catch {
    throw new Error('Impossibile leggere gli appunti in questo momento. Controlla la connessione e riprova.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(
        response,
        'Non è stato possibile trascrivere le pagine selezionate. Riprova con immagini più nitide.'
      )
    );
  }

  const data = await response.json();
  const extracted = (data.text ?? data.extractedText ?? '') as string;
  if (!extracted.trim()) {
    throw new Error('Nessun testo leggibile riconosciuto nelle pagine selezionate.');
  }
  return extracted.trim();
}

export async function inferHandwrittenTopicTitles(
  samples: { id: string; image: string }[],
  examName = 'Esame Universitario'
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!samples || samples.length === 0) return result;

  for (let i = 0; i < samples.length; i += 8) {
    const batch = samples.slice(i, i + 8);
    try {
      const response = await fetch(`${API_BASE}/infer-topic-title`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ samples: batch, examName }),
      });
      if (!response.ok) continue;
      const data = (await response.json()) as {
        titles?: { id: string; title: string }[];
      };
      for (const item of data.titles || []) {
        if (item.id && item.title) {
          result[item.id] = item.title.trim();
        }
      }
    } catch {
      // Fallback silenzioso ai titoli locali se offline
    }
  }
  return result;
}

export interface IngestParams {
  title: string;
  examId: string;
  examName: string;
  rawContent: string;
  sourceType: 'file' | 'text' | 'url';
  file?: File;
  startPage?: number;
  endPage?: number;
  sectionId?: string;
  pageCount?: number;
  pageRange?: string;
  difficultyLevel?: DifficultyLevel;
  lessonMode?: LessonMode;
  studentName?: string;
  targetGrade?: string;
}

export async function ingestMaterial(params: IngestParams): Promise<Material> {
  const formData = new FormData();
  formData.append('title', params.title);
  formData.append('examName', params.examName);

  if (params.sourceType === 'file' && params.file) {
    formData.append('file', params.file);
    if (params.startPage !== undefined) formData.append('startPage', String(params.startPage));
    if (params.endPage !== undefined) formData.append('endPage', String(params.endPage));
    if (params.sectionId) formData.append('sectionId', params.sectionId);
  } else {
    formData.append('text', params.rawContent);
    if (params.pageCount !== undefined) formData.append('pageCount', String(params.pageCount));
    if (params.pageRange) formData.append('pageRange', params.pageRange);
  }

  if (params.difficultyLevel) formData.append('difficultyLevel', params.difficultyLevel);
  if (params.lessonMode) formData.append('lessonMode', params.lessonMode);
  if (params.studentName) formData.append('studentName', params.studentName);
  if (params.targetGrade) formData.append('targetGrade', params.targetGrade);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/ingest`, {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error('Servizio momentaneamente non raggiungibile. Controlla la connessione e riprova.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(
        response,
        'Errore durante la preparazione del pacchetto di studio.'
      )
    );
  }

  const data = await response.json();
  const rawLesson = data.guidedLesson;
  const guidedLesson: GuidedLesson | undefined =
    rawLesson && typeof rawLesson === 'object' && rawLesson.title
      ? {
          title: rawLesson.title,
          intro: rawLesson.intro || '',
          estimatedMinutes: rawLesson.estimatedMinutes ?? 8,
          keyConcepts: rawLesson.keyConcepts || [],
          workedExample: rawLesson.workedExample || '',
          commonPitfalls: rawLesson.commonPitfalls || [],
          examTips: rawLesson.examTips || [],
          generatedAt: Date.now(),
        }
      : undefined;

  return {
    ...data,
    id: data.id || `mat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    examId: params.examId,
    guidedLesson,
    lessonMode: params.lessonMode ?? data.lessonMode,
    difficultyLevel: params.difficultyLevel ?? data.difficultyLevel,
    createdAt: Date.now(),
    completed: false,
  } as Material;
}

export async function generateGuidedLesson(params: {
  examName: string;
  chapterTitle: string;
  content: string;
  targetGrade: string;
  difficultyLevel?: DifficultyLevel;
  lessonMode?: LessonMode;
  studentName?: string;
}): Promise<{ lesson: GuidedLesson; flashcards: Flashcard[] }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/lesson`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile contattare il servizio per generare la lezione guidata.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(response, 'Generazione della Lezione Guidata non riuscita.')
    );
  }

  const data = await response.json();
  const rawCards = Array.isArray(data.flashcards) ? (data.flashcards as Flashcard[]) : [];
  const lessonPayload: GuidedLesson = {
    title: data.title,
    intro: data.intro,
    estimatedMinutes: data.estimatedMinutes ?? 8,
    keyConcepts: data.keyConcepts || [],
    workedExample: data.workedExample || '',
    commonPitfalls: data.commonPitfalls || [],
    examTips: data.examTips || [],
    generatedAt: Date.now(),
  };

  const normalizedCards: Flashcard[] = rawCards
    .filter((c) => c && c.front && c.back)
    .map((c, idx) => ({
      id: c.id || `fc_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      front: c.front,
      back: c.back,
      concept_id: c.concept_id || 'c_lesson',
      difficulty: null,
    }));

  return {
    lesson: lessonPayload,
    flashcards: normalizedCards,
  };
}

export async function generateExtraFlashcards(params: {
  title: string;
  content: string;
  examName?: string;
  difficultyLevel?: DifficultyLevel;
  existingFronts?: string[];
  count?: number;
}): Promise<Flashcard[]> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/generate-flashcards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile contattare il servizio per generare nuove flashcard.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(response, 'Generazione di nuove flashcard non riuscita.')
    );
  }

  const data = (await response.json()) as { flashcards?: Flashcard[] };
  return (data.flashcards || [])
    .filter((c) => c && c.front && c.back)
    .map((c, idx) => ({
      id: `fc_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      front: c.front,
      back: c.back,
      concept_id: c.concept_id || 'c_extra',
      difficulty: null,
    }));
}

export async function sendTutorMessage(params: {
  examName: string;
  chapterTitle: string | null;
  contextText: string;
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  targetGrade: string;
  difficultyLevel?: DifficultyLevel;
  lessonMode?: LessonMode;
  studentName?: string;
}): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tutor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile raggiungere il Tutor AI. Verifica la connessione e riprova.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(response, 'Il Tutor AI non ha potuto rispondere in questo momento.')
    );
  }

  const data = await response.json();
  return data.reply as string;
}

export async function generatePracticeExtras(params: {
  title: string;
  content: string;
  examName?: string;
  difficultyLevel?: DifficultyLevel;
  lessonMode?: LessonMode;
  studentName?: string;
}): Promise<{ oralQuestions: OralQuestion[] }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/generate-practice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile contattare il servizio per generare le domande.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(
        response,
        'Impossibile generare le domande orali.'
      )
    );
  }

  return (await response.json()) as {
    oralQuestions: OralQuestion[];
  };
}

export async function generateExtraQuiz(params: {
  title: string;
  content: string;
  examName?: string;
  difficultyLevel?: DifficultyLevel;
  existingQuestions?: string[];
  count?: number;
}): Promise<QuizQuestion[]> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/generate-quiz`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile contattare il servizio per generare nuove domande quiz.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(response, 'Generazione di nuove domande quiz non riuscita.')
    );
  }

  const data = (await response.json()) as { quiz?: QuizQuestion[] };
  return (data.quiz || [])
    .filter((q) => q && q.question && Array.isArray(q.options) && q.options.length >= 2)
    .map((q, idx) => ({
      ...q,
      id: `q_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
    }));
}
