import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import { inferHandwrittenTopicTitles } from './api';
import {
  DocumentSection,
  InspectFileResult,
  SourceCategory,
  StoredDocument,
} from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const CHARS_PER_PAGE = 2500;
const MIN_UNIT_PAGES = 4;
const TARGET_UNIT_PAGES = 7;
const MAX_UNIT_PAGES = 10;
const HANDWRITTEN_BLOCK_PAGES = 6;
const SLIDES_CHUNK_PAGES = 8;
const TEXT_CHUNK_CHARS = 12000;
const VISION_MAX_BYTES = 480 * 1024;
const TITLE_SAMPLE_MAX_BYTES = 145 * 1024;

const JUNK_TITLE_RE =
  /^(?:copertina|cover|frontespizio|title\s*page|pagina\s*del\s*titolo|indice(?:\s+generale|\s+analitico)?|sommario|table\s+of\s+contents|contents|prefazione|preface|foreword|introduzione\s+editoriale|nota\s+dell['’]?autore|ringraziamenti|acknowledg[e]?ments|dedica|dedication|bibliografia|riferimenti(?:\s+bibliografici)?|references|works\s+cited|colophon|errata)$/i;

function isJunkTitle(title: string): boolean {
  const cleaned = title
    .replace(/^[\d.\s\-–—]+/, '')
    .replace(/[:.\-–—\s]+$/, '')
    .trim();
  if (!cleaned) return true;
  return JUNK_TITLE_RE.test(cleaned);
}

function isJunkPageText(raw: string): boolean {
  const compact = raw.replace(/\s+/g, '');
  if (compact.length < 55) return true;
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const dottedTocLines = lines.filter((l) => /\.{4,}\s*\d+$/.test(l)).length;
  if (dottedTocLines >= 3) return true;
  const firstLine = (lines[0] || '').trim();
  if (isJunkTitle(firstLine) && compact.length < 900) return true;
  return false;
}

const CHAPTER_HEADING_RE =
  /^(?:Capitolo|Chapter|Sezione|Section|Parte|Part|Lezione|Modulo|Unit[àa])\s+[\dIVX]+[\s:.\-–—].*|^\d+(?:\.\d+)?\s+[A-ZÀ-Ü][^\n]{3,80}$/i;

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'];
const TEXT_EXTENSIONS = ['tex', 'md', 'txt', 'docx'];

const pdfProxyCache = new WeakMap<Blob, Promise<pdfjsLib.PDFDocumentProxy>>();

async function getCachedPdfDocument(blob: Blob): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = pdfProxyCache.get(blob);
  if (existing) return existing;

  const promise = (async () => {
    const buffer = await blob.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    return loadingTask.promise;
  })();

  pdfProxyCache.set(blob, promise);
  promise.catch(() => {
    pdfProxyCache.delete(blob);
  });
  return promise;
}

export function detectFileType(filename: string): StoredDocument['fileType'] | null {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'tex') return 'tex';
  if (ext === 'docx') return 'docx';
  if (ext === 'md') return 'md';
  if (ext === 'txt') return 'txt';
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  return null;
}

export function supportsClientParsing(filename: string): boolean {
  return detectFileType(filename) !== null;
}

function extractBracedArg(text: string, startIdx: number): [string, number] {
  if (startIdx >= text.length || text[startIdx] !== '{') return ['', startIdx];
  let depth = 0;
  let out = '';
  let i = startIdx;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      out += text.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === '{') {
      if (depth > 0) out += ch;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return [out, i + 1];
      out += ch;
    } else {
      out += ch;
    }
    i++;
  }
  return [out, text.length];
}

function replaceMacroWithArg(text: string, macro: string, prefix = '', suffix = ''): string {
  const regex = new RegExp(`\\\\${macro}\\*?\\s*\\{`, 'g');
  let out = '';
  let pos = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index < pos) continue;
    out += text.slice(pos, match.index);
    const braceIdx = match.index + match[0].length - 1;
    const [inner, endIdx] = extractBracedArg(text, braceIdx);
    out += `${prefix}${inner.trim()}${suffix}`;
    pos = endIdx;
  }
  out += text.slice(pos);
  return out;
}

function stripMacroCompletely(text: string, macro: string): string {
  const regex = new RegExp(`\\\\${macro}\\*?\\s*\\{`, 'g');
  let out = '';
  let pos = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index < pos) continue;
    out += text.slice(pos, match.index);
    const braceIdx = match.index + match[0].length - 1;
    const [, endIdx] = extractBracedArg(text, braceIdx);
    pos = endIdx;
  }
  out += text.slice(pos);
  return out;
}

export function cleanLatexText(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const docMatch = text.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  if (docMatch) {
    text = docMatch[1];
  } else {
    text = text.replace(
      /^\s*\\(?:documentclass|usepackage|usetikzlibrary|geometry|hypersetup|bibliographystyle|newtheorem|theoremstyle|DeclareMathOperator|newcommand|renewcommand|author|date|title)(?:\[[^\]]*\])?\{[^\n]*\}\s*$/gm,
      ''
    );
  }

  const codeBlocks: string[] = [];
  text = text.replace(
    /\\begin\{(lstlisting|verbatim|minted|algorithmic)\*?\}(?:\[[^\]]*\])?(?:\{[^}]*\})?([\s\S]*?)\\end\{\1\*?\}/gi,
    (_m, envName: string, body: string) => {
      const cleanedBody = body.replace(/^\n+|\n+$/g, '');
      const lang = envName.toLowerCase() === 'algorithmic' ? 'text' : '';
      const idx = codeBlocks.length;
      codeBlocks.push(`\n\`\`\`${lang}\n${cleanedBody}\n\`\`\`\n`);
      return `@@CODE_BLOCK_${idx}@@`;
    }
  );

  // Rimuovi commenti LaTeX (%) non escaped
  text = text.replace(/(^|[^\\])%[^\n]*/g, '$1');

  // Normalizza delimitatori KaTeX
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`);
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);

  for (const env of ['equation', 'align', 'gather', 'multline', 'eqnarray', 'flalign']) {
    const envRe = new RegExp(`\\\\begin\\{${env}\\*?\\}([\\s\\S]*?)\\\\end\\{${env}\\*?\\}`, 'g');
    text = text.replace(envRe, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`);
  }

  const envLabels: Record<string, string> = {
    theorem: 'Teorema',
    teorema: 'Teorema',
    lemma: 'Lemma',
    proposition: 'Proposizione',
    proposizione: 'Proposizione',
    corollary: 'Corollario',
    corollario: 'Corollario',
    definition: 'Definizione',
    definizione: 'Definizione',
    proof: 'Dimostrazione',
    dimostrazione: 'Dimostrazione',
    example: 'Esempio',
    esempio: 'Esempio',
    remark: 'Osservazione',
    osservazione: 'Osservazione',
  };

  for (const [envKey, label] of Object.entries(envLabels)) {
    const openRe = new RegExp(`\\\\begin\\{${envKey}\\}(?:\\[([^\\]]*)\\])?`, 'gi');
    const closeRe = new RegExp(`\\\\end\\{${envKey}\\}`, 'gi');
    text = text.replace(openRe, (_m, opt?: string) =>
      `\n**${label}${opt ? ` (${opt})` : ''}:**\n`
    );
    text = text.replace(closeRe, '\n');
  }

  text = replaceMacroWithArg(text, 'part', '\n# ', '\n');
  text = replaceMacroWithArg(text, 'chapter', '\n# ', '\n');
  text = replaceMacroWithArg(text, 'section', '\n## ', '\n');
  text = replaceMacroWithArg(text, 'subsection', '\n### ', '\n');
  text = replaceMacroWithArg(text, 'subsubsection', '\n#### ', '\n');
  text = replaceMacroWithArg(text, 'paragraph', '\n**', '** ');

  text = replaceMacroWithArg(text, 'textbf', '**', '**');
  text = replaceMacroWithArg(text, 'emph', '*', '*');
  text = replaceMacroWithArg(text, 'textit', '*', '*');
  text = replaceMacroWithArg(text, 'texttt', '`', '`');
  text = replaceMacroWithArg(text, 'underline', '', '');
  text = replaceMacroWithArg(text, 'caption', '\n*Didascalia:* ', '\n');

  text = text.replace(/\\begin\{(?:itemize|enumerate|description)\}(?:\[[^\]]*\])?/g, '\n');
  text = text.replace(/\\end\{(?:itemize|enumerate|description)\}/g, '\n');
  text = text.replace(/\\item(?:\[([^\]]*)\])?\s*/g, (_m, opt?: string) =>
    opt ? `\n- **${opt}:** ` : '\n- '
  );

  text = text.replace(
    /\\begin\{(?:figure|table|center|minipage|frame|block)\}(?:\[[^\]]*\])?(?:\{[^}]*\})?/g,
    '\n'
  );
  text = text.replace(/\\end\{(?:figure|table|center|minipage|frame|block)\}/g, '\n');

  for (const drop of [
    'label',
    'cite',
    'citep',
    'citet',
    'ref',
    'eqref',
    'pageref',
    'vspace',
    'hspace',
    'bibliography',
    'includegraphics',
  ]) {
    text = stripMacroCompletely(text, drop);
  }

  text = text.replace(
    /\\(?:centering|raggedright|raggedleft|newpage|clearpage|cleardoublepage|maketitle|tableofcontents|listoffigures|noindent|smallskip|medskip|bigskip|hline|toprule|midrule|bottomrule)\b/g,
    ''
  );

  codeBlocks.forEach((blk, idx) => {
    text = text.replace(`@@CODE_BLOCK_${idx}@@`, blk);
  });

  return text.replace(/\n{3,}/g, '\n\n').trim();
}

export function cleanMarkdownText(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const fenced: string[] = [];
  text = text.replace(/```[\s\S]*?```/g, (m) => {
    const idx = fenced.length;
    fenced.push(m);
    return `@@MD_CODE_${idx}@@`;
  });

  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`);
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);

  fenced.forEach((blk, idx) => {
    text = text.replace(`@@MD_CODE_${idx}@@`, blk);
  });
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function cleanPlainText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface TextSliceSection extends DocumentSection {
  _startChar: number;
  _endChar: number;
}

function buildMatchedSections(
  rawLen: number,
  matches: { index: number; title: string }[]
): TextSliceSection[] {
  const sections: TextSliceSection[] = [];
  if (matches[0].index > 300) {
    const endChar = matches[0].index;
    sections.push({
      id: 'sec_0',
      title: 'Introduzione / Premessa',
      startPage: 1,
      endPage: Math.max(1, Math.ceil(endChar / CHARS_PER_PAGE)),
      charCount: endChar,
      _startChar: 0,
      _endChar: endChar,
    });
  }
  for (let i = 0; i < matches.length; i++) {
    const startChar = matches[i].index;
    const endChar = i + 1 < matches.length ? matches[i + 1].index : rawLen;
    const startPage = Math.max(1, Math.floor(startChar / CHARS_PER_PAGE) + 1);
    const endPage = Math.max(startPage, Math.ceil(endChar / CHARS_PER_PAGE));
    sections.push({
      id: `sec_${i + 1}`,
      title: matches[i].title,
      startPage,
      endPage,
      charCount: endChar - startChar,
      _startChar: startChar,
      _endChar: endChar,
    });
  }
  return sections;
}

function splitTextSections(raw: string, ext: string): TextSliceSection[] {
  if (ext === 'tex') {
    const latexRe = /(^|\n)\s*\\(chapter|section)\*?\{([^\n{}]{1,100})\}/g;
    const latexMatches: { index: number; title: string }[] = [];
    let m: RegExpExecArray | null;
    while ((m = latexRe.exec(raw)) !== null) {
      latexMatches.push({ index: m.index, title: m[3].trim() });
    }
    if (latexMatches.length >= 2) {
      return buildMatchedSections(raw.length, latexMatches);
    }
  }

  if (ext === 'md' || ext === 'tex') {
    const mdRe = /(?:^|\n)(#{1,2})\s+([^\n]{2,100})/g;
    const mdMatches: { index: number; title: string }[] = [];
    let m: RegExpExecArray | null;
    while ((m = mdRe.exec(raw)) !== null) {
      mdMatches.push({ index: m.index, title: m[2].trim() });
    }
    if (mdMatches.length >= 2) {
      return buildMatchedSections(raw.length, mdMatches);
    }
  }

  if (ext === 'docx' || ext === 'txt') {
    const lineMatches: { index: number; title: string }[] = [];
    let offset = 0;
    const lines = raw.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length >= 4 && trimmed.length <= 95 && CHAPTER_HEADING_RE.test(trimmed)) {
        const lastIdx = lineMatches.length > 0 ? lineMatches[lineMatches.length - 1].index : -1000;
        if (offset - lastIdx >= 250) {
          lineMatches.push({ index: offset, title: trimmed });
        }
      }
      offset += line.length + 1;
    }
    if (lineMatches.length >= 2) {
      return buildMatchedSections(raw.length, lineMatches);
    }
  }

  if (raw.length > TEXT_CHUNK_CHARS) {
    const sections: TextSliceSection[] = [];
    let idx = 1;
    let start = 0;
    while (start < raw.length) {
      let end = Math.min(raw.length, start + TEXT_CHUNK_CHARS);
      if (end < raw.length) {
        const breakPos = raw.lastIndexOf('\n\n', end);
        if (breakPos > start + TEXT_CHUNK_CHARS * 0.6) {
          end = breakPos;
        }
      }
      const startPage = Math.max(1, Math.floor(start / CHARS_PER_PAGE) + 1);
      const endPage = Math.max(startPage, Math.ceil(end / CHARS_PER_PAGE));
      sections.push({
        id: `sec_${idx}`,
        title: `Sezione ${idx} (~pp. ${startPage}–${endPage})`,
        startPage,
        endPage,
        charCount: end - start,
        _startChar: start,
        _endChar: end,
      });
      start = end;
      idx++;
    }
    return sections;
  }

  const estPages = Math.max(1, Math.ceil(raw.length / CHARS_PER_PAGE));
  return [
    {
      id: 'sec_1',
      title: 'Documento completo',
      startPage: 1,
      endPage: estPages,
      charCount: raw.length,
      _startChar: 0,
      _endChar: raw.length,
    },
  ];
}

async function resolveOutlinePage(
  pdf: pdfjsLib.PDFDocumentProxy,
  dest: string | unknown[] | null
): Promise<number | null> {
  try {
    if (!dest) return null;
    const resolved = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const ref = resolved[0] as Parameters<pdfjsLib.PDFDocumentProxy['getPageIndex']>[0];
    const pageIndex = await pdf.getPageIndex(ref);
    return pageIndex + 1;
  } catch {
    return null;
  }
}

async function flattenOutline(
  pdf: pdfjsLib.PDFDocumentProxy,
  items: Awaited<ReturnType<pdfjsLib.PDFDocumentProxy['getOutline']>>,
  depth = 0
): Promise<{ title: string; page: number }[]> {
  if (!items || depth > 1) return [];
  const results: { title: string; page: number }[] = [];

  for (const item of items) {
    const title = (item.title || '').replace(/\s+/g, ' ').trim();
    const page = await resolveOutlinePage(pdf, item.dest);
    if (title && page !== null && page >= 1) {
      results.push({ title: title.slice(0, 90), page });
    }
    if (item.items && item.items.length > 0 && depth < 1) {
      const children = await flattenOutline(pdf, item.items, depth + 1);
      results.push(...children);
    }
  }
  return results;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

async function extractPageRawText(pdf: pdfjsLib.PDFDocumentProxy, pageNum: number): Promise<string> {
  const page = await pdf.getPage(pageNum);
  try {
    const tc = await page.getTextContent();
    let pageStr = '';
    for (const item of tc.items) {
      if ('str' in item) {
        pageStr += item.str + (item.hasEOL ? '\n' : ' ');
      }
    }
    return pageStr.replace(/[ \t]+\n/g, '\n').trim();
  } finally {
    page.cleanup?.();
  }
}

function normalizeSectionsToWindow(
  sections: DocumentSection[],
  totalPages: number,
  forceChunkWindow: boolean
): DocumentSection[] {
  const expanded: DocumentSection[] = [];

  for (const sec of sections) {
    const excluded = Boolean(sec.excludedByDefault) || isJunkTitle(sec.title);
    const span = Math.max(1, sec.endPage - sec.startPage + 1);
    if (excluded || span <= MAX_UNIT_PAGES) {
      expanded.push({ ...sec, excludedByDefault: excluded || undefined });
      continue;
    }

    // Suddividi capitoli lunghi in blocchi coerenti da 6-10 pagine
    const numParts = Math.ceil(span / TARGET_UNIT_PAGES);
    const step = Math.min(MAX_UNIT_PAGES, Math.max(MIN_UNIT_PAGES, Math.ceil(span / numParts)));
    let cur = sec.startPage;
    let partIdx = 1;
    while (cur <= sec.endPage) {
      let end = Math.min(sec.endPage, cur + step - 1);
      const remaining = sec.endPage - end;
      if (remaining > 0 && remaining < MIN_UNIT_PAGES && end - cur + 1 + remaining <= MAX_UNIT_PAGES) {
        end = sec.endPage;
      }
      expanded.push({
        id: `${sec.id}_p${partIdx}`,
        title: partIdx === 1 && end === sec.endPage ? sec.title : `${sec.title} (Parte ${partIdx})`,
        startPage: cur,
        endPage: end,
      });
      cur = end + 1;
      partIdx++;
    }
  }

  // Unisci piccole sezioni consecutive (< 4 pagine) su documenti medio-grandi per restare tra 4 e 10 pagine
  if (totalPages < 8 && !forceChunkWindow) {
    return expanded.map((s, i) => ({ ...s, id: `sec_${i + 1}` }));
  }

  const merged: DocumentSection[] = [];
  for (const sec of expanded) {
    if (sec.excludedByDefault) {
      merged.push(sec);
      continue;
    }
    const secSpan = sec.endPage - sec.startPage + 1;
    const prev = merged[merged.length - 1];
    if (prev && !prev.excludedByDefault && prev.endPage + 1 === sec.startPage) {
      const prevSpan = prev.endPage - prev.startPage + 1;
      if ((prevSpan < MIN_UNIT_PAGES || secSpan < MIN_UNIT_PAGES) && prevSpan + secSpan <= MAX_UNIT_PAGES) {
        const cleanPrevTitle = prev.title.replace(/\s+\+.*$/, '');
        prev.title =
          cleanPrevTitle === sec.title ? prev.title : `${cleanPrevTitle} · ${sec.title}`.slice(0, 95);
        prev.endPage = sec.endPage;
        continue;
      }
    }
    merged.push({ ...sec });
  }

  return merged.map((s, idx) => ({ ...s, id: `sec_${idx + 1}` }));
}

async function detectScannedPdf(
  pdf: pdfjsLib.PDFDocumentProxy,
  totalPages: number,
  sourceCategory: SourceCategory
): Promise<boolean> {
  if (sourceCategory === 'handwritten') return true;
  const sampleCount = Math.min(3, totalPages);
  let totalChars = 0;
  for (let p = 1; p <= sampleCount; p++) {
    const txt = await extractPageRawText(pdf, p);
    totalChars += txt.replace(/\s+/g, '').length;
  }
  return totalChars / Math.max(1, sampleCount) < 40;
}

async function buildPdfSections(
  pdf: pdfjsLib.PDFDocumentProxy,
  totalPages: number,
  sourceCategory: SourceCategory,
  examName: string,
  onProgress?: (pct: number) => void
): Promise<{ sections: DocumentSection[]; skippedPages: number[] }> {
  const isScanned = await detectScannedPdf(pdf, totalPages, sourceCategory);
  const skippedPages: number[] = [];

  if (isScanned) {
    const chunk = HANDWRITTEN_BLOCK_PAGES;
    const rawBlocks: DocumentSection[] = [];
    let start = 1;
    let idx = 1;
    while (start <= totalPages) {
      let end = Math.min(totalPages, start + chunk - 1);
      const rem = totalPages - end;
      if (rem > 0 && rem < MIN_UNIT_PAGES && end - start + 1 + rem <= MAX_UNIT_PAGES) {
        end = totalPages;
      }
      rawBlocks.push({
        id: `hw_${idx}`,
        title: `Appunti Manoscritti · Argomento ${idx}`,
        startPage: start,
        endPage: end,
      });
      start = end + 1;
      idx++;
    }

    // Estrai 1 sola pagina campione (< 150 KB) per ciascun blocco per inferire titolo semantico
    try {
      const samples: { id: string; image: string }[] = [];
      for (const blk of rawBlocks.slice(0, 16)) {
        const samplePage = blk.startPage;
        const sampleUrl = await renderPdfPageSampleForTitle(pdf, samplePage);
        samples.push({ id: blk.id, image: sampleUrl });
      }
      onProgress?.(78);
      if (samples.length > 0) {
        const inferred = await inferHandwrittenTopicTitles(samples, examName);
        rawBlocks.forEach((blk) => {
          if (inferred[blk.id]) {
            blk.title = inferred[blk.id];
          }
        });
      }
    } catch {
      // Silenzioso: mantiene titoli semantici di fallback
    }

    return {
      sections: rawBlocks.map((s, i) => ({ ...s, id: `sec_${i + 1}` })),
      skippedPages: [],
    };
  }

  // Rilevazione pagine inutili (copertine, indici, bibliografia, pagine quasi vuote)
  if (totalPages <= 80) {
    for (let p = 1; p <= totalPages; p++) {
      const txt = await extractPageRawText(pdf, p);
      if (isJunkPageText(txt)) {
        skippedPages.push(p);
      }
    }
  } else {
    // Su libri lunghi (400+ pagine) ispeziona solo le prime 15 e le ultime 15 pagine (copertina, indice, prefazione, bibliografia)
    const edgePages = [
      ...Array.from({ length: Math.min(15, totalPages) }, (_, i) => i + 1),
      ...Array.from({ length: Math.min(15, totalPages) }, (_, i) => totalPages - i).reverse(),
    ];
    for (const p of Array.from(new Set(edgePages))) {
      const txt = await extractPageRawText(pdf, p);
      if (isJunkPageText(txt)) skippedPages.push(p);
    }
  }
  const skippedSet = new Set(skippedPages);

  let candidates: { title: string; page: number }[] = [];
  try {
    const outline = await pdf.getOutline();
    if (outline && outline.length > 0) {
      candidates = await flattenOutline(pdf, outline);
    }
  } catch {
    candidates = [];
  }

  const seen = new Set<number>();
  let deduped = candidates
    .sort((a, b) => a.page - b.page)
    .filter((c) => {
      if (c.page < 1 || c.page > totalPages || seen.has(c.page)) return false;
      seen.add(c.page);
      return true;
    });

  if (deduped.length < 2 && totalPages > 1 && totalPages <= 120) {
    const hits: { title: string; page: number }[] = [];
    for (let p = 1; p <= totalPages; p++) {
      if (skippedSet.has(p)) continue;
      const rawPage = await extractPageRawText(pdf, p);
      const textLines = rawPage
        .split(/\s{2,}|\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);

      for (const ln of textLines) {
        if (ln.length <= 95 && CHAPTER_HEADING_RE.test(ln)) {
          hits.push({ title: ln.slice(0, 90), page: p });
          break;
        }
      }
      if (p % 10 === 0) {
        onProgress?.(60 + Math.round((p / totalPages) * 35));
      }
    }
    if (hits.length >= 2) deduped = hits;
  }

  const rawSections: DocumentSection[] = [];
  if (deduped.length >= 2) {
    if (deduped[0].page > 1) {
      rawSections.push({
        id: 'sec_0',
        title: 'Introduzione / Pagine preliminari',
        startPage: 1,
        endPage: deduped[0].page - 1,
        excludedByDefault: true,
      });
    }
    for (let i = 0; i < deduped.length; i++) {
      const startP = deduped[i].page;
      const endP = i + 1 < deduped.length ? Math.max(startP, deduped[i + 1].page - 1) : totalPages;
      const allSkipped = Array.from({ length: endP - startP + 1 }, (_, k) => startP + k).every((p) =>
        skippedSet.has(p)
      );
      rawSections.push({
        id: `sec_${i + 1}`,
        title: deduped[i].title,
        startPage: startP,
        endPage: endP,
        excludedByDefault: allSkipped || isJunkTitle(deduped[i].title) || undefined,
      });
    }
    return {
      sections: normalizeSectionsToWindow(rawSections, totalPages, true),
      skippedPages,
    };
  }

  const chunkPages = sourceCategory === 'slides' ? SLIDES_CHUNK_PAGES : TARGET_UNIT_PAGES;
  const usefulPages: number[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (!skippedSet.has(p)) usefulPages.push(p);
  }
  const activePages = usefulPages.length > 0 ? usefulPages : Array.from({ length: totalPages }, (_, i) => i + 1);

  if (activePages.length > chunkPages) {
    let chunkIdx = 1;
    let cursor = 0;
    while (cursor < activePages.length) {
      let endIdx = Math.min(activePages.length - 1, cursor + chunkPages - 1);
      const rem = activePages.length - 1 - endIdx;
      if (rem > 0 && rem < MIN_UNIT_PAGES && endIdx - cursor + 1 + rem <= MAX_UNIT_PAGES) {
        endIdx = activePages.length - 1;
      }
      const startP = activePages[cursor];
      const endP = activePages[endIdx];
      rawSections.push({
        id: `sec_${chunkIdx}`,
        title:
          sourceCategory === 'slides'
            ? `Blocco Slide ${chunkIdx} (${startP}–${endP})`
            : `Unità Tematica ${chunkIdx} (pp. ${startP}–${endP})`,
        startPage: startP,
        endPage: endP,
      });
      cursor = endIdx + 1;
      chunkIdx++;
    }
  } else {
    const startP = activePages[0] ?? 1;
    const endP = activePages[activePages.length - 1] ?? totalPages;
    rawSections.push({
      id: 'sec_1',
      title:
        sourceCategory === 'slides'
          ? `Raccolta Slide (${startP}–${endP})`
          : `Documento selezionato (pp. ${startP}–${endP})`,
      startPage: startP,
      endPage: endP,
    });
  }

  return {
    sections: rawSections,
    skippedPages,
  };
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.ceil((base64Len * 3) / 4);
}

function encodeCanvasWithLimit(
  canvas: HTMLCanvasElement,
  initialQuality: number,
  maxBytes: number
): string {
  const qualities = [initialQuality, 0.62, 0.5, 0.4, 0.32];
  let out = canvas.toDataURL('image/jpeg', initialQuality);
  for (let i = 1; i < qualities.length; i++) {
    if (estimateDataUrlBytes(out) <= maxBytes) break;
    out = canvas.toDataURL('image/jpeg', qualities[i]);
  }
  return out;
}

function encodeCanvasForVision(canvas: HTMLCanvasElement, initialQuality: number): string {
  return encodeCanvasWithLimit(canvas, initialQuality, VISION_MAX_BYTES);
}

async function renderPdfPageSampleForTitle(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNum: number
): Promise<string> {
  const clampedPage = Math.max(1, Math.min(pdf.numPages, pageNum));
  const page = await pdf.getPage(clampedPage);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.4, 860 / Math.max(1, baseViewport.width));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;
    return encodeCanvasWithLimit(canvas, 0.62, TITLE_SAMPLE_MAX_BYTES);
  } finally {
    releaseCanvas(canvas);
    page.cleanup?.();
  }
}

export async function renderPdfPageThumbnail(
  blob: Blob,
  pageNum: number,
  scale = 0.45
): Promise<string> {
  const pdf = await getCachedPdfDocument(blob);
  const clampedPage = Math.max(1, Math.min(pdf.numPages, pageNum));
  const page = await pdf.getPage(clampedPage);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Impossibile inizializzare la grafica per l’anteprima.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvas, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.75);
  } finally {
    releaseCanvas(canvas);
    page.cleanup?.();
  }
}

export async function renderPdfPageForVision(blob: Blob, pageNum: number): Promise<string> {
  const pdf = await getCachedPdfDocument(blob);
  const clampedPage = Math.max(1, Math.min(pdf.numPages, pageNum));
  const page = await pdf.getPage(clampedPage);

  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2.2, 1400 / Math.max(1, baseViewport.width));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Impossibile preparare la pagina per la lettura.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvas, viewport }).promise;
    return encodeCanvasForVision(canvas, 0.78);
  } finally {
    releaseCanvas(canvas);
    page.cleanup?.();
  }
}

export async function compressImageForVision(
  blob: Blob,
  maxWidth = 1400,
  quality = 0.78
): Promise<string> {
  const objectUrl = URL.createObjectURL(blob);
  const canvas = document.createElement('canvas');
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Impossibile leggere il file immagine.'));
      el.src = objectUrl;
    });

    const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Impossibile elaborare l’immagine.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    return encodeCanvasForVision(canvas, quality);
  } finally {
    releaseCanvas(canvas);
    URL.revokeObjectURL(objectUrl);
  }
}

export async function inspectFileToStoredDocument(
  file: File,
  examId: string,
  sourceCategory: SourceCategory,
  onProgress?: (pct: number) => void,
  examName = 'Esame Universitario'
): Promise<StoredDocument> {
  const fileType = detectFileType(file.name);
  if (!fileType) {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    throw new Error(
      `Formato .${ext} non supportato. Carica PDF, LaTeX (.tex), Word (.docx), Markdown (.md), TXT o immagini.`
    );
  }

  const id = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const createdAt = Date.now();

  if (fileType === 'pdf') {
    onProgress?.(15);
    const buffer = await file.arrayBuffer();
    onProgress?.(35);
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    if (totalPages === 0) {
      await loadingTask.destroy();
      throw new Error('Il file PDF non contiene pagine leggibili.');
    }

    onProgress?.(55);
    const { sections, skippedPages } = await buildPdfSections(
      pdf,
      totalPages,
      sourceCategory,
      examName,
      onProgress
    );
    await loadingTask.destroy();
    onProgress?.(100);

    return {
      id,
      examId,
      name: file.name,
      fileType: 'pdf',
      sourceCategory,
      sizeBytes: file.size,
      totalPages,
      sections,
      skippedPages,
      blob: file,
      createdAt,
    };
  }

  if (fileType === 'image') {
    onProgress?.(35);
    const previewDataUrl = await compressImageForVision(file, 1400, 0.78);
    let semanticTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Appunti fotografati';
    try {
      const compactSample = await compressImageForVision(file, 860, 0.62);
      const inferred = await inferHandwrittenTopicTitles(
        [{ id: 'img_1', image: compactSample }],
        examName
      );
      if (inferred['img_1']) semanticTitle = inferred['img_1'];
    } catch {
      // Fallback al nome file pulito
    }
    onProgress?.(100);
    return {
      id,
      examId,
      name: file.name,
      fileType: 'image',
      sourceCategory,
      sizeBytes: file.size,
      totalPages: 1,
      sections: [
        {
          id: 'sec_1',
          title: semanticTitle,
          startPage: 1,
          endPage: 1,
        },
      ],
      blob: file,
      previewDataUrl,
      createdAt,
    };
  }

  onProgress?.(35);
  let cleanedText = '';

  if (fileType === 'docx') {
    const arrayBuffer = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer });
    cleanedText = cleanPlainText(res.value);
  } else {
    const raw = await file.text();
    if (fileType === 'tex') {
      cleanedText = cleanLatexText(raw);
    } else if (fileType === 'md') {
      cleanedText = cleanMarkdownText(raw);
    } else {
      cleanedText = cleanPlainText(raw);
    }
  }

  if (!cleanedText) {
    throw new Error('Il file caricato è vuoto o non contiene testo leggibile.');
  }

  onProgress?.(75);
  const rawSections = splitTextSections(cleanedText, fileType);
  const totalPages = Math.max(1, Math.ceil(cleanedText.length / CHARS_PER_PAGE));
  onProgress?.(100);

  return {
    id,
    examId,
    name: file.name,
    fileType,
    sourceCategory,
    sizeBytes: file.size,
    totalPages,
    sections: rawSections.map((s) => {
      const slice = cleanedText.slice(s._startChar, s._endChar).trim();
      const excluded = isJunkTitle(s.title) || slice.replace(/\s+/g, '').length < 45;
      return {
        id: s.id,
        title: s.title,
        startPage: s.startPage,
        endPage: s.endPage,
        charCount: s.charCount,
        excludedByDefault: excluded || undefined,
      };
    }),
    rawText: cleanedText,
    createdAt,
  };
}

export function getDocumentSectionText(doc: StoredDocument, sectionId: string): string {
  if (!doc.rawText) return '';
  const slices = splitTextSections(doc.rawText, doc.fileType);
  const match = slices.find((s) => s.id === sectionId);
  if (!match) return '';
  return doc.rawText.slice(match._startChar, match._endChar).trim();
}

function formatPageRange(pages: number[]): string {
  if (pages.length === 0) return '';
  if (pages.length === 1) return `p. ${pages[0]}`;
  let contiguous = true;
  for (let i = 1; i < pages.length; i++) {
    if (pages[i] !== pages[i - 1] + 1) {
      contiguous = false;
      break;
    }
  }
  if (contiguous) {
    return `pp. ${pages[0]}–${pages[pages.length - 1]}`;
  }
  const preview = pages.slice(0, 4).join(', ');
  return `${pages.length} pag. (${preview}${pages.length > 4 ? '…' : ''})`;
}

export async function extractDocumentSelectionText(
  doc: StoredDocument,
  opts: { pages?: number[]; sectionIds?: string[] }
): Promise<{ text: string; pageCount: number; pageRange: string }> {
  if (doc.fileType === 'pdf') {
    if (!doc.blob) {
      throw new Error('Contenuto del PDF non disponibile.');
    }

    const pdf = await getCachedPdfDocument(doc.blob);
    const totalPages = pdf.numPages;

    const pageSet = new Set<number>();
    if (opts.pages && opts.pages.length > 0) {
      for (const p of opts.pages) {
        if (p >= 1 && p <= totalPages) pageSet.add(p);
      }
    } else if (opts.sectionIds && opts.sectionIds.length > 0) {
      for (const secId of opts.sectionIds) {
        const sec = doc.sections.find((s) => s.id === secId);
        if (sec) {
          for (let p = Math.max(1, sec.startPage); p <= Math.min(totalPages, sec.endPage); p++) {
            pageSet.add(p);
          }
        }
      }
    } else {
      for (let p = 1; p <= totalPages; p++) {
        pageSet.add(p);
      }
    }

    const targetPages = Array.from(pageSet).sort((a, b) => a - b);
    if (targetPages.length === 0) {
      throw new Error('Seleziona almeno una pagina da studiare.');
    }

    const pagesText: string[] = [];
    for (const p of targetPages) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      let pageStr = '';
      for (const item of tc.items) {
        if ('str' in item) {
          pageStr += item.str + (item.hasEOL ? '\n' : ' ');
        }
      }
      const trimmed = pageStr.replace(/[ \t]+\n/g, '\n').trim();
      if (trimmed) pagesText.push(trimmed);
    }

    const fullText = pagesText.join('\n\n').trim();
    if (!fullText) {
      throw new Error(
        `Nessun testo selezionabile trovato nelle pagine indicate (${formatPageRange(targetPages)}). Se il documento è una scansione o contiene appunti scritti a mano, seleziona "Appunti manoscritti".`
      );
    }

    return {
      text: fullText,
      pageCount: targetPages.length,
      pageRange: formatPageRange(targetPages),
    };
  }

  if (doc.fileType === 'image') {
    throw new Error('Le immagini richiedono il riconoscimento visivo degli appunti.');
  }

  const fullRaw = doc.rawText ?? '';
  if (!fullRaw.trim()) {
    throw new Error('Il documento selezionato non contiene testo leggibile.');
  }

  let selectedText = fullRaw;
  let pageRange = '';
  let pageCount = Math.max(1, Math.ceil(fullRaw.length / CHARS_PER_PAGE));

  if (opts.sectionIds && opts.sectionIds.length > 0) {
    const slices = splitTextSections(fullRaw, doc.fileType);
    const matched = slices.filter((s) => opts.sectionIds?.includes(s.id));
    if (matched.length > 0) {
      selectedText = matched
        .map((m) => fullRaw.slice(m._startChar, m._endChar).trim())
        .filter(Boolean)
        .join('\n\n');
      const minP = Math.min(...matched.map((m) => m.startPage));
      const maxP = Math.max(...matched.map((m) => m.endPage));
      pageRange = `~pp. ${minP}–${maxP}`;
      pageCount = Math.max(1, Math.ceil(selectedText.length / CHARS_PER_PAGE));
    }
  }

  if (!selectedText.trim()) {
    throw new Error('Le sezioni selezionate non contengono testo studiabile.');
  }

  return {
    text: selectedText.trim(),
    pageCount,
    pageRange: pageRange || `~${pageCount} pag.`,
  };
}

// Retrocompatibilità con eventuali import esistenti
export async function inspectFileClient(
  file: File,
  onProgress?: (pct: number) => void
): Promise<InspectFileResult> {
  const doc = await inspectFileToStoredDocument(file, 'temp', 'book', onProgress);
  return {
    filename: doc.name,
    fileType: doc.fileType,
    totalPages: doc.totalPages,
    sections: doc.sections,
  };
}

export async function extractSelectedContentClient(
  file: File,
  opts: { startPage?: number; endPage?: number; sectionId?: string }
): Promise<{ text: string; pageCount: number; pageRange: string }> {
  const doc = await inspectFileToStoredDocument(file, 'temp', 'book');
  if (doc.fileType === 'pdf') {
    const sPage = Math.max(1, opts.startPage ?? 1);
    const ePage = Math.min(doc.totalPages, opts.endPage ?? doc.totalPages);
    if (sPage > ePage) {
      throw new Error(
        `Intervallo pagine non valido (${sPage}–${ePage}). La pagina iniziale deve essere minore o uguale a quella finale.`
      );
    }
    const pages: number[] = [];
    for (let p = sPage; p <= ePage; p++) pages.push(p);
    return extractDocumentSelectionText(doc, { pages });
  }

  if (TEXT_EXTENSIONS.includes(doc.fileType)) {
    return extractDocumentSelectionText(doc, {
      sectionIds: opts.sectionId ? [opts.sectionId] : undefined,
    });
  }

  return extractDocumentSelectionText(doc, {});
}

export interface PlannedBookUnit {
  title: string;
  pageRange: string;
  pageCount: number;
  selectedPages?: number[];
  selectedSectionIds?: string[];
  sourceText?: string;
}

export function getUsefulPdfPages(doc: StoredDocument): number[] {
  if (doc.fileType !== 'pdf') return [];
  const skipSet = new Set<number>(doc.skippedPages || []);
  for (const sec of doc.sections || []) {
    if (sec.excludedByDefault || isJunkTitle(sec.title)) {
      for (let p = sec.startPage; p <= sec.endPage; p++) {
        skipSet.add(p);
      }
    }
  }
  const pages: number[] = [];
  for (let p = 1; p <= doc.totalPages; p++) {
    if (!skipSet.has(p)) pages.push(p);
  }
  return pages.length > 0 ? pages : Array.from({ length: doc.totalPages }, (_, i) => i + 1);
}

export function countUsefulDocumentPages(doc: StoredDocument): number {
  if (doc.fileType === 'pdf') {
    return getUsefulPdfPages(doc).length;
  }
  if (doc.fileType === 'image') return 1;
  const nonExcluded = (doc.sections || []).filter(
    (s) => !s.excludedByDefault && !isJunkTitle(s.title)
  );
  if (nonExcluded.length === 0) return doc.totalPages;
  return nonExcluded.reduce((sum, s) => sum + Math.max(1, s.endPage - s.startPage + 1), 0);
}

export function buildTenPageBookUnits(
  doc: StoredDocument,
  pagesPerUnit = 10
): PlannedBookUnit[] {
  const step = Math.max(4, pagesPerUnit);

  if (doc.fileType === 'image') {
    const cleanImgTitle =
      doc.sections?.[0]?.title?.trim() ||
      doc.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
      'Appunti fotografati';
    return [
      {
        title: cleanImgTitle,
        pageRange: 'p. 1',
        pageCount: 1,
        selectedPages: [1],
        selectedSectionIds: ['sec_1'],
      },
    ];
  }

  if (doc.fileType === 'pdf') {
    const activePages = getUsefulPdfPages(doc);
    if (activePages.length === 0) return [];

    const nonJunkSections = (doc.sections || []).filter(
      (s) => !s.excludedByDefault && !isJunkTitle(s.title)
    );
    const rawBlocks: number[][] = [];

    let cursor = 0;
    while (cursor < activePages.length) {
      let endIdx = Math.min(activePages.length - 1, cursor + step - 1);
      const remaining = activePages.length - 1 - endIdx;
      if (remaining > 0 && remaining <= 3) {
        endIdx = activePages.length - 1;
      }
      rawBlocks.push(activePages.slice(cursor, endIdx + 1));
      cursor = endIdx + 1;
    }

    const baseTitles = rawBlocks.map((pages, idx) => {
      const firstP = pages[0];
      const lastP = pages[pages.length - 1];
      const matchingSec = nonJunkSections.find(
        (s) =>
          s.startPage <= lastP &&
          s.endPage >= firstP &&
          !/^(?:Blocco|Capitolo \/ Sezione)/i.test(s.title)
      );
      const pageRange = firstP === lastP ? `p. ${firstP}` : `pp. ${firstP}–${lastP}`;
      if (!matchingSec) {
        return { base: `Livello ${idx + 1} · ${pageRange}`, isSection: false, pageRange };
      }
      return {
        base: matchingSec.title.replace(/\s*\(Parte \d+\)$/i, '').trim(),
        isSection: true,
        pageRange,
      };
    });

    const totalByBase = new Map<string, number>();
    for (const item of baseTitles) {
      if (item.isSection) {
        totalByBase.set(item.base, (totalByBase.get(item.base) || 0) + 1);
      }
    }

    const seenByBase = new Map<string, number>();
    return rawBlocks.map((pages, idx) => {
      const info = baseTitles[idx];
      let title = info.base;
      if (info.isSection && (totalByBase.get(info.base) || 0) > 1) {
        const partNum = (seenByBase.get(info.base) || 0) + 1;
        seenByBase.set(info.base, partNum);
        title = `${info.base} (Parte ${partNum})`;
      }
      return {
        title,
        pageRange: info.pageRange,
        pageCount: pages.length,
        selectedPages: pages,
      };
    });
  }

  const nonJunkSections = (doc.sections || []).filter(
    (s) => !s.excludedByDefault && !isJunkTitle(s.title)
  );
  const sectionsToUse = nonJunkSections.length > 0 ? nonJunkSections : doc.sections || [];
  const cleanFileTitle = doc.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const fullRaw = doc.rawText || '';

  if (sectionsToUse.length === 0) {
    const fallbackPages = Math.max(1, doc.totalPages || 1);
    return [
      {
        title: cleanFileTitle || 'Materiale di studio',
        pageRange: fallbackPages === 1 ? '~p. 1' : `~pp. 1–${fallbackPages}`,
        pageCount: fallbackPages,
        sourceText: fullRaw.trim() || undefined,
      },
    ];
  }

  const slices = fullRaw ? splitTextSections(fullRaw, doc.fileType) : [];
  const sliceMap = new Map(slices.map((s) => [s.id, fullRaw.slice(s._startChar, s._endChar).trim()]));

  const units: PlannedBookUnit[] = [];
  let accSecIds: string[] = [];
  let accPages = 0;
  let accTitles: string[] = [];
  let accStart = sectionsToUse[0].startPage;
  let accEnd = sectionsToUse[0].endPage;

  const flushAcc = () => {
    if (accSecIds.length === 0) return;
    const firstTitle = accTitles[0] || `Livello ${units.length + 1}`;
    const lastTitle = accTitles[accTitles.length - 1];
    const title =
      accTitles.length > 1 && lastTitle && lastTitle !== firstTitle
        ? `${firstTitle} · ${lastTitle}`.slice(0, 90)
        : firstTitle;
    const sourceText = accSecIds
      .map((id) => sliceMap.get(id) || '')
      .filter(Boolean)
      .join('\n\n')
      .trim();
    units.push({
      title,
      pageRange: accStart === accEnd ? `~p. ${accStart}` : `~pp. ${accStart}–${accEnd}`,
      pageCount: Math.max(1, accPages),
      selectedSectionIds: [...accSecIds],
      sourceText: sourceText || undefined,
    });
    accSecIds = [];
    accPages = 0;
    accTitles = [];
  };

  for (const sec of sectionsToUse) {
    const span = Math.max(1, sec.endPage - sec.startPage + 1);
    if (span > step) {
      flushAcc();
      const rawSlice = sliceMap.get(sec.id) || '';
      const numParts = Math.ceil(span / step);
      const partChars = Math.max(1, Math.ceil(rawSlice.length / numParts));
      for (let p = 0; p < numParts; p++) {
        const subStart = sec.startPage + p * step;
        const subEnd = Math.min(sec.endPage, subStart + step - 1);
        const subText = rawSlice ? rawSlice.slice(p * partChars, (p + 1) * partChars).trim() : '';
        units.push({
          title: numParts > 1 ? `${sec.title} (Parte ${p + 1})` : sec.title,
          pageRange: subStart === subEnd ? `~p. ${subStart}` : `~pp. ${subStart}–${subEnd}`,
          pageCount: Math.max(1, subEnd - subStart + 1),
          selectedSectionIds: [sec.id],
          sourceText: subText || undefined,
        });
      }
      continue;
    }

    if (accSecIds.length > 0 && accPages + span > step) {
      flushAcc();
      accStart = sec.startPage;
    }
    if (accSecIds.length === 0) {
      accStart = sec.startPage;
    }
    accSecIds.push(sec.id);
    accPages += span;
    accEnd = sec.endPage;
    accTitles.push(sec.title);
  }
  flushAcc();

  return units;
}
