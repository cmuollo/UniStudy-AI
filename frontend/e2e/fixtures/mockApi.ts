import { Page } from '@playwright/test';

const BASE_QUIZ_QUESTIONS = [
  {
    id: 'q_1',
    question: 'Sotto le ipotesi standard OLS, quale espressione fornisce lo stimatore $\\hat{\\beta}$?',
    options: [
      '$\\hat{\\beta} = (X^T X)^{-1} X^T y$',
      '$\\hat{\\beta} = X^T X y$',
      '$\\hat{\\beta} = \\frac{1}{n}\\sum_{i=1}^n x_i$',
      '$\\hat{\\beta} = \\mathcal{O}(n^2)$',
    ],
    correct: 0,
    explanation:
      'Derivando rispetto a $\\beta$ la funzione obiettivo $\\|y - X\\beta\\|_2^2$ si ottiene $(X^T X)\\hat{\\beta} = X^T y$.',
  },
  {
    id: 'q_2',
    question: 'La varianza degli stimatori OLS sotto omoschedasticità $\\operatorname{Var}(\\varepsilon) = \\sigma^2 I$ vale:',
    options: [
      '$\\sigma^2 (X^T X)^{-1}$',
      '$\\sigma^2 X^T X$',
      '$\\frac{\\sigma}{n}$',
      '$\\mathcal{O}(\\log n)$',
    ],
    correct: 0,
    explanation: 'Dalla linearità della varianza segue $\\operatorname{Var}(\\hat{\\beta}) = \\sigma^2 (X^T X)^{-1}$.',
  },
  {
    id: 'q_3',
    question: 'Quale complessità asintotica caratterizza il Teorema Master per $T(n)=2T(n/2)+n$?',
    options: ['$\\Theta(n \\log n)$', '$\\Theta(n)$', '$\\Theta(n^2)$', '$\\Theta(\\log n)$'],
    correct: 0,
    explanation: 'Poiché $n^{\\log_2 2} = n$, siamo nel Caso 2 del Teorema Master e quindi $T(n) = \\Theta(n \\log n)$.',
  },
  {
    id: 'q_4',
    question: 'Quando la matrice $X^T X$ è invertibile?',
    options: [
      'Quando le colonne di $X$ sono linearmente indipendenti',
      'Solo se $n = p$',
      'Quando $\\sigma^2 = 0$',
      'Mai in regressione multipla',
    ],
    correct: 0,
    explanation: 'Il rango pieno per colonne di $X$ assicura che $X^T X$ sia definita positiva e quindi invertibile.',
  },
  {
    id: 'q_5',
    question: 'Quale disuguaglianza limita la probabilità sulle code nella legge dei grandi numeri?',
    options: [
      '$P(|X - \\mu| \\ge \\epsilon) \\le \\frac{\\sigma^2}{\\epsilon^2}$',
      '$P(X > 0) = 1$',
      '$E[X^2] < 0$',
      '$\\operatorname{Var}(X) = -1$',
    ],
    correct: 0,
    explanation: 'È la disuguaglianza di Chebyshev usata per dimostrare la legge debole dei grandi numeri.',
  },
  {
    id: 'q_6',
    question: 'Quale matrice proietta ortogonalmente $y$ sullo spazio delle colonne di $X$?',
    options: [
      '$H = X(X^T X)^{-1}X^T$',
      '$H = X^T X$',
      '$H = (X^T X)^{-1}$',
      '$H = y y^T$',
    ],
    correct: 0,
    explanation: 'La matrice cappello $H = X(X^T X)^{-1}X^T$ è simmetrica e idempotente ($H^2 = H$).',
  },
  {
    id: 'q_7',
    question: 'L’altezza massima di un albero Red-Black con $n$ nodi soddisfa:',
    options: ['$h \\le 2 \\log_2(n+1)$', '$h = n$', '$h \\ge \\sqrt{n}$', '$h = \\Theta(n^2)$'],
    correct: 0,
    explanation: 'La proprietà dei cammini neri garantisce altezza logaritmica $\\mathcal{O}(\\log n)$.',
  },
  {
    id: 'q_8',
    question: 'La complessità di Bellman-Ford su un grafo con $|V|$ vertici e $|E|$ archi è:',
    options: [
      '$\\mathcal{O}(|V| \\cdot |E|)$',
      '$\\mathcal{O}(|V| + |E|)$',
      '$\\mathcal{O}(\\log |V|)$',
      '$\\mathcal{O}(|V|^3 \\log |V|)$',
    ],
    correct: 0,
    explanation: 'L’algoritmo rilassa tutti gli $|E|$ archi per $|V|-1$ iterazioni consecutive.',
  },
];

function buildExtraQuizQuestions(difficulty: string) {
  const tag = difficulty === 'avanzato' ? 'Avanzato' : difficulty === 'base' ? 'Base' : 'Intermedio';
  return Array.from({ length: 8 }, (_, idx) => ({
    id: `q_extra_${difficulty}_${idx + 1}`,
    question: `[${tag} #${idx + 1}] Verifica su proiezione ortogonale e ricorrenza $\\mathcal{O}(n \\log n)$ (variante ${idx + 1}):`,
    options: [
      `$X^T(y - X\\hat{\\beta}) = 0$ (condizione ${idx + 1})`,
      '$X^T y = 0$',
      '$\\hat{\\beta} = 0$',
      '$\\operatorname{rank}(X) = 0$',
    ],
    correct: 0,
    explanation: `Nel livello ${tag}, il vettore dei residui $e = y - \\hat{y}$ è ortogonale allo spazio generato dalle colonne di $X$.`,
  }));
}

export const MOCK_INGEST_RESPONSE = {
  title: 'Regressione Lineare e Complessità Asintotica',
  summary:
    'Lo stimatore ai minimi quadrati ordinari è $\\hat{\\beta} = (X^T X)^{-1} X^T y$ con complessità $\\mathcal{O}(n \\log n)$ nelle fasi di ordinamento.',
  concepts: [
    {
      id: 'c_ols',
      term: 'Stimatore OLS',
      definition:
        'Minimizza la somma dei quadrati dei residui $$\\sum_{i=1}^{n} (y_i - \\hat{y}_i)^2$$ garantendo proprietà di non distorsione sotto Gauss-Markov.',
      formula: '\\hat{\\beta} = (X^T X)^{-1} X^T y',
      hasFormula: true,
    },
    {
      id: 'c_comp',
      term: 'Complessità MergeSort',
      definition:
        'La ricorrenza $T(n) = 2T(n/2) + \\Theta(n)$ si risolve in $\\mathcal{O}(n \\log n)$ per il Teorema Master.',
      formula: 'T(n) = 2T(n/2) + \\Theta(n) \\implies \\Theta(n \\log n)',
      hasFormula: true,
    },
  ],
  guidedLesson: {
    title: 'Stimatore OLS e Analisi Asintotica',
    intro:
      'Vediamo passo dopo passo perché $\\hat{\\beta} = (X^T X)^{-1} X^T y$ minimizza i residui e come stimare le ricorrenze in $\\mathcal{O}(n \\log n)$.',
    estimatedMinutes: 10,
    keyConcepts: [
      {
        heading: 'Equazioni Normali e Proiezione Ortogonale',
        explanation:
          'Ponendo a zero il gradiente di $S(\\beta) = \\|y - X\\beta\\|_2^2$ otteniamo $X^T(y - X\\hat{\\beta}) = 0$.',
        intuition:
          'Il vettore errore è perpendicolare al sottospazio delle colonne di $X$, esattamente come l’ombra più corta su un piano.',
        formula: '\\hat{\\beta} = (X^T X)^{-1} X^T y',
      },
      {
        heading: 'Teorema Master sul Divide-et-Impera',
        explanation:
          'Con $a=2$ sottoproblemi di dimensione $n/2$ e fusione lineare $\\Theta(n)$ il costo totale vale $\\Theta(n \\log n)$.',
        intuition: 'Ogni livello dell’albero di ricorsione costa $\\Theta(n)$ e ci sono $\\log_2 n$ livelli.',
        formula: 'T(n) = 2T(n/2) + \\Theta(n) = \\Theta(n \\log n)',
      },
    ],
    workedExample:
      'Data $X$ a rango pieno, $$\\operatorname{Var}(\\hat{\\beta}) = \\sigma^2 (X^T X)^{-1}$$ e per $T(n)=2T(n/2)+n$ segue subito $\\mathcal{O}(n \\log n)$.',
    commonPitfalls: [
      'Invertire $X^T X$ senza verificare che $\\operatorname{rank}(X) = p$.',
      'Confondere $\\mathcal{O}(n \\log n)$ con $\\mathcal{O}(n^2)$ nei cicli annidati indipendenti.',
    ],
    examTips: [
      'Scrivi sempre esplicitamente le ipotesi di Gauss-Markov prima di citare che OLS è BLUE.',
    ],
  },
  flashcards: [
    {
      id: 'fc_1',
      front: 'Qual è la forma chiusa dello stimatore $\\hat{\\beta}$ nei minimi quadrati?',
      back: 'Vale $\\hat{\\beta} = (X^T X)^{-1} X^T y$ quando $\\operatorname{rank}(X) = p$.',
      concept_id: 'c_ols',
      difficulty: null,
    },
    {
      id: 'fc_2',
      front: 'Qual è la complessità nel caso peggiore di MergeSort su $n$ elementi?',
      back: 'Sempre $\\mathcal{O}(n \\log n)$ con spazio ausiliario $\\mathcal{O}(n)$.',
      concept_id: 'c_comp',
      difficulty: null,
    },
  ],
  quiz: BASE_QUIZ_QUESTIONS,
  oralQuestions: [
    {
      id: 'or_1',
      question:
        'Dimostra le equazioni normali partendo da $S(\\beta) = (y - X\\beta)^T (y - X\\beta)$.',
      followUp: 'Che succede se le colonne di $X$ sono collineari?',
      keyPoints: [
        'Sviluppa il prodotto quadratico e applica $\\nabla_\\beta S(\\beta) = 0$',
        'Raccogli $(X^T X)\\hat{\\beta} = X^T y$',
      ],
      idealAnswer:
        'Sviluppando $S(\\beta)$ e ponendo il gradiente nullo si trova $-2X^T y + 2X^T X\\hat{\\beta} = 0$, quindi $\\hat{\\beta} = (X^T X)^{-1}X^T y$.',
      concept_id: 'c_ols',
    },
    {
      id: 'or_2',
      question: 'Enuncia i tre casi del Teorema Master e discuti $T(n) = 2T(n/2) + n$.',
      followUp: 'Perché il costo resta $\\Theta(n \\log n)$ anche nel caso peggiore di MergeSort?',
      keyPoints: ['Confronto tra $f(n)$ e $n^{\\log_b a}$', 'Fattore logaritmico al caso 2'],
      idealAnswer:
        'Qui $n^{\\log_2 2} = n$ ed $f(n) = \\Theta(n)$, quindi ricadiamo nel secondo caso con $T(n) = \\Theta(n \\log n)$.',
      concept_id: 'c_comp',
    },
  ],
};

type Row = Record<string, unknown>;

export interface MockTracker {
  batchUnitInserts: number;
  ingestCalls: number;
  quizRegenCalls: number;
}

export async function setupMockApi(page: Page): Promise<MockTracker> {
  const tracker: MockTracker = {
    batchUnitInserts: 0,
    ingestCalls: 0,
    quizRegenCalls: 0,
  };

  let signedInUser: {
    id: string;
    email: string;
    aud: string;
    role: string;
    user_metadata: Record<string, unknown>;
  } | null = null;
  const usersByEmail = new Map<
    string,
    {
      id: string;
      email: string;
      password: string;
      user_metadata: Record<string, unknown>;
    }
  >();

  const tables: Record<string, Row[]> = {
    exams: [],
    units: [],
    flashcards: [],
    user_stats: [],
    quiz_history: [],
  };

  const conflictKeyFor = (table: string, explicit?: string | null) =>
    explicit || (table === 'user_stats' ? 'user_id' : 'id');

  const matchFilters = (row: Row, params: URLSearchParams): boolean => {
    for (const [key, value] of params.entries()) {
      if (['select', 'order', 'on_conflict', 'limit', 'offset'].includes(key)) continue;
      if (value.startsWith('eq.')) {
        if (String(row[key] ?? '') !== value.slice(3)) return false;
      } else if (value.startsWith('in.(') && value.endsWith(')')) {
        const items = value
          .slice(4, -1)
          .split(',')
          .map((s) => s.trim().replace(/^"|"$/g, ''));
        if (!items.includes(String(row[key] ?? ''))) return false;
      }
    }
    return true;
  };

  const applyOrder = (rows: Row[], params: URLSearchParams): Row[] => {
    const orderParams = params.getAll('order');
    if (orderParams.length === 0) return rows;
    const specs = orderParams.flatMap((o) =>
      o.split(',').map((part) => {
        const [col, dir] = part.trim().split('.');
        return { col, asc: dir !== 'desc' };
      })
    );
    return [...rows].sort((a, b) => {
      for (const { col, asc } of specs) {
        const av = a[col];
        const bv = b[col];
        if (av === bv) continue;
        if (av === undefined || av === null) return asc ? 1 : -1;
        if (bv === undefined || bv === null) return asc ? -1 : 1;
        if (typeof av === 'number' && typeof bv === 'number') {
          return asc ? av - bv : bv - av;
        }
        return asc
          ? String(av).localeCompare(String(bv))
          : String(bv).localeCompare(String(av));
      }
      return 0;
    });
  };

  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request();
    const urlObj = new URL(req.url());
    const pathname = urlObj.pathname;
    const method = req.method();
    const headers = req.headers();
    const accept = headers['accept'] || '';
    const prefer = headers['prefer'] || '';

    // GoTrue Auth endpoints
    if (pathname === '/auth/v1/signup' && method === 'POST') {
      const body = (req.postDataJSON() || {}) as {
        email?: string;
        password?: string;
        data?: Record<string, unknown>;
      };
      const email = (body.email || '').trim().toLowerCase();
      const userObj = {
        id: '00000000-0000-4000-8000-000000000001',
        aud: 'authenticated',
        role: 'authenticated',
        email,
        user_metadata: body.data || {},
      };
      usersByEmail.set(email, {
        id: userObj.id,
        email,
        password: body.password || '',
        user_metadata: userObj.user_metadata,
      });
      signedInUser = userObj;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock-jwt-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: 'mock-refresh-token',
          user: userObj,
        }),
      });
    }

    if (pathname === '/auth/v1/token' && method === 'POST') {
      const grantType = urlObj.searchParams.get('grant_type');
      const body = (req.postDataJSON() || {}) as {
        email?: string;
        password?: string;
      };
      if (grantType === 'refresh_token' && signedInUser) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            access_token: 'mock-jwt-access-token',
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            refresh_token: 'mock-refresh-token',
            user: signedInUser,
          }),
        });
      }
      const email = (body.email || '').trim().toLowerCase();
      const registered = usersByEmail.get(email);
      if (registered && registered.password !== (body.password || '')) {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }),
        });
      }
      const userObj = registered
        ? {
            id: registered.id,
            aud: 'authenticated',
            role: 'authenticated',
            email: registered.email,
            user_metadata: registered.user_metadata,
          }
        : {
            id: '00000000-0000-4000-8000-000000000001',
            aud: 'authenticated',
            role: 'authenticated',
            email,
            user_metadata: { student_name: 'Marco' },
          };
      signedInUser = userObj;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock-jwt-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: 'mock-refresh-token',
          user: userObj,
        }),
      });
    }

    if (pathname === '/auth/v1/user' && method === 'GET') {
      if (!signedInUser) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Invalid JWT' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(signedInUser),
      });
    }

    if (pathname === '/auth/v1/recover' && method === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    }

    if (pathname === '/auth/v1/logout' && method === 'POST') {
      signedInUser = null;
      return route.fulfill({ status: 204, body: '' });
    }

    // PostgREST /rest/v1/<table>
    if (pathname.startsWith('/rest/v1/')) {
      const tableName = pathname.replace('/rest/v1/', '').split('/')[0];
      if (!tables[tableName]) tables[tableName] = [];
      const table = tables[tableName];
      const wantsSingle = accept.includes('application/vnd.pgrst.object+json');

      if (method === 'GET') {
        const filtered = applyOrder(
          table.filter((r) => matchFilters(r, urlObj.searchParams)),
          urlObj.searchParams
        );
        if (wantsSingle) {
          if (filtered.length === 0) {
            return route.fulfill({
              status: 406,
              contentType: 'application/json',
              body: JSON.stringify({
                code: 'PGRST116',
                details: 'The result contains 0 rows',
                hint: null,
                message: 'JSON object requested, multiple (or no) rows returned',
              }),
            });
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(filtered[0]),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(filtered),
        });
      }

      if (method === 'POST') {
        const rawBody = req.postDataJSON();
        const isBatch = Array.isArray(rawBody);
        const rowsToWrite = (isBatch ? rawBody : [rawBody]) as Row[];
        if (tableName === 'units' && isBatch && rowsToWrite.length >= 2) {
          tracker.batchUnitInserts += 1;
        }
        const merge = prefer.includes('resolution=merge-duplicates');
        const cKey = conflictKeyFor(tableName, urlObj.searchParams.get('on_conflict'));
        const written: Row[] = [];

        for (const incoming of rowsToWrite) {
          const row = {
            user_id: signedInUser?.id || '00000000-0000-4000-8000-000000000001',
            ...incoming,
          };
          const keyVal = row[cKey];
          const existingIdx = table.findIndex((r) => String(r[cKey] ?? '') === String(keyVal ?? ''));
          if (existingIdx >= 0 && merge) {
            table[existingIdx] = { ...table[existingIdx], ...row };
            written.push(table[existingIdx]);
          } else {
            table.push(row);
            written.push(row);
          }
        }

        if (prefer.includes('return=representation')) {
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? written[0] : written),
          });
        }
        return route.fulfill({ status: 201, body: '' });
      }

      if (method === 'PATCH') {
        const patchBody = (req.postDataJSON() || {}) as Row;
        const updated: Row[] = [];
        for (let i = 0; i < table.length; i++) {
          if (matchFilters(table[i], urlObj.searchParams)) {
            table[i] = { ...table[i], ...patchBody };
            updated.push(table[i]);
          }
        }
        if (prefer.includes('return=representation')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(wantsSingle ? updated[0] : updated),
          });
        }
        return route.fulfill({ status: 204, body: '' });
      }

      if (method === 'DELETE') {
        const deletedIds = new Set<string>();
        const remaining = table.filter((r) => {
          const matched = matchFilters(r, urlObj.searchParams);
          if (matched && r.id) deletedIds.add(String(r.id));
          return !matched;
        });
        tables[tableName] = remaining;

        // Emula ON DELETE CASCADE per test E2E
        if (tableName === 'exams' && deletedIds.size > 0) {
          const removedUnits = new Set<string>();
          tables.units = tables.units.filter((u) => {
            const drop = deletedIds.has(String(u.exam_id));
            if (drop && u.id) removedUnits.add(String(u.id));
            return !drop;
          });
          tables.flashcards = tables.flashcards.filter(
            (f) => !removedUnits.has(String(f.unit_id))
          );
          tables.quiz_history = tables.quiz_history.filter(
            (q) => !removedUnits.has(String(q.unit_id))
          );
        } else if (tableName === 'units' && deletedIds.size > 0) {
          tables.flashcards = tables.flashcards.filter(
            (f) => !deletedIds.has(String(f.unit_id))
          );
          tables.quiz_history = tables.quiz_history.filter(
            (q) => !deletedIds.has(String(q.unit_id))
          );
        }

        return route.fulfill({ status: 204, body: '' });
      }
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();

    if (url.includes('/api/ingest')) {
      tracker.ingestCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_INGEST_RESPONSE),
      });
    }

    if (url.includes('/api/lesson')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...MOCK_INGEST_RESPONSE.guidedLesson,
          flashcards: MOCK_INGEST_RESPONSE.flashcards,
        }),
      });
    }

    if (url.includes('/api/generate-quiz')) {
      tracker.quizRegenCalls += 1;
      const body = (req.postDataJSON() || {}) as { difficultyLevel?: string };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          quiz: buildExtraQuizQuestions(body.difficultyLevel || 'intermedio'),
        }),
      });
    }

    if (url.includes('/api/generate-flashcards')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          flashcards: [
            {
              id: 'fc_extra_1',
              front: 'Quando lo stimatore OLS è BLUE secondo Gauss-Markov?',
              back: 'Quando $E[\\varepsilon \\mid X] = 0$ e $\\operatorname{Var}(\\varepsilon \\mid X) = \\sigma^2 I$.',
              concept_id: 'c_ols',
            },
          ],
        }),
      });
    }

    if (url.includes('/api/generate-practice')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ oralQuestions: MOCK_INGEST_RESPONSE.oralQuestions }),
      });
    }

    if (url.includes('/api/tutor')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          reply:
            'Ciao Marco! Ecco il passaggio chiave: $\\hat{\\beta} = (X^T X)^{-1} X^T y$.',
        }),
      });
    }

    if (url.includes('/api/push/vapid-public-key')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ configured: false, publicKey: null }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'ok' }),
    });
  });

  return tracker;
}
