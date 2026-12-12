import { expect, Page, test } from '@playwright/test';
import path from 'node:path';
import { setupMockApi } from './fixtures/mockApi';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

const SAMPLE_TEX_BUFFER = Buffer.from(
  [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\section{Stimatore OLS e Equazioni Normali}',
    'Lo stimatore ai minimi quadrati vale $\\hat{\\beta} = (X^T X)^{-1} X^T y$.',
    '\\end{document}',
  ].join('\n'),
  'utf-8'
);

/**
 * Genera un PDF 1.4 valido con N pagine testuali per testare realmente pdfjs-dist,
 * il filtro pagine preliminari/bibliografia e la suddivisione automatica in blocchi da 10 pagine.
 */
function createSyntheticPdfBuffer(pageLinesList: string[][]): Buffer {
  const objects: string[] = [];
  const totalPages = pageLinesList.length;

  // Obj 1: Catalog, Obj 2: Pages, Obj 3: Helvetica Font
  const pageObjStart = 4;
  const kidsRefs = pageLinesList
    .map((_, i) => `${pageObjStart + i * 2} 0 R`)
    .join(' ');

  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${kidsRefs}] /Count ${totalPages} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  const escapePdfStr = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  for (let i = 0; i < totalPages; i++) {
    const pageObjNum = pageObjStart + i * 2;
    const contentObjNum = pageObjNum + 1;
    const lines = pageLinesList[i];
    const streamOps = ['BT', '/F1 12 Tf', '50 760 Td', '16 TL'];
    lines.forEach((line, idx) => {
      const prefix = idx === 0 ? '' : 'T* ';
      streamOps.push(`${prefix}(${escapePdfStr(line)}) Tj`);
    });
    streamOps.push('ET');
    const streamBody = streamOps.join('\n');

    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>`
    );
    objects.push(`<< /Length ${Buffer.byteLength(streamBody, 'utf-8')} >>\nstream\n${streamBody}\nendstream`);
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'utf-8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf-8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf-8');
}

const SYNTHETIC_28_PAGE_BOOK = createSyntheticPdfBuffer([
  ['Copertina'],
  [
    'Indice Generale',
    'Capitolo 1 .......... 4',
    'Capitolo 2 .......... 14',
    'Capitolo 3 .......... 20',
  ],
  ['Prefazione'],
  ...Array.from({ length: 24 }, (_, idx) => {
    const pNum = idx + 4;
    return [
      `Sezione di Studio Pagina ${pNum}`,
      `Analisi asintotica e stimatore ai minimi quadrati ordinari con proiezione ortogonale su matrici a rango pieno pagina ${pNum}.`,
      `Sotto ipotesi di Gauss-Markov lo stimatore OLS e lineare e non distorto con varianza minima tra tutti gli stimatori.`,
    ];
  }),
  ['Bibliografia', '[1] Cormen T. Introduction to Algorithms MIT Press.'],
]);

async function assertCleanLayout(page: Page, label: string, vpName: string, themeName = 'dark') {
  await page.waitForTimeout(150);
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth - document.documentElement.clientWidth;
  });
  expect(overflow, `Horizontal overflow on ${vpName}/${label} (${overflow}px)`).toBeLessThanOrEqual(0);

  await page.screenshot({
    path: path.join(process.cwd(), 'e2e', 'screenshots', `${themeName}-${vpName}-${label}.png`),
    fullPage: false,
  });
}

async function assertKatexRenderedCleanly(page: Page, screenName: string, rootSelector = 'main') {
  const scope = page.locator(rootSelector);
  const katexCount = await scope.locator('.katex').count();
  expect(katexCount, `Expected KaTeX nodes on ${screenName}`).toBeGreaterThan(0);

  const errorCount = await scope.locator('.katex-error').count();
  expect(errorCount, `Unexpected .katex-error on ${screenName}`).toBe(0);

  const leakedTokens = await page.evaluate((sel) => {
    const root = document.querySelector(sel) || document;
    const els = Array.from(root.querySelectorAll('h1, h2, h3, p, li, span, div'));
    const badPatterns = [/\\hat\{/, /\\frac\{/, /\\mathcal\{/, /\\beta/, /\\\(/, /\\\[/];
    const hits: string[] = [];
    for (const el of els) {
      if (el.closest('button.chip-math') || el.closest('.katex')) continue;
      const ownText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent || '')
        .join(' ')
        .trim();
      if (!ownText) continue;
      for (const p of badPatterns) {
        if (p.test(ownText)) {
          hits.push(`${p.toString()} in "${ownText.slice(0, 80)}"`);
        }
      }
    }
    return hits;
  }, rootSelector);

  expect(leakedTokens, `Leaked raw LaTeX tokens on ${screenName}`).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test(`Flusso completo v3 Supabase + Libri 10p + Quiz adattivo (${vp.name} ${vp.width}x${vp.height})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const tracker = await setupMockApi(page);
    page.on('dialog', (dialog) => dialog.accept());

    // 1. Autenticazione Supabase: Password dimenticata + Signup + Login
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Bentornato' })).toBeVisible();
    await assertCleanLayout(page, 'v3-01-auth-login', vp.name);

    await page.getByRole('button', { name: 'Password dimenticata?' }).click();
    await expect(page.getByRole('heading', { name: 'Recupera password' })).toBeVisible();
    await page.fill('#auth-email', 'marco@unisa.it');
    await page.getByRole('button', { name: 'Invia link di recupero' }).click();
    await expect(page.getByText(/inviato un’email con il link/i)).toBeVisible();
    await page.getByRole('button', { name: 'Torna ad Accedi' }).click();

    await page.getByRole('button', { name: 'Registrati' }).click();
    await expect(page.getByRole('heading', { name: 'Crea il tuo account' })).toBeVisible();
    await page.fill('#auth-name', 'Marco');
    await page.fill('#auth-email', 'marco@unisa.it');
    await page.fill('#auth-password', 'password123');
    await page.getByRole('button', { name: 'Crea account' }).click();

    // 2. Wizard creazione esame (senza esami atterra sul Wizard)
    await expect(page.getByText('Ciao Marco, quale esame prepari?')).toBeVisible();
    await page.getByRole('button', { name: '1° Anno Comune', exact: true }).click();
    await page.getByRole('button', { name: /Design and Analysis of Algorithms/i }).click();
    await page.getByRole('button', { name: 'Continua' }).click();

    await page.getByRole('button', { name: /Tra 3 giorni/i }).click();
    await page.getByRole('button', { name: 'Continua' }).click();
    await page.getByRole('button', { name: /Conferma .* e continua/i }).click();

    await page.locator('input[type="file"]').setInputFiles([
      {
        name: 'equazioni_normali.tex',
        mimeType: 'text/x-tex',
        buffer: SAMPLE_TEX_BUFFER,
      },
    ]);
    await expect(page.getByText('equazioni_normali.tex')).toBeVisible();
    await page.getByRole('button', { name: 'Genera bozza piano' }).click();
    await expect(page.getByText('Calibra la tua preparazione')).toBeVisible();
    await page.getByRole('button', { name: 'Crea Percorso di Studio' }).click();

    // Verifica persistenza reale dopo Logout + Login in Impostazioni
    await expect(page.getByTestId('path-node-0')).toBeVisible();
    await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> home
    await page.getByRole('button', { name: 'Apri impostazioni' }).click();
    await expect(page.getByTestId('auth-user-email')).toHaveText('marco@unisa.it');
    await page.getByRole('button', { name: 'Esci' }).click();

    await expect(page.getByRole('heading', { name: 'Bentornato' })).toBeVisible();
    await page.fill('#auth-email', 'marco@unisa.it');
    await page.fill('#auth-password', 'password123');
    await page.getByRole('button', { name: 'Accedi' }).click();
    await expect(page.getByText('Design and Analysis of Algorithms').first()).toBeVisible();

    // 3. Importazione automatica libro lungo (28 pagine -> filtra frontespizio/indice/bibliografia -> 3 livelli da 10p in batch!)
    await page.getByRole('navigation').getByRole('button', { name: 'Carica' }).click();
    await page.locator('input[type="file"]').setInputFiles([
      {
        name: 'algoritmi_e_modelli.pdf',
        mimeType: 'application/pdf',
        buffer: SYNTHETIC_28_PAGE_BOOK,
      },
    ]);

    const batchPathBtn = page.getByRole('button', {
      name: 'Crea tutto il percorso (blocchi da 10 pagine)',
    });
    await expect(batchPathBtn).toBeVisible({ timeout: 20000 });
    await assertCleanLayout(page, 'v3-02-book-preview-modal', vp.name);

    const ingestBeforeImport = tracker.ingestCalls;
    await batchPathBtn.click();

    // Deve creare i livelli in batch su Supabase SENZA chiamare l'AI all'import
    await expect(page.getByTestId('path-node-3')).toBeVisible({ timeout: 15000 });
    expect(tracker.batchUnitInserts).toBeGreaterThanOrEqual(1);
    expect(tracker.ingestCalls).toBe(ingestBeforeImport);

    // Controlla layout Mappa a Livelli su dark e light + zero overlap con BottomNav
    await assertCleanLayout(page, 'v3-03-level-map', vp.name, 'dark');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(200);
    const continueBtn = page.getByRole('button', { name: 'Continua' });
    const navBox = await page.locator('nav.safe-bottom-nav').boundingBox();
    const continueBox = await continueBtn.boundingBox();
    if (navBox && continueBox) {
      expect(continueBox.y + continueBox.height).toBeLessThanOrEqual(navBox.y + 4);
    }

    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();
    await assertCleanLayout(page, 'v3-03-level-map', vp.name, 'light');
    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();

    // 4. Generazione Unica per Livello ("Genera Lezione e Materiali") & Verifica assenza Cloze
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId('path-node-0').click();
    await expect(page.getByText('Completamento')).toHaveCount(0);

    const unifyBtn = page.getByRole('button', { name: 'Genera Lezione e Materiali' });
    await expect(unifyBtn).toBeVisible();
    await assertCleanLayout(page, 'v3-04-unit-ungenerated', vp.name);
    await unifyBtn.click();

    // Subito disponibili tutti gli strumenti (Lezione Pronta, Flashcard, Quiz 8 domande, Orale), zero Cloze
    await expect(page.getByRole('button', { name: /Lezione Guidata/i })).toBeVisible();
    await expect(page.getByText('8 domande · Difficoltà adattiva')).toBeVisible();
    await expect(page.getByText('Completamento')).toHaveCount(0);
    await assertCleanLayout(page, 'v3-05-unit-hub-ready', vp.name);

    // Verifica Lezione Guidata KaTeX pulito
    await page.getByRole('button', { name: /Lezione Guidata/i }).click();
    await expect(page.getByText('Esempio Svolto / Dimostrazione Passo-Passo')).toBeVisible();
    await assertKatexRenderedCleanly(page, 'lesson-unified');
    await assertCleanLayout(page, 'v3-06-lesson-katex', vp.name);
    await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> unit-hub

    // 5. Quiz 8-10 domande + Selettore Difficoltà "Avanzato" + "Genera nuove domande"
    await page.getByRole('button', { name: /Quiz Scelta Multipla/i }).click();
    await expect(page.getByText('Domanda 1 di 8')).toBeVisible();
    await assertKatexRenderedCleanly(page, 'quiz-base-q1');

    const firstQuestionBeforeRegen = await page.locator('main h3').first().textContent();
    await page.getByRole('button', { name: 'Avanzato', exact: true }).click();
    await page.getByRole('button', { name: 'Genera nuove domande' }).click();
    await expect(page.getByText(/\[Avanzato #1\]/i)).toBeVisible({ timeout: 10000 });
    expect(tracker.quizRegenCalls).toBe(1);
    const firstQuestionAfterRegen = await page.locator('main h3').first().textContent();
    expect(firstQuestionAfterRegen).not.toEqual(firstQuestionBeforeRegen);
    await assertCleanLayout(page, 'v3-07-quiz-advanced', vp.name);

    for (let i = 0; i < 8; i++) {
      await page.getByTestId('quiz-option-0').click();
      await page.getByRole('button', { name: /Prossima Domanda|Vedi Risultato/i }).click();
    }
    await expect(page.getByText('Il tuo punteggio')).toBeVisible();
    await expect(page.getByText('8 / 8')).toBeVisible();
    await assertCleanLayout(page, 'v3-08-quiz-result', vp.name);
  });
}
