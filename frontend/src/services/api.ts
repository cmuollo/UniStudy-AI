import {
  ClozeItem,
  GuidedLesson,
  InspectFileResult,
  Material,
  OralQuestion,
} from '../types';

export const API_BASE: string =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? 'http://localhost:8000/api' : '/api');

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  if (response.status === 413) {
    return 'Il file supera il limite di dimensione della richiesta serverless (circa 4,5 MB su Vercel). Per PDF molto pesanti, dividi o comprimi il file oppure incolla il testo del singolo capitolo.';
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
    throw new Error('Impossibile contattare il server backend. Verifica che il servizio API sia attivo.');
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
          reject(new Error('Risposta non valida dal parser del file.'));
        }
      } else if (xhr.status === 413) {
        reject(
          new Error(
            'Il file supera il limite di upload serverless (~4,5 MB su Vercel). Comprimi il PDF o estrai il singolo capitolo.'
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
          'Connessione al server non riuscita durante la lettura del file. Avvia il backend FastAPI o controlla la rete.'
        )
      );
    };

    xhr.open('POST', `${API_BASE}/inspect-file`);
    xhr.send(formData);
  });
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

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/ingest`, {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      'Backend non raggiungibile. Verifica che il server API sia avviato e riprova.'
    );
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(
        response,
        'Errore durante l’elaborazione AI del materiale di studio.'
      )
    );
  }

  const data = await response.json();
  return {
    ...data,
    id: data.id || `mat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    examId: params.examId,
    createdAt: Date.now(),
    completed: false,
  } as Material;
}

export async function generateGuidedLesson(params: {
  examName: string;
  chapterTitle: string;
  content: string;
  targetGrade: string;
}): Promise<GuidedLesson> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/lesson`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile contattare il server per generare la lezione guidata.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(response, 'Generazione della Lezione Guidata non riuscita.')
    );
  }

  const data = await response.json();
  return {
    ...data,
    generatedAt: Date.now(),
  } as GuidedLesson;
}

export async function sendTutorMessage(params: {
  examName: string;
  chapterTitle: string | null;
  contextText: string;
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  targetGrade: string;
}): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tutor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile raggiungere il Tutor AI. Verifica la connessione al server.');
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
}): Promise<{ clozeItems: ClozeItem[]; oralQuestions: OralQuestion[] }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/generate-practice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Impossibile contattare il server per generare gli esercizi.');
  }

  if (!response.ok) {
    throw new Error(
      await parseErrorMessage(
        response,
        'Impossibile generare esercizi di completamento e domande orali.'
      )
    );
  }

  return (await response.json()) as {
    clozeItems: ClozeItem[];
    oralQuestions: OralQuestion[];
  };
}
