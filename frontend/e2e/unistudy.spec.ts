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
    '\\section{Ricorrenze e MergeSort}',
    'La ricorrenza $T(n) = 2T(n/2) + \\Theta(n)$ ha costo $\\mathcal{O}(n \\log n)$.',
    '\\end{document}',
  ].join('\n'),
  'utf-8'
);

const SAMPLE_MD_BUFFER = Buffer.from(
  [
    '# Appunti Algoritmi Avanzati',
    '',
    '## Invariante di Ciclo',
    'Complesso temporale $\\mathcal{O}(n \\log n)$ garantito.',
  ].join('\n'),
  'utf-8'
);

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
      // Verifica nodi foglia testuali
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
  test(`Flusso completo v2.1 (${vp.name} ${vp.width}x${vp.height})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await setupMockApi(page);
    page.on('dialog', (dialog) => dialog.accept());

    // 1. Onboarding ("Come ti chiami?")
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Come ti chiami?' })).toBeVisible();
    await assertCleanLayout(page, '01-onboarding', vp.name);

    await page.fill('#onboarding-name', 'Marco');
    await page.getByRole('button', { name: 'Continua' }).click();

    // 2. Wizard Step 1 — Filtro 1° Anno Comune da IE227.pdf
    await expect(page.getByText('Ciao Marco, quale esame prepari?')).toBeVisible();
    const firstYearFilter = page.getByRole('button', { name: '1° Anno Comune', exact: true });
    await expect(firstYearFilter).toBeVisible();
    await firstYearFilter.click();

    await expect(page.getByText('Automazione', { exact: true })).toBeVisible();
    await expect(page.getByText('Data Science', { exact: true })).toBeVisible();
    await expect(page.getByText('Lingua Inglese (IDO)', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /Design and Analysis of Algorithms/i }).click();
    await assertCleanLayout(page, '02-wizard-step1', vp.name);
    await page.getByRole('button', { name: 'Continua' }).click();

    // Wizard Step 2 — Calendario senza overflow mobile/desktop
    await expect(page.getByText(/Tra quanti giorni hai l’esame/i)).toBeVisible();
    await page.getByRole('button', { name: /Scegli dal calendario/i }).click();
    const writtenDateInput = page.locator('#wizard-written-date');
    await expect(writtenDateInput).toBeVisible();
    await writtenDateInput.fill('2026-07-15');
    await expect(writtenDateInput).toHaveValue('2026-07-15');
    await assertCleanLayout(page, '02b-wizard-calendar', vp.name);
    await page.getByRole('button', { name: 'Continua' }).click();

    // Wizard Step 3 — Rotellina Obiettivo Voto 18-30L
    await expect(page.getByText('Quale risultato punti a ottenere?')).toBeVisible();
    const plusGradeBtn = page.getByRole('button', { name: 'Aumenta voto' });
    await plusGradeBtn.click();
    await plusGradeBtn.click();
    await assertCleanLayout(page, '03-wizard-dial', vp.name);
    await page.getByRole('button', { name: /Conferma .* e continua/i }).click();

    // Wizard Step 4 — Multi-Upload & Anteprima KaTeX (zero LaTeX grezzo nel modale!)
    await expect(page.getByText('Carica i tuoi materiali')).toBeVisible();
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles([
      {
        name: 'equazioni_normali.tex',
        mimeType: 'text/x-tex',
        buffer: SAMPLE_TEX_BUFFER,
      },
      {
        name: 'appunti_algoritmi.md',
        mimeType: 'text/markdown',
        buffer: SAMPLE_MD_BUFFER,
      },
    ]);

    await expect(page.getByText('equazioni_normali.tex')).toBeVisible();
    await page.getByRole('button', { name: 'Anteprima' }).first().click();
    await expect(page.getByRole('button', { name: 'Genera lezione' })).toBeVisible();
    await assertKatexRenderedCleanly(page, 'preview-modal', '.fixed');
    await assertCleanLayout(page, '04-preview-modal', vp.name);
    await page.getByRole('button', { name: 'Genera lezione' }).click();

    await page.getByRole('button', { name: 'Genera bozza piano' }).click();

    // Wizard Step 5 — Calibrazione conoscenza
    await expect(page.getByText('Calibra la tua preparazione')).toBeVisible();
    await page.getByPlaceholder('Aggiungi un altro argomento...').fill('Teorema Master e Ricorrenze');
    await page.getByRole('button', { name: 'Aggiungi' }).click();
    const studiedCheckboxes = page.getByLabel('Già studiato');
    expect(await studiedCheckboxes.count()).toBeGreaterThanOrEqual(2);
    await studiedCheckboxes.nth(1).check();
    await assertCleanLayout(page, '05-wizard-calibration', vp.name);
    await page.getByRole('button', { name: 'Crea Percorso di Studio' }).click();

    // 3. Mappa a Livelli (`ExamPathView`) + Verifica clearance BottomNav
    await expect(page.getByText('Percorso di studio')).toBeVisible();
    await expect(page.getByTestId('path-node-0')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await assertCleanLayout(page, '06-level-map', vp.name);

    const continueBtn = page.getByRole('button', { name: 'Continua' });
    const navBox = await page.locator('nav.safe-bottom-nav').boundingBox();
    const continueBox = await continueBtn.boundingBox();
    if (navBox && continueBox) {
      expect(continueBox.y + continueBox.height).toBeLessThanOrEqual(navBox.y + 4);
    }

    // Entra nella prima unità
    await continueBtn.click();
    const prepareBtn = page.getByRole('button', { name: 'Genera Schede, Quiz ed Esercizi' });
    if (await prepareBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await prepareBtn.click();
      await expect(prepareBtn).toBeHidden({ timeout: 15000 });
    }
    await assertCleanLayout(page, '07-unit-hub', vp.name);

    // 4. Generazione Unificata Lezione + Flashcard (single call) & zero punteggiatura orfana
    await page.getByRole('button', { name: /Lezione Guidata/i }).click();
    await page.getByRole('button', { name: /Genera Lezione Guidata/i }).click();
    await expect(page.getByText('Esempio Svolto / Dimostrazione Passo-Passo')).toBeVisible();
    await assertKatexRenderedCleanly(page, 'lesson-unified');

    // Nessun elemento testuale può contenere solo punteggiatura orfana subito dopo un blocco display math (.math-wrapper)
    const orphanPunctCount = await page.evaluate(() => {
      const wrappers = Array.from(document.querySelectorAll('main .math-wrapper'));
      return wrappers.filter((w) => {
        const next = w.nextElementSibling;
        return next ? /^[.,;:!?]+$/.test((next.textContent || '').trim()) : false;
      }).length;
    });
    expect(orphanPunctCount, 'Orphan punctuation right after display math').toBe(0);

    await expect(page.getByText(/flashcard pronte per il ripasso/i)).toBeVisible();
    await assertCleanLayout(page, '08-lesson-katex', vp.name, 'dark');

    // Verifica Tema Chiaro in Lezione
    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();
    await assertCleanLayout(page, '08-lesson-katex', vp.name, 'light');
    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();

    // 5. CRUD Flashcard dalla vista Flashcard ("Pratica ora")
    await page.getByRole('button', { name: 'Pratica ora' }).click();
    await assertKatexRenderedCleanly(page, 'flashcard-front');

    // Modifica scheda corrente inline
    await page.getByRole('button', { name: 'Modifica flashcard corrente' }).click();
    await page.getByPlaceholder('Domanda...').fill('Domanda modificata su $\\hat{\\beta}$');
    await page.getByRole('button', { name: 'Salva Modifiche' }).click();
    await expect(page.getByPlaceholder('Domanda...')).toBeHidden();
    await expect(page.locator('h3').getByText(/Domanda modificata su/i)).toBeVisible();

    // Genera altre flashcard on-demand
    const countBeforeExtra = await page.locator('main span:has-text("/")').first().textContent();
    await page.getByRole('button', { name: 'Genera altre Flashcard' }).click();
    await page.waitForTimeout(300);
    const countAfterExtra = await page.locator('main span:has-text("/")').first().textContent();
    expect(countAfterExtra).not.toEqual(countBeforeExtra);

    // Elimina la flashcard corrente
    await page.getByRole('button', { name: 'Elimina flashcard corrente' }).click();
    await page.waitForTimeout(250);
    await assertCleanLayout(page, '09-flashcards-crud', vp.name);

    await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> lesson
    await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> unit-hub

    // 6. Quiz Rapido + Completamento KaTeX
    await page.getByRole('button', { name: /Quiz Scelta Multipla/i }).click();
    await assertKatexRenderedCleanly(page, 'quiz-q1');
    await page.locator('main button:has-text("B")').first().click();
    await page.getByRole('button', { name: /Prossima Domanda/i }).click();
    for (let i = 0; i < 4; i++) {
      await page.locator('main button:has-text("A")').first().click();
      await page.getByRole('button', { name: /Prossima Domanda|Vedi Risultato/i }).click();
    }
    await expect(page.getByText('Il tuo punteggio')).toBeVisible();
    await page.getByRole('button', { name: 'Torna al Capitolo' }).click();

    await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> ExamPathView
    await page.getByTitle('Segna completato').first().click();
    await expect(page.getByText(/1 su \d+ unità completat/i)).toBeVisible();
    await assertCleanLayout(page, '06b-level-map-light', vp.name, 'dark');

    // 7. Verifica Impostazioni & Sincronizzazione Dispositivi PIN
    await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> HomeView
    await page.getByRole('button', { name: 'Apri impostazioni' }).click();
    await expect(page.getByText('Sincronizzazione Dispositivi')).toBeVisible();
    const pinBadge = page.getByTestId('sync-pin-display');
    await expect(pinBadge).toBeVisible();
    const pinText = (await pinBadge.textContent()) || '';
    expect(pinText.trim()).toMatch(/^UNI-\d{4}-[A-Z0-9]{2}$/);

    await page.getByRole('button', { name: 'Sincronizza ora' }).click();
    await expect(page.getByText('Stato sincronizzato con successo!')).toBeVisible();

    await page.fill('#link-sync-pin-input', 'UNI-CUSTOM-01');
    await page.getByRole('button', { name: 'Collega dispositivo' }).click();
    await expect(pinBadge).toHaveText('UNI-CUSTOM-01');
    await assertCleanLayout(page, '12-settings-sync', vp.name);
  });
}

test('Regressione: aggiunta nuova lezione preserva progressi e stati SM-2 (desktop 1440x900)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pushPayloads: Array<{ bytes: number; body: any }> = [];
  await setupMockApi(page);
  page.on('request', (req) => {
    if (req.url().includes('/api/sync/push') && req.method() === 'POST') {
      const raw = req.postData() || '';
      pushPayloads.push({
        bytes: Buffer.byteLength(raw, 'utf-8'),
        body: req.postDataJSON(),
      });
    }
  });
  page.on('dialog', (dialog) => dialog.accept());

  // 1. Onboarding + Creazione esame con 2 unità iniziali
  await page.goto('/');
  await page.fill('#onboarding-name', 'Marco');
  await page.getByRole('button', { name: 'Continua' }).click();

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
    {
      name: 'appunti_algoritmi.md',
      mimeType: 'text/markdown',
      buffer: SAMPLE_MD_BUFFER,
    },
  ]);
  await expect(page.getByText('equazioni_normali.tex')).toBeVisible();
  await page.getByRole('button', { name: 'Genera bozza piano' }).click();
  await expect(page.getByText('Calibra la tua preparazione')).toBeVisible();
  await page.getByRole('button', { name: 'Crea Percorso di Studio' }).click();

  await expect(page.getByTestId('path-node-0')).toBeVisible();
  await expect(page.getByTestId('path-node-1')).toBeVisible();
  const initialCount = await page.locator('[data-testid^="path-node-"]').count();
  expect(initialCount).toBeGreaterThanOrEqual(2);

  // 2. Completa l'Unità 1: prepara unità, valuta flashcard ('La so'), completa quiz, segna completata
  await page.getByTestId('path-node-0').click();
  const prepareBtn = page.getByRole('button', { name: 'Genera Schede, Quiz ed Esercizi' });
  if (await prepareBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
    await prepareBtn.click();
    await expect(prepareBtn).toBeHidden({ timeout: 15000 });
  }

  await page.getByRole('button', { name: /Flashcard Interattive/i }).click();
  await expect(page.getByText('Tocca per girare').first()).toBeVisible();
  await page.getByText('Tocca per girare').first().click();
  await page.getByRole('button', { name: /La so/i }).click();
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> StudyHub

  await page.getByRole('button', { name: /Quiz Scelta Multipla/i }).click();
  for (let i = 0; i < 5; i++) {
    await page.locator('main button:has-text("A")').first().click();
    await page.getByRole('button', { name: /Prossima Domanda|Vedi Risultato/i }).click();
  }
  await expect(page.getByText('Il tuo punteggio')).toBeVisible();
  await page.getByRole('button', { name: 'Torna al Capitolo' }).click();
  await page.getByRole('button', { name: 'Torna indietro' }).click(); // -> ExamPathView

  await page.getByTitle('Segna completato').first().click();
  await expect(page.getByText(new RegExp(`1 su ${initialCount} unità completate`))).toBeVisible();

  // 3. Aggiungi una nuova lezione tramite '+ Materiale' sullo stesso esame (ritorna fc_1/fc_2 collidenti)
  await page.getByRole('button', { name: 'Materiale', exact: true }).click();
  await page.getByRole('button', { name: 'Testo / Appunti', exact: true }).click();
  await page.fill('#material-title', 'Programmazione Dinamica Avanzata');
  await page.fill(
    '#material-body',
    'Definizione sottostruttura ottima e memoization per problemi su DAG con complessità $\\mathcal{O}(V + E)$.'
  );
  await page.getByRole('button', { name: 'Genera Lezione e Schede di Studio' }).click();

  // Dopo l'ingestione UploadView naviga su 'detail' (ExamPathView)
  // 4. Verifica conservazione progressi Unità 1 e append in coda della nuova unità
  await expect(page.getByText(new RegExp(`1 su ${initialCount + 1} unità completate`))).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByTestId(`path-node-${initialCount}`)).toBeVisible();

  await page.getByRole('main').getByRole('button', { name: 'Progressi', exact: true }).click();
  const unit1Card = page.locator('main div.rounded-2xl', { hasText: 'Unità 1 ·' }).first();
  await expect(unit1Card).toContainText('Completata');
  await expect(unit1Card).toContainText(/Padronanza:\s*[1-9]\d*%/);
  await expect(unit1Card).toContainText(/Quiz migliore:\s*[45]\/5/);

  const appendedCard = page
    .locator('main div.rounded-2xl', { hasText: `Unità ${initialCount + 1} ·` })
    .first();
  await expect(appendedCard).toContainText('Regressione Lineare e Complessità Asintotica');
  await expect(appendedCard).toContainText('In corso');

  // Attendi il debounce auto-sync (1200ms) e verifica payload leggero (< 950 KB, senza sourceText/blob/documents)
  await page.waitForTimeout(1600);
  expect(pushPayloads.length).toBeGreaterThan(0);
  const latestPush = pushPayloads[pushPayloads.length - 1];
  expect(latestPush.bytes).toBeLessThan(950 * 1024);
  expect(latestPush.body.state.documents).toBeUndefined();
  for (const mat of latestPush.body.state.materials || []) {
    expect(mat.sourceText || '').toBe('');
  }
});
