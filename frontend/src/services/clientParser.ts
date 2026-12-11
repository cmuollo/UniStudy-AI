import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import {
  DocumentSection,
  InspectFileResult,
  SourceCategory,
  StoredDocument,
} from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const CHARS_PER_PAGE = 2500;
const BOOK_CHUNK_PAGES = 15;
const SLIDES_CHUNK_PAGES = 8;
const TEXT_CHUNK_CHARS = 12000;
const VISION_MAX_BYTES = 480 * 1024;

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

async function buildPdfSections(
  pdf: pdfjsLib.PDFDocumentProxy,
  totalPages: number,
  sourceCategory: SourceCategory,
  onProgress?: (pct: number) => void
): Promise<DocumentSection[]> {
  if (sourceCategory === 'handwritten') {
    const sections: DocumentSection[] = [];
    for (let p = 1; p <= totalPages; p++) {
      sections.push({
        id: `sec_${p}`,
        title: `Pagina ${p}`,
        startPage: p,
        endPage: p,
      });
    }
    return sections;
  }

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
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const textLines = tc.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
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

  const sections: DocumentSection[] = [];
  if (deduped.length >= 2) {
    if (deduped[0].page > 1) {
      sections.push({
        id: 'sec_0',
        title: 'Introduzione / Indice iniziale',
        startPage: 1,
        endPage: deduped[0].page - 1,
      });
    }
    for (let i = 0; i < deduped.length; i++) {
      const startP = deduped[i].page;
      const endP = i + 1 < deduped.length ? Math.max(startP, deduped[i + 1].page - 1) : totalPages;
      sections.push({
        id: `sec_${i + 1}`,
        title: deduped[i].title,
        startPage: startP,
        endPage: endP,
      });
    }
    return sections;
  }

  const chunkPages = sourceCategory === 'slides' ? SLIDES_CHUNK_PAGES : BOOK_CHUNK_PAGES;
  const unitLabel = sourceCategory === 'slides' ? 'Slide' : 'Pagine';

  if (totalPages > chunkPages) {
    let chunkIdx = 1;
    for (let startP = 1; startP <= totalPages; startP += chunkPages) {
      const endP = Math.min(totalPages, startP + chunkPages - 1);
      sections.push({
        id: `sec_${chunkIdx}`,
        title: `Blocco ${chunkIdx} (${unitLabel} ${startP}–${endP})`,
        startPage: startP,
        endPage: endP,
      });
      chunkIdx++;
    }
  } else {
    sections.push({
      id: 'sec_1',
      title: `Documento completo (${unitLabel} 1–${totalPages})`,
      startPage: 1,
      endPage: totalPages,
    });
  }

  return sections;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.ceil((base64Len * 3) / 4);
}

function encodeCanvasForVision(canvas: HTMLCanvasElement, initialQuality: number): string {
  const qualities = [initialQuality, 0.66, 0.54, 0.42];
  let out = canvas.toDataURL('image/jpeg', initialQuality);
  for (let i = 1; i < qualities.length; i++) {
    if (estimateDataUrlBytes(out) <= VISION_MAX_BYTES) break;
    out = canvas.toDataURL('image/jpeg', qualities[i]);
  }
  return out;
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
}

export async function renderPdfPageForVision(blob: Blob, pageNum: number): Promise<string> {
  const pdf = await getCachedPdfDocument(blob);
  const clampedPage = Math.max(1, Math.min(pdf.numPages, pageNum));
  const page = await pdf.getPage(clampedPage);

  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2.2, 1400 / Math.max(1, baseViewport.width));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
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
}

export async function compressImageForVision(
  blob: Blob,
  maxWidth = 1400,
  quality = 0.78
): Promise<string> {
  const objectUrl = URL.createObjectURL(blob);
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

    const canvas = document.createElement('canvas');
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
    URL.revokeObjectURL(objectUrl);
  }
}

export async function inspectFileToStoredDocument(
  file: File,
  examId: string,
  sourceCategory: SourceCategory,
  onProgress?: (pct: number) => void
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

    onProgress?.(60);
    const sections = await buildPdfSections(pdf, totalPages, sourceCategory, onProgress);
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
      blob: file,
      createdAt,
    };
  }

  if (fileType === 'image') {
    onProgress?.(35);
    const previewDataUrl = await compressImageForVision(file, 1400, 0.78);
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
          title: 'Pagina 1',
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
    sections: rawSections.map((s) => ({
      id: s.id,
      title: s.title,
      startPage: s.startPage,
      endPage: s.endPage,
      charCount: s.charCount,
    })),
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
