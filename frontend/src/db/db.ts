import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  CardState,
  ChatMessage,
  Exam,
  Flashcard,
  Material,
  QuizHistory,
  UserStats,
} from '../types';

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
}

const DB_NAME = 'bilim_db';
const DB_VERSION = 2;

function futureDateISO(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return d.toISOString().split('T')[0];
}

const MOCK_EXAMS: Exam[] = [
  {
    id: 'exam_ds',
    name: 'Data Science',
    code: 'INF/01 · Statistica & ML',
    writtenDate: futureDateISO(21),
    oralDate: futureDateISO(28),
    targetGrade: '30L',
    totalPages: 180,
    color: 'emerald',
    createdAt: Date.now() - 5 * 24 * 60 * 60 * 1000,
  },
  {
    id: 'exam_daa',
    name: 'Design & Analysis of Algorithms',
    code: 'INF/01 · Algoritmi Avanzati',
    writtenDate: futureDateISO(14),
    oralDate: futureDateISO(20),
    targetGrade: '28',
    totalPages: 240,
    color: 'indigo',
    createdAt: Date.now() - 3 * 24 * 60 * 60 * 1000,
  },
];

const MOCK_MATERIALS: Material[] = [
  {
    id: 'mat_ds_1',
    examId: 'exam_ds',
    title: 'Cap. 1 · Regressione Lineare, Bias-Variance e Regolarizzazione',
    summary:
      'Analisi del modello lineare ai minimi quadrati (OLS), scomposizione dell’errore atteso in Bias², Varianza e rumore irriducibile, e controllo dell’overfitting tramite regolarizzazione Ridge ($L_2$) e Lasso ($L_1$).',
    pageRange: 'pp. 1–24',
    pageCount: 24,
    completed: false,
    createdAt: Date.now() - 3 * 24 * 60 * 60 * 1000,
    sourceText:
      'Nella regressione lineare multipla assumiamo $y = X\\beta + \\varepsilon$ con $\\mathbb{E}[\\varepsilon] = 0$ e $\\mathrm{Var}(\\varepsilon) = \\sigma^2 I$. Lo stimatore OLS minimizza la somma dei residui al quadrato $\\|y - X\\beta\\|_2^2$ ottenendo $\\hat{\\beta}_{OLS} = (X^T X)^{-1} X^T y$ quando $X$ ha rango pieno. Per il teorema di Gauss-Markov, $\\hat{\\beta}_{OLS}$ è BLUE (Best Linear Unbiased Estimator). Tuttavia, in presenza di collinearità tra predittori o alta dimensionalità ($p \\approx n$), la matrice $X^T X$ diventa mal condizionata e la varianza dello stimatore esplode. La scomposizione Bias-Variance mostra che $\\mathbb{E}[(y_0 - \\hat{f}(x_0))^2] = \\mathrm{Bias}(\\hat{f}(x_0))^2 + \\mathrm{Var}(\\hat{f}(x_0)) + \\sigma^2$. La regressione Ridge aggiunge una penalità $L_2$: $\\hat{\\beta}_{Ridge} = (X^T X + \\lambda I)^{-1} X^T y$, riducendo la varianza al prezzo di un piccolo bias e garantendo l’invertibilità anche se $p > n$. La regressione Lasso usa una penalità $L_1$: $\\lambda \\|\\beta\\|_1$, inducendo sparsità esatta nei coefficienti e svolgendo selezione automatica delle feature.',
    concepts: [
      {
        id: 'c_ds_1',
        term: 'Stimatore OLS & Gauss-Markov',
        definition:
          'Lo stimatore dei minimi quadrati ordinari minimizza i residui quadratici ed è lo stimatore lineare non distorto a varianza minima (BLUE) sotto ipotesi di omoschedasticità e incorrelazione degli errori.',
        formula: '\\hat{\\beta}_{OLS} = (X^T X)^{-1} X^T y',
        hasFormula: true,
      },
      {
        id: 'c_ds_2',
        term: 'Compromesso Bias-Variance',
        definition:
          'L’errore quadratico medio atteso su un nuovo punto si scompone nel quadrato della distorsione sistematica, nella varianza delle stime sui diversi training set e nel rumore irriducibile.',
        formula:
          '\\mathbb{E}[(y_0 - \\hat{f}(x_0))^2] = \\mathrm{Bias}^2 + \\mathrm{Var}(\\hat{f}(x_0)) + \\sigma^2',
        hasFormula: true,
      },
      {
        id: 'c_ds_3',
        term: 'Regolarizzazione Ridge (L2)',
        definition:
          'Aggiunge una penalità proporzionale alla norma quadra dei coefficienti, stabilizzando l’inversione di $X^T X$ in caso di multicollinearità.',
        formula: '\\hat{\\beta}_{Ridge} = (X^T X + \\lambda I)^{-1} X^T y',
        hasFormula: true,
      },
      {
        id: 'c_ds_4',
        term: 'Regolarizzazione Lasso (L1)',
        definition:
          'Penalizza la norma $L_1$ dei pesi; la geometria a rombo del vincolo porta alcuni coefficienti esattamente a zero (selezione delle variabili).',
        formula: '\\min_{\\beta} \\left\\{ \\|y - X\\beta\\|_2^2 + \\lambda \\|\\beta\\|_1 \\right\\}',
        hasFormula: true,
      },
    ],
    flashcards: [
      {
        id: 'fc_ds_1',
        front: 'Qual è l’espressione in forma chiusa dello stimatore OLS e quando esiste unica?',
        back: 'La formula chiusa è:\n\n$$\\hat{\\beta}_{OLS} = (X^T X)^{-1} X^T y$$\n\nEsiste ed è unica quando la matrice $X^T X$ è invertibile, cioè quando le colonne di $X$ sono linearmente indipendenti (rango pieno).',
        concept_id: 'c_ds_1',
        difficulty: null,
      },
      {
        id: 'fc_ds_2',
        front: 'Cosa afferma il Teorema di Gauss-Markov per lo stimatore OLS?',
        back: 'Se gli errori hanno media nulla, varianza costante $\\sigma^2$ (omoschedasticità) e sono incorrelati, allora $\\hat{\\beta}_{OLS}$ è **BLUE** (*Best Linear Unbiased Estimator*): ha varianza minima tra tutti gli stimatori lineari e non distorti.',
        concept_id: 'c_ds_1',
        difficulty: null,
      },
      {
        id: 'fc_ds_3',
        front: 'Come si scompone l’MSE atteso su un punto di test $x_0$?',
        back: '$$\\mathbb{E}[(y_0 - \\hat{f}(x_0))^2] = \\mathrm{Bias}(\\hat{f}(x_0))^2 + \\mathrm{Var}(\\hat{f}(x_0)) + \\sigma^2$$\n\nModelli troppo complessi hanno basso bias ma alta varianza; modelli troppo semplici hanno alto bias ma bassa varianza.',
        concept_id: 'c_ds_2',
        difficulty: null,
      },
      {
        id: 'fc_ds_4',
        front: 'Perché Ridge ($L_2$) risolve il problema della multicollinearità o di $p > n$?',
        back: 'Perché aggiunge $\\lambda I$ (con $\\lambda > 0$) sulla diagonale di $X^T X$, rendendo la matrice $(X^T X + \\lambda I)$ definita positiva e quindi sempre invertibile.',
        concept_id: 'c_ds_3',
        difficulty: null,
      },
      {
        id: 'fc_ds_5',
        front: 'Qual è la differenza pratica principale tra Ridge ($L_2$) e Lasso ($L_1$)?',
        back: 'Ridge restringe i coefficienti verso zero senza annullarli esattamente; **Lasso** grazie agli spigoli della palla $L_1$ azzera esattamente alcuni coefficienti, producendo un modello sparso.',
        concept_id: 'c_ds_4',
        difficulty: null,
      },
    ],
    quiz: [
      {
        id: 'q_ds_1',
        question:
          'Quale condizione è necessaria affinché $(X^T X)^{-1}$ esista nello stimatore OLS?',
        options: [
          'Che i residui seguano una distribuzione normale',
          'Che $X$ abbia rango di colonna pieno',
          'Che $\\lambda$ sia strettamente positivo',
          'Che il numero di feature $p$ sia maggiore di $n$',
        ],
        correct: 1,
        explanation:
          'La matrice $X^T X$ è invertibile se e solo se le colonne di $X$ sono linearmente indipendenti (rango pieno). La normalità degli errori serve per i test inferenziali, non per l’esistenza di OLS.',
      },
      {
        id: 'q_ds_2',
        question:
          'All’aumentare del parametro di regolarizzazione $\\lambda$ nella regressione Ridge, cosa accade tipicamente a Bias e Varianza?',
        options: [
          'Il Bias diminuisce e la Varianza aumenta',
          'Il Bias aumenta e la Varianza diminuisce',
          'Entrambi aumentano sempre',
          'Il rumore irriducibile $\\sigma^2$ si azzera',
        ],
        correct: 1,
        explanation:
          'Una penalità $\\lambda$ maggiore comprime i coefficienti verso zero: il modello diventa più vincolato (bias più alto) ma molto meno sensibile alle fluttuazioni del campione (varianza più bassa).',
      },
      {
        id: 'q_ds_3',
        question: 'Perché la regressione Lasso genera soluzioni sparse rispetto a Ridge?',
        options: [
          'Perché minimizza la norma $L_2$ al quadrato',
          'Perché il vincolo $L_1$ ha spigoli sugli assi coordinati',
          'Perché non usa i dati di training',
          'Perché impone che tutti i pesi siano uguali',
        ],
        correct: 1,
        explanation:
          'Nel problema vincolato $\\|\\beta\\|_1 \\le t$, le curve di livello ellittiche dell’errore incontrano spesso il politopo $L_1$ sugli spigoli dove una o più coordinate $\\beta_j = 0$.',
      },
      {
        id: 'q_ds_4',
        question: 'Cosa rappresenta il termine $\\sigma^2$ nella formula Bias-Variance?',
        options: [
          'L’errore dovuto al numero ridotto di iterazioni',
          'La varianza dello stimatore $\\hat{f}(x_0)$',
          'Il rumore irriducibile intrinseco nei dati',
          'La somma dei pesi $\\beta_j$',
        ],
        correct: 2,
        explanation:
          '$\\sigma^2 = \\mathrm{Var}(\\varepsilon)$ è la varianza del rumore intrinseco di $y$ dato $x$: nessun modello predittivo può scendere sotto questa soglia.',
      },
      {
        id: 'q_ds_5',
        question: 'Che cosa garantisce il teorema di Gauss-Markov per $\\hat{\\beta}_{OLS}$?',
        options: [
          'Che è sempre migliore di Ridge su qualsiasi test set',
          'Che ha varianza minima tra tutti gli stimatori lineari non distorti',
          'Che azzera automaticamente le feature irrilevanti',
          'Che converge anche con $p \\gg n$ senza regolarizzazione',
        ],
        correct: 1,
        explanation:
          'Gauss-Markov si limita agli stimatori **non distorti** (unbiased). Ridge può ottenere MSE inferiore proprio perché introduce un piccolo bias per ridurre drasticamente la varianza.',
      },
    ],
    clozeItems: [
      {
        id: 'cl_ds_1',
        statement:
          'La forma chiusa dello stimatore ai minimi quadrati ordinari è $\\hat{\\beta}_{OLS} =$ {{blank}} $X^T y$.',
        answer: '(X^T X)^{-1}',
        acceptedAnswers: ['(X^T X)^-1', '(X^TX)^{-1}'],
        hint: 'È l’inversa della matrice di Gram $X^T X$.',
        explanation:
          'Derivando $\\|y - X\\beta\\|_2^2$ rispetto a $\\beta$ e ponendo il gradiente a zero si ottiene $(X^T X)\\beta = X^T y$, da cui $\\hat{\\beta}_{OLS} = (X^T X)^{-1} X^T y$.',
        concept_id: 'c_ds_1',
      },
      {
        id: 'cl_ds_2',
        statement:
          'Nella scomposizione Bias-Variance: $\\mathbb{E}[(y_0 - \\hat{f}(x_0))^2] = \\mathrm{Bias}^2 + \\mathrm{Var}(\\hat{f}(x_0)) +$ {{blank}}.',
        answer: '\\sigma^2',
        acceptedAnswers: ['sigma^2', 'σ²'],
        hint: 'È la varianza del rumore irriducibile $\\varepsilon$.',
        explanation:
          'Il terzo addendo è la varianza dell’errore aleatorio $\\sigma^2$, indipendente dal modello stimato.',
        concept_id: 'c_ds_2',
      },
      {
        id: 'cl_ds_3',
        statement:
          'Nella regressione Ridge si aggiunge alla diagonale di $X^T X$ il termine {{blank}} per renderla sempre invertibile.',
        answer: '\\lambda I',
        acceptedAnswers: ['lambda I', 'λI', 'lambda*I'],
        hint: 'Prodotto tra il parametro di regolarizzazione $\\lambda$ e la matrice identità.',
        explanation:
          'Aggiungendo $\\lambda I$ con $\\lambda > 0$, tutti gli autovalori diventano $\\ge \\lambda > 0$, garantendo invertibilità.',
        concept_id: 'c_ds_3',
      },
      {
        id: 'cl_ds_4',
        statement:
          'Per il teorema di Gauss-Markov, lo stimatore OLS è {{blank}} (acronimo inglese di 4 lettere).',
        answer: 'BLUE',
        acceptedAnswers: ['blue'],
        hint: 'Best Linear Unbiased Estimator.',
        explanation:
          'OLS è lo stimatore lineare non distorto con la varianza minima tra tutti gli stimatori lineari corretti.',
        concept_id: 'c_ds_1',
      },
      {
        id: 'cl_ds_5',
        statement:
          'A differenza di Ridge ($L_2$), la regolarizzazione Lasso penalizza la norma {{blank}} dei coefficienti inducendo sparsità.',
        answer: 'L1',
        acceptedAnswers: ['L_1', '1'],
        hint: 'Somma dei valori assoluti $\\sum |\\beta_j|$.',
        explanation:
          'La norma $L_1$ ha geometria non differenziabile sugli assi e favorisce soluzioni con pesi esattamente nulli.',
        concept_id: 'c_ds_4',
      },
    ],
    oralQuestions: [
      {
        id: 'or_ds_1',
        question:
          'Dimostra o spiega perché, nonostante il teorema di Gauss-Markov, spesso preferiamo Ridge a OLS in Data Science.',
        followUp: 'Cosa succede se due covariate sono quasi perfettamente collineari?',
        keyPoints: [
          'Gauss-Markov garantisce varianza minima solo tra stimatori non distorti (unbiased).',
          'Con multicollinearità o $p \\approx n$, gli autovalori piccoli di $X^T X$ fanno esplodere $(X^T X)^{-1}$ e la varianza.',
          'Ridge accetta un piccolo bias per abbattere drasticamente la varianza, riducendo l’MSE totale.',
        ],
        idealAnswer:
          'Il teorema di Gauss-Markov dice che OLS è ottimo solo nella classe degli stimatori lineari **non distorti**. Tuttavia, l’errore predittivo totale dipende da $\\mathrm{Bias}^2 + \\mathrm{Var}$. Quando le feature sono fortemente correlate, $X^T X$ ha autovalori vicini a zero e la varianza di $\\hat{\\beta}_{OLS}$ diventa enorme. Aggiungendo $\\lambda I$, Ridge introduce una leggera distorsione verso zero ma riduce molto di più la varianza, ottenendo un MSE complessivo inferiore.',
        concept_id: 'c_ds_3',
      },
      {
        id: 'or_ds_2',
        question:
          'Spiega geometricamente perché Lasso azzera i coefficienti mentre Ridge li riduce soltanto.',
        followUp: 'Perché è importante standardizzare le variabili prima di applicare Ridge o Lasso?',
        keyPoints: [
          'Interpretazione duale come problema vincolato: $\\|\\beta\\|_1 \\le t$ (rombo) vs $\\|\\beta\\|_2^2 \\le t$ (sfera).',
          'Le curve di livello ellittiche dell’RSS intersecano facilmente gli spigoli del rombo $L_1$ sugli assi.',
          'Senza standardizzazione, feature su scale più grandi subiscono penalità diverse.',
        ],
        idealAnswer:
          'Minimizzare RSS $+ \\lambda \\|\\beta\\|_1$ equivale a minimizzare RSS dentro una regione ammissibile a forma di rombo (o iper-ottaedro), i cui vertici giacciono sugli assi dove alcuni $\\beta_j = 0$. Le ellissi di livello dell’RSS toccano con alta probabilità uno di questi spigoli. Nella Ridge la regione è una sfera liscia senza spigoli, quindi il punto di tangenza raramente cade su un asse. È inoltre essenziale standardizzare le feature ($\\mu=0, \\sigma=1$) affinché la penalità tratti tutte le scale in modo equo.',
        concept_id: 'c_ds_4',
      },
      {
        id: 'or_ds_3',
        question:
          'Deriva brevemente la formula chiusa dello stimatore OLS a partire dalla funzione di perdita.',
        followUp: 'Qual è l’interpretazione geometrica della proiezione $X\\hat{\\beta}$?',
        keyPoints: [
          'Definire $L(\\beta) = (y - X\\beta)^T (y - X\\beta)$.',
          'Calcolare il gradiente $\\nabla_\\beta L(\\beta) = -2X^T(y - X\\beta)$ e porlo uguale a $0$.',
          'Interpretare $\\hat{y} = X\\hat{\\beta}$ come proiezione ortogonale di $y$ sullo spazio colonna di $X$.',
        ],
        idealAnswer:
          'Scriviamo $L(\\beta) = y^T y - 2\\beta^T X^T y + \\beta^T X^T X \\beta$. Derivando rispetto a $\\beta$ e imponendo $\\nabla_\\beta L(\\beta) = 0$ otteniamo le equazioni normali $X^T X \\beta = X^T y$. Se $X$ ha rango pieno, moltiplicando per $(X^T X)^{-1}$ ricaviamo $\\hat{\\beta}_{OLS} = (X^T X)^{-1} X^T y$. Geometricamente il vettore dei residui $y - X\\hat{\\beta}$ è ortogonale a tutte le colonne di $X$.',
        concept_id: 'c_ds_1',
      },
    ],
    guidedLesson: {
      title: 'Capire davvero Regressione, Bias-Variance e Regolarizzazione',
      intro:
        'Prendiamoci 10 minuti con calma per costruire l’intuizione dietro le equazioni della regressione lineare: una volta chiara la geometria, le formule vengono da sole.',
      estimatedMinutes: 10,
      keyConcepts: [
        {
          heading: '1. Il cuore dell’OLS: proiezione ortogonale',
          explanation:
            'Quando cerchiamo $\\hat{\\beta}$ che minimizza $\\|y - X\\beta\\|_2^2$, stiamo cercando nello spazio generato dalle colonne di $X$ il vettore $\\hat{y} = X\\hat{\\beta}$ più vicino possibile ai dati osservati $y$.',
          intuition:
            'Immagina di proiettare un punto 3D su un piano: il percorso più corto è sempre la perpendicolare al piano. Ecco perché i residui sono ortogonali alle feature: $X^T(y - X\\hat{\\beta}) = 0$.',
          formula: '\\hat{\\beta}_{OLS} = (X^T X)^{-1} X^T y',
        },
        {
          heading: '2. Perché OLS può diventare instabile',
          explanation:
            'Se due variabili sono quasi proporzionali (multicollinearità), $X^T X$ ha autovalori molto piccoli: invertirla amplifica enormemente anche un piccolo rumore nei dati.',
          intuition:
            'Se pesi un oggetto usando due bilance quasi identiche, puoi attribuire $+1000$ kg a una e $-999$ kg all’altra ottenendo comunque somma $1$ kg. Ridge impedisce pesi giganti opposti.',
          formula: '\\hat{\\beta}_{Ridge} = (X^T X + \\lambda I)^{-1} X^T y',
        },
        {
          heading: '3. Bias-Variance e Lasso vs Ridge',
          explanation:
            'L’errore futuro si divide in distorsione ($\\mathrm{Bias}^2$) e instabilità ($\\mathrm{Var}$). Ridge riduce tutti i pesi in modo morbido; Lasso ($L_1$) spegne del tutto le variabili superflue.',
          intuition:
            'Ridge è un regolatore di volume graduale; Lasso è anche un interruttore on/off che pulisce il modello.',
          formula:
            '\\mathbb{E}[(y_0 - \\hat{f}(x_0))^2] = \\mathrm{Bias}^2 + \\mathrm{Var}(\\hat{f}(x_0)) + \\sigma^2',
        },
      ],
      workedExample:
        'Supponiamo $X$ con 2 feature identiche $x_2 = x_1$. Allora $X^T X = \\begin{pmatrix} s & s \\\\ s & s \\end{pmatrix}$ ha determinante nullo e OLS non è unico. Con Ridge ($\\lambda > 0$), otteniamo $(X^T X + \\lambda I) = \\begin{pmatrix} s+\\lambda & s \\\\ s & s+\\lambda \\end{pmatrix}$, il cui determinante è $\\lambda(2s + \\lambda) > 0$: il sistema torna subito invertibile e divide equamente il peso tra $x_1$ e $x_2$.',
      commonPitfalls: [
        'Confondere l’ipotesi di normalità degli errori (serve per p-value e intervalli di confidenza) con le ipotesi di Gauss-Markov (media zero, omoschedasticità, incorrelazione).',
        'Dimenticare di standardizzare le feature prima di Ridge/Lasso o di escludere l’intercetta $\\beta_0$ dalla penalizzazione.',
        'Dire all’orale che $\\sigma^2$ si può ridurre raccogliendo più dati: in realtà $\\sigma^2$ è il rumore irriducibile.',
      ],
      examTips: [
        'All’orale parti sempre dall’interpretazione geometrica prima di scrivere i passaggi algebrici delle equazioni normali.',
        'Per puntare al 30L, collega sempre $\\lambda$ alla decomposizione Bias-Variance e spiega come si sceglie con Cross-Validation.',
      ],
      generatedAt: Date.now() - 2 * 24 * 60 * 60 * 1000,
    },
  },
  {
    id: 'mat_daa_1',
    examId: 'exam_daa',
    title: 'Cap. 1 · Alberi Red-Black, Invarianti e Complessità',
    summary:
      'Alberi binari di ricerca bilanciati tramite 5 proprietà invarianti sul colore dei nodi, dimostrazione del limite superiore $h \\le 2\\log_2(n+1)$ e costo $O(\\log n)$ di inserimento e rotazioni.',
    pageRange: 'pp. 1–18',
    pageCount: 18,
    completed: false,
    createdAt: Date.now() - 2 * 24 * 60 * 60 * 1000,
    sourceText:
      'Un albero Red-Black è un Binary Search Tree in cui ogni nodo ha un colore (rosso o nero) che rispetta cinque invarianti: (1) ogni nodo è rosso o nero; (2) la radice è nera; (3) ogni foglia NIL è nera; (4) se un nodo è rosso entrambi i suoi figli sono neri (nessun doppio rosso); (5) per ogni nodo, tutti i cammini semplici verso le foglie discendenti contengono lo stesso numero di nodi neri, detto altezza nera bh(x). Lemma fondamentale: un sottoalbero con radice x contiene almeno $2^{bh(x)} - 1$ nodi interni. Da questo segue che l’altezza massima di un albero Red-Black con $n$ nodi interni soddisfa $h \\le 2\\log_2(n+1)$, garantendo operazioni Search, Insert e Delete in tempo $O(\\log n)$ nel caso peggiore. Le rotazioni sinistre e destre preservano la proprietà BST in tempo $O(1)$.',
    concepts: [
      {
        id: 'c_daa_1',
        term: 'Proprietà Invarianti Red-Black',
        definition:
          'Le 5 regole su radice nera, foglie NIL nere, divieto di due nodi rossi consecutivi e uguaglianza dell’altezza nera $bh(x)$ su tutti i cammini.',
        formula: null,
        hasFormula: false,
      },
      {
        id: 'c_daa_2',
        term: 'Lemma sull’Altezza Nera',
        definition:
          'Ogni sottoalbero radicato in un nodo $x$ di altezza nera $bh(x)$ contiene almeno $2^{bh(x)} - 1$ nodi interni.',
        formula: '\\text{size}(x) \\ge 2^{bh(x)} - 1',
        hasFormula: true,
      },
      {
        id: 'c_daa_3',
        term: 'Limite Superiore all’Altezza',
        definition:
          'Combinando l’assenza di doppi rossi ($bh(root) \\ge h/2$) con il lemma sulla dimensione si dimostra l’altezza logaritmica.',
        formula: 'h \\le 2 \\log_2(n + 1)',
        hasFormula: true,
      },
      {
        id: 'c_daa_4',
        term: 'Rotazioni BST',
        definition:
          'Operazioni locali su 3 puntatori in tempo $O(1)$ che cambiano il bilanciamento preservando l’ordine simmetrico delle chiavi.',
        formula: 'T_{\\text{rotazione}} = \\Theta(1)',
        hasFormula: true,
      },
    ],
    flashcards: [
      {
        id: 'fc_daa_1',
        front: 'Quali sono le due proprietà più critiche per garantire il bilanciamento di un albero Red-Black?',
        back: '1) **Nessun doppio rosso**: un nodo rosso può avere solo figli neri.\n2) **Altezza nera costante**: tutti i cammini da un nodo $x$ alle foglie NIL contengono lo stesso numero $bh(x)$ di nodi neri.',
        concept_id: 'c_daa_1',
        difficulty: null,
      },
      {
        id: 'fc_daa_2',
        front: 'Qual è il limite inferiore al numero di nodi interni in funzione di $bh(x)$?',
        back: 'Un sottoalbero radicato in $x$ contiene almeno:\n\n$$2^{bh(x)} - 1$$\n\nnodi interni (dimostrabile per induzione sull’altezza del nodo $x$).',
        concept_id: 'c_daa_2',
        difficulty: null,
      },
      {
        id: 'fc_daa_3',
        front: 'Qual è l’altezza massima $h$ di un albero Red-Black con $n$ nodi interni?',
        back: '$$h \\le 2 \\log_2(n + 1)$$\n\nPoiché almeno metà dei nodi su ogni cammino radice-foglia è nera ($bh \\ge h/2$), si ha $n \\ge 2^{h/2} - 1$.',
        concept_id: 'c_daa_3',
        difficulty: null,
      },
      {
        id: 'fc_daa_4',
        front: 'Quante rotazioni al massimo esegue `RB-Insert-Fixup` nel caso peggiore?',
        back: 'Al massimo **$2$ rotazioni** (mentre le ricolorazioni lungo la risalita verso la radice possono essere $O(\\log n)$).',
        concept_id: 'c_daa_4',
        difficulty: null,
      },
    ],
    quiz: [
      {
        id: 'q_daa_1',
        question:
          'Qual è la complessità nel caso peggiore della ricerca (`Search`) in un albero Red-Black con $n$ nodi?',
        options: ['$O(1)$', '$O(\\log n)$', '$O(n)$', '$O(n \\log n)$'],
        correct: 1,
        explanation:
          'Poiché l’altezza $h$ è limitata da $2\\log_2(n+1)$, una discesa dalla radice costa sempre $O(\\log n)$ anche nel caso peggiore.',
      },
      {
        id: 'q_daa_2',
        question:
          'Se un cammino dalla radice (esclusa) a una foglia NIL ha lunghezza $10$ nodi, qual è il minimo numero di nodi neri lungo quel cammino?',
        options: ['2', '5', '8', '10'],
        correct: 1,
        explanation:
          'Per il divieto di due nodi rossi consecutivi, almeno la metà dei nodi su qualsiasi cammino deve essere nera: $10 / 2 = 5$.',
      },
      {
        id: 'q_daa_3',
        question:
          'Durante una rotazione sinistra `Left-Rotate(T, x)`, qual è il costo temporale e quale proprietà resta invariata?',
        options: [
          '$O(\\log n)$, altezza nera',
          '$O(1)$, proprietà di Binary Search Tree',
          '$O(n)$, altezza totale',
          '$O(1)$, colore della radice',
        ],
        correct: 1,
        explanation:
          'La rotazione aggiorna solo un numero costante di puntatori ($O(1)$) e preserva la visita in-order delle chiavi (proprietà BST).',
      },
      {
        id: 'q_daa_4',
        question:
          'Nel caso 1 di `RB-Insert-Fixup` (lo zio $y$ del nuovo nodo rosso $z$ è rosso), cosa si fa?',
        options: [
          'Si esegue una doppia rotazione e ci si ferma',
          'Si ricolorano padre, zio (neri) e nonno (rosso) e si sposta $z$ sul nonno',
          'Si elimina lo zio $y$',
          'Si trasforma la radice in rossa',
        ],
        correct: 1,
        explanation:
          'Quando lo zio è rosso basta ricolorare padre e zio in nero e il nonno in rosso, mantenendo invariata l’altezza nera e propagando l’eventuale violazione verso l’alto.',
      },
      {
        id: 'q_daa_5',
        question:
          'Quale disuguaglianza lega il numero di nodi $n$ all’altezza $h$ nella dimostrazione dell’altezza Red-Black?',
        options: [
          '$n \\ge 2^{h/2} - 1$',
          '$n \\le 2^{h} - 1$',
          '$n \\ge h^2$',
          '$h \\ge 2\\log_2(n)$',
        ],
        correct: 0,
        explanation:
          'Poiché $bh(\\text{root}) \\ge h/2$, dal lemma $\\text{size}(x) \\ge 2^{bh(x)} - 1$ segue $n \\ge 2^{h/2} - 1$, ovvero $h \\le 2\\log_2(n+1)$.',
      },
    ],
    clozeItems: [
      {
        id: 'cl_daa_1',
        statement:
          'L’altezza massima di un albero Red-Black con $n$ nodi interni è $h \\le$ {{blank}}.',
        answer: '2\\log_2(n+1)',
        acceptedAnswers: ['2log_2(n+1)', '2 log_2(n+1)', '2log(n+1)'],
        hint: 'Il doppio del logaritmo in base 2 di $n+1$.',
        explanation:
          'Poiché almeno metà dei nodi su ogni cammino è nera ($bh \\ge h/2$) e $n \\ge 2^{bh} - 1$, segue $h \\le 2\\log_2(n+1)$.',
        concept_id: 'c_daa_3',
      },
      {
        id: 'cl_daa_2',
        statement:
          'Un sottoalbero radicato in un nodo $x$ con altezza nera $bh(x)$ contiene almeno {{blank}} nodi interni.',
        answer: '2^{bh(x)} - 1',
        acceptedAnswers: ['2^bh(x)-1', '2^{bh(x)}-1'],
        hint: 'Come un albero binario completo di altezza $bh(x)$.',
        explanation:
          'Si dimostra per induzione sull’altezza di $x$: ciascuno dei due figli ha altezza nera almeno $bh(x) - 1$.',
        concept_id: 'c_daa_2',
      },
      {
        id: 'cl_daa_3',
        statement:
          'Ogni nodo di colore rosso in un albero Red-Black può avere esclusivamente figli di colore {{blank}}.',
        answer: 'nero',
        acceptedAnswers: ['neri', 'black'],
        hint: 'Regola contro i due rossi consecutivi.',
        explanation:
          'Questa proprietà impedisce cammini composti solo da nodi rossi e garantisce $bh(\\text{root}) \\ge h/2$.',
        concept_id: 'c_daa_1',
      },
      {
        id: 'cl_daa_4',
        statement:
          'Le operazioni di rotazione sinistra e destra hanno complessità temporale {{blank}}.',
        answer: 'O(1)',
        acceptedAnswers: ['Theta(1)', 'Θ(1)', 'costante'],
        hint: 'Modificano solo un numero fisso di puntatori.',
        explanation:
          'Una rotazione aggiorna 3 coppie di puntatori padre-figlio indipendentemente da $n$, quindi costa tempo costante.',
        concept_id: 'c_daa_4',
      },
      {
        id: 'cl_daa_5',
        statement:
          'Durante `RB-Insert-Fixup`, il numero massimo di rotazioni eseguite nel caso peggiore è {{blank}}.',
        answer: '2',
        acceptedAnswers: ['due'],
        hint: 'I casi 2 e 3 terminano il ciclo.',
        explanation:
          'Solo le ricolorazioni (Caso 1) risalgono l’albero; una volta raggiunti i casi 2 e 3 si eseguono al più 2 rotazioni e il fixup termina.',
        concept_id: 'c_daa_4',
      },
    ],
    oralQuestions: [
      {
        id: 'or_daa_1',
        question:
          'Dimostra per induzione che un sottoalbero radicato in $x$ contiene almeno $2^{bh(x)} - 1$ nodi interni e ricava il limite su $h$.',
        followUp: 'Perché nell’induzione i figli hanno altezza nera almeno $bh(x) - 1$?',
        keyPoints: [
          'Caso base: $h(x) = 0$ (foglia NIL), $bh(x) = 0 \\Rightarrow 2^0 - 1 = 0$ nodi interni.',
          'Passo induttivo: ogni figlio di $x$ ha $bh(\\text{figlio}) = bh(x)$ (se rosso) oppure $bh(x) - 1$ (se nero), quindi $\\ge bh(x) - 1$.',
          'Somma: $1 + (2^{bh(x)-1}-1) + (2^{bh(x)-1}-1) = 2^{bh(x)} - 1$.',
          'Da assenza di doppi rossi: $bh(\\text{root}) \\ge h/2 \\Rightarrow n \\ge 2^{h/2}-1 \\Rightarrow h \\le 2\\log_2(n+1)$.',
        ],
        idealAnswer:
          'Procediamo per induzione sull’altezza del sottoalbero di $x$. Se $x$ è una foglia NIL, ha altezza nera $0$ e $0$ nodi interni, e infatti $2^0 - 1 = 0$. Se $x$ è interno, ha due figli la cui altezza nera è $bh(x)$ (se il figlio è rosso) o $bh(x)-1$ (se è nero), quindi in ogni caso almeno $bh(x)-1$. Per ipotesi induttiva ciascun sottoalbero figlio ha almeno $2^{bh(x)-1}-1$ nodi interni, quindi con $x$ otteniamo almeno $1 + 2(2^{bh(x)-1}-1) = 2^{bh(x)}-1$. Infine, poiché lungo ogni cammino dalla radice a una foglia non ci possono essere due rossi adiacenti, almeno metà dei nodi (esclusa la radice) è nera: $bh(\\text{root}) \\ge h/2$. Sostituendo $n \\ge 2^{h/2}-1$ e prendendo il logaritmo si ottiene $h \\le 2\\log_2(n+1)$.',
        concept_id: 'c_daa_3',
      },
      {
        id: 'or_daa_2',
        question:
          'Quando inseriamo un nuovo nodo in un albero Red-Black, di che colore lo coloriamo inizialmente e perché?',
        followUp: 'Quali delle 5 proprietà possono risultare violate subito dopo l’inserimento?',
        keyPoints: [
          'Il nuovo nodo viene colorato di ROSSO.',
          'Colorandolo di rosso si preserva sempre la proprietà 5 (altezza nera uguale su tutti i cammini).',
          'Possono violarsi solo la proprietà 2 (se era la radice) o la proprietà 4 (doppio rosso se il padre è rosso).',
        ],
        idealAnswer:
          'Lo coloriamo inizialmente di **rosso** perché così non alteriamo il numero di nodi neri su alcun cammino (proprietà 5 intatta). Le uniche violazioni possibili sono la proprietà 2 (se il nodo inserito è la radice, risolvibile subito colorandola di nero) oppure la proprietà 4 (padre e nuovo nodo entrambi rossi), che viene riparata localmente risalendo con `RB-Insert-Fixup`.',
        concept_id: 'c_daa_1',
      },
    ],
    guidedLesson: {
      title: 'Alberi Red-Black senza panico: invarianti e dimostrazione di $h$',
      intro:
        'Gli alberi Red-Black spaventano per i tanti casi di codice, ma l’idea centrale è semplicissima: usare due colori per impedire che un ramo cresca più del doppio di un altro.',
      estimatedMinutes: 12,
      keyConcepts: [
        {
          heading: '1. Perché due colori bastano a bilanciare l’albero',
          explanation:
            'Ogni cammino ha lo stesso numero di nodi neri ($bh$). Siccome i nodi rossi non possono mai stare uno dopo l’altro, al massimo puoi alternare Nero-Rosso-Nero-Rosso.',
          intuition:
            'Il cammino più corto possibile è tutto nero (lunghezza $bh$); il più lungo alterna neri e rossi (lunghezza $2 \\cdot bh$). Quindi nessun ramo è mai più lungo del doppio di un altro!',
          formula: 'bh(\\text{root}) \\ge \\frac{h}{2}',
        },
        {
          heading: '2. Il cuore della dimostrazione da esame orale',
          explanation:
            'Dimostrando per induzione che un nodo con altezza nera $bh(x)$ ha almeno $2^{bh(x)} - 1$ nodi interni, colleghiamo il numero di nodi $n$ all’altezza $h$.',
          intuition:
            'Se elimini mentalmente tutti i nodi rossi, rimane un albero binario quasi completo di nodi neri alto $bh$: contiene per forza almeno $2^{bh}-1$ nodi.',
          formula: 'h \\le 2\\log_2(n+1)',
        },
      ],
      workedExample:
        'Inserimento chiave $15$ sotto un nodo rosso $10$ il cui padre (nonno) è nero $20$ e lo zio è rosso $30$: siamo nel **Caso 1**. Ricoloriamo $10$ e $30$ in nero e $20$ in rosso. L’altezza nera dei sottoalberi resta identica e verifichiamo se $20$ ora crea un conflitto col proprio padre.',
      commonPitfalls: [
        'Contare la radice nell’altezza nera $bh(\\text{root})$: per convenzione Cormen (CLRS), $bh(x)$ esclude il nodo $x$ stesso e include la foglia NIL.',
        'Pensare che `RB-Insert-Fixup` faccia $O(\\log n)$ rotazioni: le rotazioni sono al massimo $2$, è solo la risalita dei colori a poter costare $O(\\log n)$.',
      ],
      examTips: [
        'All’orale disegna sempre la regola del "cammino tutto nero vs cammino alternato" prima di scrivere l’induzione: fa capire subito al prof che hai padronanza.',
      ],
      generatedAt: Date.now() - 24 * 60 * 60 * 1000,
    },
  },
];

let dbPromise: Promise<IDBPDatabase<UniStudyDB>> | null = null;

export async function getDB(): Promise<IDBPDatabase<UniStudyDB>> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const db = await openDB<UniStudyDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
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
      },
    });

    // Migra eventuali vecchi materiali senza examId o popola i dati demo
    const existingExams = await db.getAll('exams');
    const existingMaterials = await db.getAll('materials');

    if (existingExams.length === 0 && existingMaterials.length === 0) {
      const tx = db.transaction(['exams', 'materials', 'card_state', 'quiz_history'], 'readwrite');
      for (const exam of MOCK_EXAMS) {
        await tx.objectStore('exams').put(exam);
      }
      for (const material of MOCK_MATERIALS) {
        await tx.objectStore('materials').put(material);
        for (const card of material.flashcards) {
          await tx.objectStore('card_state').put({
            card_id: card.id,
            material_id: material.id,
            itemType: 'flashcard',
            difficulty: null,
            nextReview: Date.now(),
            reviewCount: 0,
            intervalDays: 0,
            easeFactor: 2.5,
            repetitions: 0,
          });
        }
        for (const oq of material.oralQuestions || []) {
          await tx.objectStore('card_state').put({
            card_id: oq.id,
            material_id: material.id,
            itemType: 'oral',
            difficulty: null,
            nextReview: Date.now(),
            reviewCount: 0,
            intervalDays: 0,
            easeFactor: 2.5,
            repetitions: 0,
          });
        }
      }
      await tx.objectStore('quiz_history').put({
        id: 'qh_seed_1',
        material_id: 'mat_ds_1',
        score: 4,
        date: Date.now() - 2 * 24 * 60 * 60 * 1000,
        weakConcepts: ['c_ds_3'],
      });
      await tx.objectStore('quiz_history').put({
        id: 'qh_seed_2',
        material_id: 'mat_daa_1',
        score: 5,
        date: Date.now() - 1 * 24 * 60 * 60 * 1000,
        weakConcepts: [],
      });
      await tx.done;
    } else if (existingExams.length === 0 && existingMaterials.length > 0) {
      const defaultExam: Exam = {
        id: 'exam_migrated',
        name: 'Esame Principale',
        writtenDate: futureDateISO(21),
        oralDate: futureDateISO(28),
        targetGrade: '28',
        totalPages: 120,
        color: 'emerald',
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
    streak: 1,
    lastStudied: new Date().toISOString().split('T')[0],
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

export function saveUserStats(stats: UserStats) {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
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
}

export async function deleteExam(examId: string): Promise<void> {
  const db = await getDB();
  const materials = await db.getAllFromIndex('materials', 'by-exam', examId);
  for (const m of materials) {
    await deleteMaterial(m.id);
  }
  const tx = db.transaction(['exams', 'chat_messages'], 'readwrite');
  await tx.objectStore('exams').delete(examId);
  const chatKeys = await tx.objectStore('chat_messages').index('by-exam').getAllKeys(examId);
  for (const key of chatKeys) {
    await tx.objectStore('chat_messages').delete(key);
  }
  await tx.done;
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

  const tx = db.transaction(['materials', 'card_state'], 'readwrite');
  await tx.objectStore('materials').put(material);

  for (const card of material.flashcards) {
    await tx.objectStore('card_state').put({
      card_id: card.id,
      material_id: material.id,
      itemType: 'flashcard',
      difficulty: null,
      nextReview: Date.now(),
      reviewCount: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
    });
  }
  for (const oq of material.oralQuestions || []) {
    await tx.objectStore('card_state').put({
      card_id: oq.id,
      material_id: material.id,
      itemType: 'oral',
      difficulty: null,
      nextReview: Date.now(),
      reviewCount: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
    });
  }
  await tx.done;
}

export async function updateMaterial(material: Material): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['materials', 'card_state'], 'readwrite');
  await tx.objectStore('materials').put(material);

  // Assicura stati SM-2 anche per eventuali nuove domande orali generate on-demand
  const stateStore = tx.objectStore('card_state');
  for (const oq of material.oralQuestions || []) {
    const existing = await stateStore.get(oq.id);
    if (!existing) {
      await stateStore.put({
        card_id: oq.id,
        material_id: material.id,
        itemType: 'oral',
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

// Creazione / modifica manuale flashcard
export async function saveManualCard(materialId: string, card: Flashcard): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['materials', 'card_state'], 'readwrite');

  const material = await tx.objectStore('materials').get(materialId);
  if (material) {
    const cardIndex = material.flashcards.findIndex((f) => f.id === card.id);
    if (cardIndex >= 0) {
      material.flashcards[cardIndex] = card;
    } else {
      material.flashcards.push(card);
    }
    await tx.objectStore('materials').put(material);

    const stateStore = tx.objectStore('card_state');
    const existingState = await stateStore.get(card.id);
    if (!existingState) {
      await stateStore.put({
        card_id: card.id,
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
            color: 'emerald',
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

export async function clearAllData(): Promise<void> {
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
  await tx.done;

  localStorage.removeItem(STATS_KEY);
}
