import React, { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

const KATEX_MACROS: Record<string, string> = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\E': '\\mathbb{E}',
  '\\Var': '\\mathrm{Var}',
  '\\Bias': '\\mathrm{Bias}',
  '\\O': '\\mathcal{O}',
};

const LATEX_COMMANDS = [
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta',
  'theta', 'vartheta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi',
  'varpi', 'rho', 'varrho', 'sigma', 'varsigma', 'tau', 'upsilon', 'phi',
  'varphi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon',
  'Phi', 'Psi', 'Omega',
  'frac', 'dfrac', 'tfrac', 'sqrt', 'sum', 'prod', 'int', 'iint', 'iiint',
  'oint', 'lim', 'limsup', 'liminf', 'sup', 'inf', 'max', 'min', 'arg',
  'argmax', 'argmin', 'log', 'ln', 'lg', 'exp', 'sin', 'cos', 'tan',
  'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'hat', 'widehat', 'bar', 'overline', 'underline', 'tilde', 'widetilde',
  'vec', 'dot', 'ddot', 'check', 'breve', 'acute', 'grave',
  'mathcal', 'mathbb', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt',
  'boldsymbol', 'operatorname', 'text', 'textbf', 'textit', 'textrm',
  'left', 'right', 'big', 'Big', 'bigg', 'Bigg',
  'begin', 'end', 'binom', 'tbinom', 'dbinom', 'choose', 'over',
  'le', 'leq', 'ge', 'geq', 'neq', 'ne', 'approx', 'equiv', 'sim', 'simeq',
  'cong', 'propto', 'cdot', 'cdots', 'ldots', 'vdots', 'ddots', 'times',
  'div', 'pm', 'mp', 'ast', 'star', 'circ', 'bullet', 'oplus', 'otimes',
  'infty', 'partial', 'nabla', 'forall', 'exists', 'nexists', 'in', 'notin',
  'ni', 'subset', 'subseteq', 'supset', 'supseteq', 'cup', 'cap', 'setminus',
  'emptyset', 'varnothing', 'land', 'lor', 'lnot', 'neg', 'implies', 'iff',
  'to', 'mapsto', 'rightarrow', 'leftarrow', 'leftrightarrow', 'Rightarrow',
  'Leftarrow', 'Leftrightarrow', 'uparrow', 'downarrow',
  'quad', 'qquad', 'O', 'R', 'N', 'Z', 'E', 'Var', 'Bias',
];

const SORTED_COMMANDS_PATTERN = [...LATEX_COMMANDS]
  .sort((a, b) => b.length - a.length)
  .join('|');

const DOUBLE_ESCAPE_CMD_RE = new RegExp(
  `\\\\\\\\(${SORTED_COMMANDS_PATTERN})(?![A-Za-z])`,
  'g'
);
const DOUBLE_ESCAPE_BRACKET_RE = /\\\\([[\](){}])/g;
const BARE_CMD_AT_START_RE = new RegExp(
  `^\\\\(${SORTED_COMMANDS_PATTERN})(?![A-Za-z])`
);
const BARE_BRACE_SUP_AT_START_RE =
  /^\{[A-Za-z0-9\\]+\}(?:\^\{?[A-Za-z0-9+\-T*']+\}?|_\{?[A-Za-z0-9,+\-]+\}?)+/;

const PARENS_COMMANDS = new Set([
  'mathcal', 'O', 'log', 'ln', 'exp', 'sin', 'cos', 'tan', 'binom',
]);

function unescapeDoubleLatex(input: string): string {
  return input
    .replace(DOUBLE_ESCAPE_BRACKET_RE, (_m, ch) => `\\${ch}`)
    .replace(DOUBLE_ESCAPE_CMD_RE, (_m, cmd) => `\\${cmd}`);
}

function consumeBalanced(
  text: string,
  startPos: number,
  openCh: string,
  closeCh: string
): number {
  let depth = 0;
  let i = startPos;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < n) {
      i += 2;
      continue;
    }
    if (ch === openCh) {
      depth += 1;
    } else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
    i += 1;
  }
  return startPos;
}

function scanBareLatexSpan(text: string, start: number): number {
  const slice = text.slice(start);
  const match = BARE_CMD_AT_START_RE.exec(slice);
  if (!match) return start;

  const cmd = match[1];
  let pos = start + match[0].length;
  const n = text.length;

  while (pos < n) {
    while (pos < n && text[pos] === ' ' && pos + 1 < n && '{_^'.includes(text[pos + 1])) {
      pos += 1;
    }
    if (pos < n && text[pos] === '{') {
      const nextPos = consumeBalanced(text, pos, '{', '}');
      if (nextPos === pos) break;
      pos = nextPos;
    } else if (pos < n && (text[pos] === '_' || text[pos] === '^')) {
      pos += 1;
      if (pos < n && text[pos] === '{') {
        const nextPos = consumeBalanced(text, pos, '{', '}');
        if (nextPos > pos) pos = nextPos;
      } else {
        while (pos < n && /[A-Za-z0-9+\-*']/.test(text[pos])) {
          pos += 1;
        }
      }
    } else {
      break;
    }
  }

  if (PARENS_COMMANDS.has(cmd)) {
    let peek = pos;
    while (peek < n && text[peek] === ' ') peek += 1;
    if (peek < n && text[peek] === '(') {
      const nextPos = consumeBalanced(text, peek, '(', ')');
      if (nextPos > peek) pos = nextPos;
    }
  }

  return pos;
}

function wrapBareLatexInPlainSegment(segment: string): string {
  let out = '';
  let i = 0;
  const n = segment.length;

  while (i < n) {
    if (segment[i] === '\\') {
      const end = scanBareLatexSpan(segment, i);
      if (end > i) {
        out += `$${segment.slice(i, end)}$`;
        i = end;
        continue;
      }
    } else if (segment[i] === '{') {
      if (segment.startsWith('{{', i)) {
        const closeDbl = segment.indexOf('}}', i + 2);
        if (closeDbl !== -1) {
          out += segment.slice(i, closeDbl + 2);
          i = closeDbl + 2;
          continue;
        }
      }
      const braceMatch = BARE_BRACE_SUP_AT_START_RE.exec(segment.slice(i));
      if (braceMatch) {
        out += `$${braceMatch[0]}$`;
        i += braceMatch[0].length;
        continue;
      }
    }

    out += segment[i];
    i += 1;
  }

  return out;
}

export function sanitizeFormula(raw: string): string {
  if (!raw) return '';
  let cleaned = unescapeDoubleLatex(raw.trim());

  if (cleaned.startsWith('$$') && cleaned.endsWith('$$') && cleaned.length >= 4) {
    cleaned = cleaned.slice(2, -2).trim();
  } else if (cleaned.startsWith('\\[') && cleaned.endsWith('\\]') && cleaned.length >= 4) {
    cleaned = cleaned.slice(2, -2).trim();
  } else if (cleaned.startsWith('\\(') && cleaned.endsWith('\\)') && cleaned.length >= 4) {
    cleaned = cleaned.slice(2, -2).trim();
  } else if (
    cleaned.startsWith('$') &&
    cleaned.endsWith('$') &&
    cleaned.length >= 2 &&
    !cleaned.slice(1, -1).includes('$')
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  return cleaned;
}

export function sanitizeMathText(raw: string): string {
  if (!raw) return '';

  const chunks = raw.split(/(```[\s\S]*?```|`[^`\n]+?`)/g);
  return chunks
    .map((chunk) => {
      if (!chunk) return '';
      if (
        (chunk.startsWith('```') && chunk.endsWith('```')) ||
        (chunk.startsWith('`') && chunk.endsWith('`'))
      ) {
        return chunk;
      }

      const withSingleEscapes = unescapeDoubleLatex(chunk);
      const withNormalizedDelimiters = withSingleEscapes
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`);

      const mathParts = withNormalizedDelimiters.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g);
      return mathParts
        .map((part) => {
          if (!part) return '';
          if (
            (part.startsWith('$$') && part.endsWith('$$') && part.length >= 4) ||
            (part.startsWith('$') && part.endsWith('$') && part.length >= 2)
          ) {
            return part;
          }
          return wrapBareLatexInPlainSegment(part);
        })
        .join('');
    })
    .join('');
}

interface MathRendererProps {
  formula: string;
  displayMode?: boolean;
  className?: string;
}

export const MathRenderer: React.FC<MathRendererProps> = ({
  formula,
  displayMode = false,
  className = '',
}) => {
  const cleanFormula = useMemo(() => sanitizeFormula(formula), [formula]);

  const renderedHtml = useMemo(() => {
    if (!cleanFormula) return '';
    try {
      return katex.renderToString(cleanFormula, {
        displayMode,
        throwOnError: false,
        strict: false,
        trust: true,
        macros: KATEX_MACROS,
      });
    } catch (err) {
      console.error('Errore rendering KaTeX:', err);
      return '';
    }
  }, [cleanFormula, displayMode]);

  if (!renderedHtml) {
    if (displayMode) {
      return <div className={`math-wrapper ${className}`}>{cleanFormula}</div>;
    }
    return <span className={`inline-math-container ${className}`}>{cleanFormula}</span>;
  }

  if (displayMode) {
    return (
      <div
        className={`math-wrapper ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  return (
    <span
      className={`inline-math-container ${className}`}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
};

interface MixedTextRendererProps {
  text: string;
  className?: string;
}

export const MixedTextRenderer: React.FC<MixedTextRendererProps> = ({
  text,
  className = '',
}) => {
  const sanitized = useMemo(() => sanitizeMathText(text), [text]);
  if (!sanitized) return null;

  const parts = sanitized.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g);

  // Integra eventuale punteggiatura orfana (. , ; : ! ?) subito dopo un blocco display $$...$$
  const mergedTokens: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (part.startsWith('$$') && part.endsWith('$$') && part.length >= 4) {
      const nextRaw = parts[i + 1];
      if (nextRaw) {
        const punctMatch = nextRaw.match(/^[ \t\r\n]*([.,;:!?]+)(.*)$/s);
        if (punctMatch) {
          const inner = part.slice(2, -2).trim();
          const punct = punctMatch[1];
          const remainder = punctMatch[2] || '';
          mergedTokens.push(`$$${inner}\\,${punct}$$`);
          parts[i + 1] = remainder.replace(/^[ \t]*\n/, '\n');
          continue;
        }
      }
    }
    mergedTokens.push(part);
  }

  return (
    <span className={className}>
      {mergedTokens.map((part, index) => {
        if (part.startsWith('$$') && part.endsWith('$$') && part.length >= 4) {
          const formula = part.slice(2, -2).trim();
          return <MathRenderer key={index} formula={formula} displayMode={true} />;
        }
        if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
          const formula = part.slice(1, -1).trim();
          return <MathRenderer key={index} formula={formula} displayMode={false} />;
        }

        // Gestione leggera di grassetto **...** e codice inline `...`
        const inlineParts = part.split(/(\*\*[^*]+?\*\*|`[^`]+?`)/g);
        return (
          <span key={index} className="whitespace-pre-line">
            {inlineParts.map((seg, sIdx) => {
              if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
                return (
                  <strong key={sIdx} className="font-bold text-foreground">
                    {seg.slice(2, -2)}
                  </strong>
                );
              }
              if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
                return (
                  <code
                    key={sIdx}
                    className="px-1.5 py-0.5 mx-0.5 rounded-md bg-muted text-foreground font-mono text-[0.85em]"
                  >
                    {seg.slice(1, -1)}
                  </code>
                );
              }
              return <React.Fragment key={sIdx}>{seg}</React.Fragment>;
            })}
          </span>
        );
      })}
    </span>
  );
};

interface RichStudyRendererProps {
  text: string;
  className?: string;
}

export const RichStudyRenderer: React.FC<RichStudyRendererProps> = ({
  text,
  className = '',
}) => {
  if (!text) return null;

  // Prima separa i blocchi di codice fenced ```lang ... ``` senza toccarne il contenuto
  const segments = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className={`space-y-2.5 leading-relaxed ${className}`}>
      {segments.map((segment, idx) => {
        if (segment.startsWith('```') && segment.endsWith('```')) {
          const lines = segment.slice(3, -3).split('\n');
          const firstLine = lines[0]?.trim() || '';
          const hasLang = /^[a-zA-Z0-9_+-]+$/.test(firstLine);
          const lang = hasLang ? firstLine : '';
          const codeBody = (hasLang ? lines.slice(1) : lines).join('\n').trim();
          return (
            <div
              key={idx}
              className="rounded-2xl bg-slate-950 text-slate-100 border border-border/30 overflow-hidden my-2 text-left"
            >
              {lang && (
                <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400 bg-slate-900 border-b border-slate-800">
                  {lang}
                </div>
              )}
              <pre className="p-3.5 overflow-x-auto text-xs font-mono leading-relaxed">
                <code>{codeBody}</code>
              </pre>
            </div>
          );
        }

        // Suddivide in blocchi per paragrafi / titoli / liste
        const blocks = segment.split(/\n{2,}/).filter((b) => b.trim().length > 0);
        return blocks.map((block, bIdx) => {
          const trimmed = block.trim();
          const lines = trimmed.split('\n');

          if (trimmed.startsWith('### ')) {
            return (
              <h4 key={`${idx}-${bIdx}`} className="font-heading font-bold text-sm text-foreground pt-1">
                <MixedTextRenderer text={trimmed.slice(4)} />
              </h4>
            );
          }
          if (trimmed.startsWith('## ')) {
            return (
              <h3 key={`${idx}-${bIdx}`} className="font-heading font-extrabold text-base text-foreground pt-1">
                <MixedTextRenderer text={trimmed.slice(3)} />
              </h3>
            );
          }
          if (trimmed.startsWith('# ')) {
            return (
              <h2 key={`${idx}-${bIdx}`} className="font-heading font-extrabold text-lg text-foreground pt-1">
                <MixedTextRenderer text={trimmed.slice(2)} />
              </h2>
            );
          }

          const isBulletList = lines.every((l) => /^\s*[-*]\s+/.test(l));
          if (isBulletList) {
            return (
              <ul key={`${idx}-${bIdx}`} className="list-disc list-inside space-y-1 pl-1">
                {lines.map((l, lIdx) => (
                  <li key={lIdx} className="text-sm">
                    <MixedTextRenderer text={l.replace(/^\s*[-*]\s+/, '')} />
                  </li>
                ))}
              </ul>
            );
          }

          const isOrderedList = lines.every((l) => /^\s*\d+\.\s+/.test(l));
          if (isOrderedList) {
            return (
              <ol key={`${idx}-${bIdx}`} className="list-decimal list-inside space-y-1 pl-1">
                {lines.map((l, lIdx) => (
                  <li key={lIdx} className="text-sm">
                    <MixedTextRenderer text={l.replace(/^\s*\d+\.\s+/, '')} />
                  </li>
                ))}
              </ol>
            );
          }

          return (
            <div key={`${idx}-${bIdx}`} className="text-sm">
              <MixedTextRenderer text={trimmed} />
            </div>
          );
        });
      })}
    </div>
  );
};
