import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { DocumentSection, InspectFileResult } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const CHARS_PER_PAGE = 2500;
const PDF_CHUNK_PAGES = 15;

const CHAPTER_HEADING_RE =
  /^(?:Capitolo|Chapter|Sezione|Section|Parte|Part|Lezione|Modulo|Unit[àa])\s+[\dIVX]+[\s:.\-–—].*|^\d+(?:\.\d+)?\s+[A-ZÀ-Ü][^\n]{3,80}$/i;

export function supportsClientParsing(filename: string): boolean {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  return ['pdf', 'tex', 'md', 'txt'].includes(ext);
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

interface TextSliceSection extends DocumentSection {
  _startChar: number;
  _endChar: number;
}

function splitTextSections(raw: string, ext: string): TextSliceSection[] {
  const sections: TextSliceSection[] = [];

  if (ext === 'tex') {
    const re = /(^|\n)\s*\\(chapter|section)\*?\{([^\n{}]{1,100})\}/g;
    const matches: { index: number; title: string }[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      matches.push({ index: m.index, title: m[3].trim() });
    }
    if (matches.length >= 2) {
      for (let i = 0; i < matches.length; i++) {
        const startChar = matches[i].index;
        const endChar = i + 1 < matches.length ? matches[i + 1].index : raw.length;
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
  }

  if (ext === 'md') {
    const re = /(?:^|\n)(#{1,2})\s+([^\n]{2,100})/g;
    const matches: { index: number; title: string }[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      matches.push({ index: m.index, title: m[2].trim() });
    }
    if (matches.length >= 2) {
      for (let i = 0; i < matches.length; i++) {
        const startChar = matches[i].index;
        const endChar = i + 1 < matches.length ? matches[i + 1].index : raw.length;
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
  }

  const chunkSize = 15000;
  if (raw.length > chunkSize) {
    let idx = 1;
    for (let start = 0; start < raw.length; start += chunkSize) {
      const end = Math.min(raw.length, start + chunkSize);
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

export async function inspectFileClient(
  file: File,
  onProgress?: (pct: number) => void
): Promise<InspectFileResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'pdf') {
    onProgress?.(15);
    const buffer = await file.arrayBuffer();
    onProgress?.(35);
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    if (totalPages === 0) {
      throw new Error('Il file PDF non contiene pagine leggibili.');
    }

    onProgress?.(60);
    let candidates: { title: string; page: number }[] = [];
    try {
      const outline = await pdf.getOutline();
      if (outline && outline.length > 0) {
        candidates = await flattenOutline(pdf, outline);
      }
    } catch {
      candidates = [];
    }

    // Deduplica per pagina
    const seen = new Set<number>();
    let deduped = candidates
      .sort((a, b) => a.page - b.page)
      .filter((c) => {
        if (c.page < 1 || c.page > totalPages || seen.has(c.page)) return false;
        seen.add(c.page);
        return true;
      });

    // Fallback: scansiona intestazioni se il PDF ha <= 120 pagine e non ha TOC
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
    } else if (totalPages > PDF_CHUNK_PAGES) {
      let chunkIdx = 1;
      for (let startP = 1; startP <= totalPages; startP += PDF_CHUNK_PAGES) {
        const endP = Math.min(totalPages, startP + PDF_CHUNK_PAGES - 1);
        sections.push({
          id: `sec_${chunkIdx}`,
          title: `Blocco ${chunkIdx} (Pagine ${startP}–${endP})`,
          startPage: startP,
          endPage: endP,
        });
        chunkIdx++;
      }
    } else {
      sections.push({
        id: 'sec_1',
        title: `Documento completo (Pagine 1–${totalPages})`,
        startPage: 1,
        endPage: totalPages,
      });
    }

    await loadingTask.destroy();
    onProgress?.(100);

    return {
      filename: file.name,
      fileType: 'pdf',
      totalPages,
      sections,
    };
  }

  // .tex, .md, .txt
  onProgress?.(40);
  const rawText = await file.text();
  if (!rawText.trim()) {
    throw new Error('Il file caricato è vuoto o non contiene testo leggibile.');
  }

  const rawSections = splitTextSections(rawText, ext);
  const totalPages = Math.max(1, Math.ceil(rawText.length / CHARS_PER_PAGE));
  onProgress?.(100);

  return {
    filename: file.name,
    fileType: ext,
    totalPages,
    sections: rawSections.map((s) => ({
      id: s.id,
      title: s.title,
      startPage: s.startPage,
      endPage: s.endPage,
      charCount: s.charCount,
    })),
  };
}

export async function extractSelectedContentClient(
  file: File,
  opts: { startPage?: number; endPage?: number; sectionId?: string }
): Promise<{ text: string; pageCount: number; pageRange: string }> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'pdf') {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;

    const sPage = Math.max(1, opts.startPage ?? 1);
    const ePage = Math.min(totalPages, opts.endPage ?? totalPages);
    if (sPage > ePage) {
      await loadingTask.destroy();
      throw new Error(
        `Intervallo pagine non valido (${sPage}–${ePage}). La pagina iniziale deve essere minore o uguale a quella finale.`
      );
    }

    const pagesText: string[] = [];
    for (let p = sPage; p <= ePage; p++) {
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

    await loadingTask.destroy();
    const fullText = pagesText.join('\n\n').trim();
    if (!fullText) {
      throw new Error(
        `Nessun testo estraibile nelle pagine ${sPage}–${ePage}. Il PDF potrebbe essere composto da sole immagini scansionate.`
      );
    }

    return {
      text: fullText,
      pageCount: ePage - sPage + 1,
      pageRange: `pp. ${sPage}–${ePage}`,
    };
  }

  const rawText = await file.text();
  if (!rawText.trim()) {
    throw new Error('Il file caricato è vuoto.');
  }

  let selectedRaw = rawText;
  let pageRange = '';
  if (opts.sectionId) {
    const rawSections = splitTextSections(rawText, ext);
    const matched = rawSections.find((s) => s.id === opts.sectionId);
    if (matched) {
      selectedRaw = rawText.slice(matched._startChar, matched._endChar);
      pageRange = `~pp. ${matched.startPage}–${matched.endPage}`;
    }
  }

  const cleaned =
    ext === 'tex'
      ? cleanLatexText(selectedRaw)
      : ext === 'md'
      ? cleanMarkdownText(selectedRaw)
      : selectedRaw.trim();

  if (!cleaned) {
    throw new Error('Dopo la pulizia del documento non è rimasto testo studiabile.');
  }

  const estPages = Math.max(1, Math.ceil(cleaned.length / CHARS_PER_PAGE));
  return {
    text: cleaned,
    pageCount: estPages,
    pageRange: pageRange || `~${estPages} pag.`,
  };
}
