import { Page } from '@playwright/test';

export const MOCK_INGEST_RESPONSE = {
  title: 'Regressione Lineare e Complessità Asintotica',
  summary:
    'Lo stimatore ai minimi quadrati ordinari è $\\hat{\\beta} = (X^T X)^{-1} X^T y$ con complessità \\(\\mathcal{O}(n \\log n)\\) nelle fasi di ordinamento.',
  concepts: [
    {
      id: 'c_ols',
      term: 'Stimatore OLS',
      definition:
        'Minimizza la somma dei quadrati dei residui $$\\sum_{i=1}^{n} (y_i - \\hat{y}_i)^2$$ garantendo proprietà di non distorsione sotto ipotesi di Gauss-Markov.',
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
      front: 'Qual è la complessità nel caso peggiore dell’algoritmo MergeSort su $n$ elementi?',
      back: 'Sempre $\\mathcal{O}(n \\log n)$ con spazio ausiliario $\\mathcal{O}(n)$.',
      concept_id: 'c_comp',
      difficulty: null,
    },
  ],
  quiz: [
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
        'Derivando rispetto a $\\beta$ la funzione obiettivo $\\|y - X\\beta\\|_2^2$ e ponendo il gradiente a zero si ottiene $(X^T X)\\hat{\\beta} = X^T y$.',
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
      explanation:
        'Dalla linearità della varianza segue $\\operatorname{Var}(\\hat{\\beta}) = \\sigma^2 (X^T X)^{-1}$.',
    },
    {
      id: 'q_3',
      question: 'Quale complessità asintotica caratterizza il Teorema Master per $T(n)=2T(n/2)+n$?',
      options: [
        '$\\Theta(n \\log n)$',
        '$\\Theta(n)$',
        '$\\Theta(n^2)$',
        '$\\Theta(\\log n)$',
      ],
      correct: 0,
      explanation:
        'Poiché $n^{\\log_2 2} = n$, siamo nel Caso 2 del Teorema Master e quindi $T(n) = \\Theta(n \\log n)$.',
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
      explanation:
        'Il rango pieno per colonne di $X$ assicura che $X^T X$ sia definita positiva e quindi invertibile.',
    },
    {
      id: 'q_5',
      question: 'Quale disuguaglianza limita la probabilità sulle code nella legge dei grandi numeri?',
      options: [
        '$P(|X - \\mu| \\ge \\epsilon) \\le \\frac{\\sigma^2}{\\epsilon^2}$',
        '$P(X > 0) = 1$',
        '$E[X^2] < 0$',
        '$h \\le n$',
      ],
      correct: 0,
      explanation:
        'La disuguaglianza di Chebyshev fornisce il limite $\\frac{\\sigma^2}{\\epsilon^2}$ sfruttando media e varianza.',
    },
  ],
  clozeItems: [
    {
      id: 'clz_1',
      statement: 'La formula chiusa dei minimi quadrati ordinari è $\\hat{\\beta} =$ {{blank}}.',
      answer: '$(X^T X)^{-1} X^T y$',
      acceptedAnswers: ['(X^T X)^{-1} X^T y', '\\hat{\\beta} = (X^T X)^{-1} X^T y'],
      hint: 'Usa la matrice trasposta $X^T$ e la sua inversa.',
      explanation:
        'Si ricava risolvendo le equazioni normali $X^T X \\hat{\\beta} = X^T y$ quando $\\det(X^T X) \\neq 0$.',
      concept_id: 'c_ols',
    },
    {
      id: 'clz_2',
      statement: 'La complessità asintotica nel caso medio e peggiore di MergeSort è {{blank}}.',
      answer: '$\\mathcal{O}(n \\log n)$',
      acceptedAnswers: ['O(n log n)', '\\mathcal{O}(n \\log n)', 'n\\log n'],
      hint: 'Altezza albero $\\log_2 n$ per costo lineare $n$ per livello.',
      explanation:
        'Ogni livello dell’albero di ricorsione costa $\\Theta(n)$ e ci sono $\\log_2 n$ livelli.',
      concept_id: 'c_comp',
    },
  ],
  oralQuestions: [
    {
      id: 'oral_1',
      question:
        'Dimostra perché lo stimatore $\\hat{\\beta} = (X^T X)^{-1} X^T y$ è non distorto sotto $E[\\varepsilon \\mid X] = 0$.',
      followUp: 'Cosa accade se le colonne di $X$ sono collineari?',
      keyPoints: [
        'Sostituire $y = X\\beta + \\varepsilon$ nella formula di $\\hat{\\beta}$',
        'Semplificare $(X^T X)^{-1}(X^T X) = I$',
        'Applicare il valore atteso condizionato $E[\\varepsilon \\mid X] = 0$',
      ],
      idealAnswer:
        'Sostituendo $y = X\\beta + \\varepsilon$ otteniamo $$\\hat{\\beta} = \\beta + (X^T X)^{-1} X^T \\varepsilon$$ Prendendo la media condizionata a $X$ e usando $E[\\varepsilon \\mid X] = 0$ segue immediatamente $E[\\hat{\\beta} \\mid X] = \\beta$.',
      concept_id: 'c_ols',
    },
  ],
  sourceText: 'Testo estratto su regressione lineare OLS e complessità algoritmica.',
  isTruncated: false,
};

export const MOCK_LESSON_RESPONSE = {
  title: 'Stimatore OLS e Analisi di Complessità',
  intro:
    'Vediamo passo dopo passo come nasce $\\hat{\\beta} = (X^T X)^{-1} X^T y$ e come valutare il costo $\\mathcal{O}(n \\log n)$.',
  estimatedMinutes: 8,
  keyConcepts: [
    {
      heading: 'Equazioni Normali e Forma Matriciale',
      explanation:
        'Consideriamo la matrice di disegno $X$ e il vettore risposta $y$. La matrice delle prime due osservazioni può scriversi come $$\\begin{pmatrix} 1 & x_1 \\\\ 1 & x_2 \\end{pmatrix}$$ e la somma residua è $$\\sum_{i=1}^n (y_i - \\hat{y}_i)^2$$.',
      intuition:
        'Stai proiettando ortogonalmente il vettore $y$ sul sottospazio generato dalle colonne di $X$.',
      formula: '\\hat{\\beta} = (X^T X)^{-1} X^T y',
    },
    {
      heading: 'Costo Computazionale della Ricorsione',
      explanation:
        'Dividendo un problema di dimensione $n$ in due sottoproblemi di dimensione $n/2$ con fusione lineare si ottiene $T(n) = \\mathcal{O}(n \\log n)$.',
      intuition:
        'Ogni livello dell’albero costa $n$ operazioni totali e la profondità cresce solo come $\\log_2 n$.',
      formula: 'T(n) = 2T(n/2) + \\Theta(n)',
    },
  ],
  workedExample:
    'Calcoliamo $(X^T X)^{-1} X^T y$: prima formiamo $X^T X$, poi verifichiamo $\\det(X^T X) \\neq 0$ e moltiplichiamo per $X^T y$.',
  commonPitfalls: [
    'Dimenticare il termine $(X^T X)^{-1}$ invertendo $X$ direttamente (non quadrata).',
    'Confondere $\\sigma^2$ con la deviazione standard $\\sigma$ nella varianza.',
  ],
  examTips: [
    'All’orale parti sempre scrivendo $y = X\\beta + \\varepsilon$ e dichiarando le ipotesi su $E[\\varepsilon \\mid X]$.',
  ],
  flashcards: [
    {
      id: 'fc_les_1',
      front: 'Qual è l’equazione normale dei minimi quadrati per $\\hat{\\beta}$?',
      back: 'Vale $X^T X \\hat{\\beta} = X^T y$, da cui $\\hat{\\beta} = (X^T X)^{-1} X^T y$.',
      concept_id: 'c_ols',
      difficulty: null,
    },
    {
      id: 'fc_les_2',
      front: 'Perché la matrice di proiezione $H = X(X^T X)^{-1} X^T$ è idempotente?',
      back: 'Perché $H^2 = X(X^T X)^{-1}(X^T X)(X^T X)^{-1} X^T = H$.',
      concept_id: 'c_ols',
      difficulty: null,
    },
    {
      id: 'fc_les_3',
      front: 'Qual è la complessità asintotica di MergeSort per il Teorema Master?',
      back: 'Con $T(n) = 2T(n/2) + \\Theta(n)$ si ricava $\\mathcal{O}(n \\log n)$.',
      concept_id: 'c_comp',
      difficulty: null,
    },
  ],
};

export async function setupMockApi(page: Page) {
  const syncStore = new Map<string, { updatedAt: number; state: unknown }>();
  syncStore.set('UNI-REMOTE-77', {
    updatedAt: Date.now() - 5000,
    state: {
      version: 2,
      studentName: 'Marco',
      activeExamId: null,
      exams: [],
      materials: [],
      cardStates: [],
      quizHistory: [],
      chatMessages: [],
      stats: { streak: 2, lastStudied: null, totalCardsReviewed: 5, totalQuizzesTaken: 1, bossSessionsCompleted: 0 },
    },
  });

  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/api/ingest')) {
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
        body: JSON.stringify(MOCK_LESSON_RESPONSE),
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
            {
              id: 'fc_extra_2',
              front: 'Qual è l’altezza massima di un albero Red-Black con $n$ nodi?',
              back: 'Vale $h \\le 2 \\log_2(n + 1)$, quindi $\\mathcal{O}(\\log n)$.',
              concept_id: 'c_comp',
            },
          ],
        }),
      });
    }
    if (url.includes('/api/infer-topic-title')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          titles: [{ id: 'hw_1', title: 'Stimatore OLS e Proiezione Ortogonale' }],
        }),
      });
    }
    if (url.includes('/api/generate-practice')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          clozeItems: MOCK_INGEST_RESPONSE.clozeItems,
          oralQuestions: MOCK_INGEST_RESPONSE.oralQuestions,
        }),
      });
    }
    if (url.includes('/api/tutor')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          reply:
            'Ciao Marco! Ecco il passaggio chiave: $\\hat{\\beta} = (X^T X)^{-1} X^T y$ minimizza $\\|y - X\\beta\\|_2^2$.',
        }),
      });
    }
    if (url.includes('/api/ocr-pages')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          text: 'Appunti manoscritti: $\\hat{\\beta} = (X^T X)^{-1} X^T y$ e $\\mathcal{O}(n \\log n)$.',
        }),
      });
    }
    if (url.includes('/api/sync/push')) {
      const payload = route.request().postDataJSON() as {
        pin: string;
        updatedAt: number;
        state: unknown;
      };
      syncStore.set(payload.pin.toUpperCase(), {
        updatedAt: payload.updatedAt,
        state: payload.state,
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, pin: payload.pin.toUpperCase(), updatedAt: payload.updatedAt }),
      });
    }
    if (url.includes('/api/sync/pull/')) {
      const pin = decodeURIComponent(url.split('/api/sync/pull/')[1] || '').toUpperCase();
      const entry = syncStore.get(pin);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          entry
            ? { found: true, pin, updatedAt: entry.updatedAt, state: entry.state }
            : { found: false, pin, updatedAt: 0, state: null }
        ),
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
}
