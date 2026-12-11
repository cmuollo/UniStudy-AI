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
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow, `Horizontal overflow on ${vpName}/${label} (${overflow}px)`).toBeLessThanOrEqual(2);

  await page.screenshot({
    path: path.join(process.cwd(), 'e2e', 'screenshots', `${themeName}-${vpName}-${label}.png`),
    fullPage: false,
  });
}

async function assertKatexRenderedCleanly(page: Page, screenName: string) {
  const katexCount = await page.locator('.katex').count();
  expect(katexCount, `Expected KaTeX nodes on ${screenName}`).toBeGreaterThan(0);

  const errorCount = await page.locator('.katex-error').count();
  expect(errorCount, `Unexpected .katex-error on ${screenName}`).toBe(0);

  // Controlla che nei paragrafi, titoli e contenitori testuali (esclusi pulsanti rapidi tastiera)
  // non compaiano sequenze LaTeX grezze non renderizzate.
  const leakedTokens = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('main h1, main h2, main h3, main p, main li'));
    const badPatterns = [/\\hat\{/, /\\frac\{/, /\\mathcal\{/, /\\beta/, /\\\(/, /\\\[/];
    const hits: string[] = [];
    for (const el of els) {
      // Rimuovi i nodi KaTeX interni (.katex-mathml/.katex-html) prima di controllare il testo puro
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.katex').forEach((k) => k.remove());
      const txt = clone.textContent || '';
      for (const p of badPatterns) {
        if (p.test(txt)) {
          hits.push(`${p.toString()} in "${txt.slice(0, 80)}"`);
        }
      }
    }
    return hits;
  });

  expect(leakedTokens, `Leaked raw LaTeX tokens on ${screenName}`).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test(`Flusso completo E2E (${vp.name} ${vp.width}x${vp.height})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await setupMockApi(page);

    // 1. Onboarding ("Come ti chiami?")
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Come ti chiami?' })).toBeVisible();
    await assertCleanLayout(page, '01-onboarding', vp.name);

    await page.fill('#onboarding-name', 'Marco');
    await page.getByRole('button', { name: 'Continua' }).click();

    // 2. Wizard Step 1 — Catalogo UNISA
    await expect(page.getByText('Ciao Marco, quale esame prepari?')).toBeVisible();
    await page.getByPlaceholder(/Cerca esame/i).fill('Algorithms');
    const firstCourseBtn = page.locator('button:has-text("CFU")').first();
    await expect(firstCourseBtn).toBeVisible();
    await firstCourseBtn.click();
    await assertCleanLayout(page, '02-wizard-step1', vp.name);
    await page.getByRole('button', { name: 'Continua' }).click();

    // Wizard Step 2 — Scadenza
    await expect(page.getByText(/Tra quanti giorni hai l’esame/i)).toBeVisible();
    await page.getByRole('button', { name: /Prossimi 10 giorni/i }).click();
    await page.getByRole('button', { name: 'Continua' }).click();

    // Wizard Step 3 — Rotellina Obiettivo Voto 18-30L
    await expect(page.getByText('Quale risultato punti a ottenere?')).toBeVisible();
    const plusGradeBtn = page.getByRole('button', { name: 'Aumenta voto' });
    await plusGradeBtn.click();
    await plusGradeBtn.click();
    await assertCleanLayout(page, '03-wizard-dial', vp.name);
    await page.getByRole('button', { name: /Conferma .* e continua/i }).click();

    // Wizard Step 4 — Multi-Upload (.tex + .md) & Anteprima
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
    await expect(page.getByText('appunti_algoritmi.md')).toBeVisible();

    // Apri modal di anteprima sul primo file e conferma una lezione specifica
    await page.getByRole('button', { name: 'Anteprima' }).first().click();
    await expect(page.getByRole('button', { name: 'Genera lezione' })).toBeVisible();
    await assertCleanLayout(page, '04-preview-modal', vp.name);
    await page.getByRole('button', { name: 'Genera lezione' }).click();

    await page.getByRole('button', { name: 'Genera bozza piano' }).click();

    // Wizard Step 5 — Calibrazione conoscenza e già studiato
    await expect(page.getByText('Calibra la tua preparazione')).toBeVisible();
    await page.getByPlaceholder('Aggiungi un altro argomento...').fill('Teorema Master e Ricorrenze');
    await page.getByRole('button', { name: 'Aggiungi' }).click();
    const studiedCheckboxes = page.getByLabel('Già studiato');
    const cbCount = await studiedCheckboxes.count();
    expect(cbCount).toBeGreaterThanOrEqual(2);
    await studiedCheckboxes.nth(1).check();
    await assertCleanLayout(page, '05-wizard-calibration', vp.name);
    await page.getByRole('button', { name: 'Crea Percorso di Studio' }).click();

    // 3. Mappa a Livelli (`ExamPathView`)
    await expect(page.getByText('Percorso di studio')).toBeVisible();
    await expect(page.getByText(/Preparazione al/i)).toBeVisible();
    await expect(page.getByTestId('path-node-0')).toBeVisible();
    await assertCleanLayout(page, '06-level-map', vp.name);

    // Entra nella prima unità tramite Continua
    await page.getByRole('button', { name: 'Continua' }).click();

    // StudyHubView: se è un'unità pianificata senza contenuti ancora generati, genera i contenuti
    const prepareBtn = page.getByRole('button', { name: 'Genera Schede, Quiz ed Esercizi' });
    if (await prepareBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await prepareBtn.click();
      await expect(prepareBtn).toBeHidden({ timeout: 15000 });
    }
    await assertKatexRenderedCleanly(page, 'unit-hub-summary');
    await assertCleanLayout(page, '07-unit-hub', vp.name);

    // 4a. Gate KaTeX — Lezione Guidata (Dark + Light)
    await page.getByRole('button', { name: /Lezione Guidata/i }).click();
    const genLessonBtn = page.getByRole('button', { name: /Genera Lezione Guidata/i });
    await genLessonBtn.click();
    await expect(page.getByText('Esempio Svolto / Dimostrazione Passo-Passo')).toBeVisible();
    await assertKatexRenderedCleanly(page, 'lesson-dark');
    await assertCleanLayout(page, '08-lesson-katex', vp.name, 'dark');
    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();
    await assertKatexRenderedCleanly(page, 'lesson-light');
    await assertCleanLayout(page, '08-lesson-katex', vp.name, 'light');
    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();
    await page.getByRole('button', { name: 'Torna indietro' }).click();

    // 4b. Gate KaTeX + Errore tracciato — Quiz Scelta Multipla
    await page.getByRole('button', { name: /Quiz Scelta Multipla/i }).click();
    await assertKatexRenderedCleanly(page, 'quiz-q1');
    await assertCleanLayout(page, '09-quiz-katex', vp.name);
    // Risposta errata intenzionale alla domanda 1 (opzione index 1 -> B) per verificare error tracking
    await page.locator('main button:has-text("B")').first().click();
    await expect(page.getByText('Spiegazione UniStudy')).toBeVisible();
    await assertKatexRenderedCleanly(page, 'quiz-explanation');
    await page.getByRole('button', { name: /Prossima Domanda/i }).click();
    for (let i = 0; i < 4; i++) {
      await page.locator('main button:has-text("A")').first().click();
      const nextOrFinish = page.getByRole('button', {
        name: /Prossima Domanda|Vedi Risultato/i,
      });
      await nextOrFinish.click();
    }
    await expect(page.getByText('Il tuo punteggio')).toBeVisible();
    await page.getByRole('button', { name: 'Torna al Capitolo' }).click();

    // 4c. Gate KaTeX — Completamento
    await page.getByRole('button', { name: /Completamento/i }).click();
    await assertKatexRenderedCleanly(page, 'cloze');
    await page.locator('main input[type="text"]').fill('(X^T X)^{-1} X^T y');
    await page.getByRole('button', { name: 'Verifica Risposta' }).click();
    await assertKatexRenderedCleanly(page, 'cloze-checked');
    await page.getByRole('button', { name: 'Torna indietro' }).click();

    // 4d. Gate KaTeX — Flashcard
    await page.getByRole('button', { name: /Flashcard Interattive/i }).click();
    await assertKatexRenderedCleanly(page, 'flashcard-front');
    await page.getByText(/Tocca per girare/i).first().click();
    await assertKatexRenderedCleanly(page, 'flashcard-back');
    await page.getByRole('button', { name: /La so/i }).click();
    await page.getByRole('button', { name: 'Torna indietro' }).click();

    // Torna alla Mappa a Livelli
    await page.getByRole('button', { name: 'Torna indietro' }).click();
    await expect(page.getByTestId('path-node-0')).toBeVisible();

    // Segna completata la prima unità e controlla aggiornamento percentuale
    await page.getByTitle('Segna completato').first().click();
    await expect(page.getByText(/1 su \d+ unità completat/i)).toBeVisible();
    await assertCleanLayout(page, '06b-level-map-completed', vp.name, 'dark');

    // Passa a Light Mode e cattura Level Map & Progressi in tema chiaro
    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();
    await assertCleanLayout(page, '06b-level-map-completed', vp.name, 'light');

    // Apri Tab Progressi dell'esame e verifica errori tracciati (> 0)
    await page.getByRole('button', { name: 'Progressi' }).first().click();
    await expect(page.getByText('Errori tracciati')).toBeVisible();
    await assertCleanLayout(page, '10-exam-progress', vp.name, 'light');
    await page.getByRole('button', { name: 'Cambia tema chiaro/scuro' }).click();
    await assertCleanLayout(page, '10-exam-progress', vp.name, 'dark');

    // Torna su Modifica Esame e salva preservando unità completata
    await page.getByRole('button', { name: 'Modifica' }).click();
    await expect(page.getByRole('button', { name: /Salva e Rigenera Piano/i })).toBeVisible();
    await assertCleanLayout(page, '11-exam-edit', vp.name, 'dark');
    await page.getByRole('button', { name: /Salva e Rigenera Piano/i }).click();

    await expect(page.getByText(/1 su \d+ unità completat/i)).toBeVisible();
  });
}
