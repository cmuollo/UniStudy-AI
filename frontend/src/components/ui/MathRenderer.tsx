import React, { useEffect, useRef } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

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
  const containerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (containerRef.current) {
      try {
        katex.render(formula, containerRef.current, {
          displayMode,
          throwOnError: false,
          trust: true,
          strict: false,
        });
      } catch (err) {
        console.error('Errore rendering KaTeX:', err);
        containerRef.current.textContent = formula;
      }
    }
  }, [formula, displayMode]);

  if (displayMode) {
    return (
      <div
        ref={containerRef as React.RefObject<HTMLDivElement>}
        className={`math-wrapper ${className}`}
      />
    );
  }

  return (
    <span
      ref={containerRef as React.RefObject<HTMLSpanElement>}
      className={`inline-math-container ${className}`}
    />
  );
};

function normalizeDelimiters(input: string): string {
  return input
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`);
}

interface MixedTextRendererProps {
  text: string;
  className?: string;
}

export const MixedTextRenderer: React.FC<MixedTextRendererProps> = ({
  text,
  className = '',
}) => {
  if (!text) return null;

  const normalized = normalizeDelimiters(text);
  const parts = normalized.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g);

  return (
    <span className={className}>
      {parts.map((part, index) => {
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
            <p key={`${idx}-${bIdx}`} className="text-sm">
              <MixedTextRenderer text={trimmed} />
            </p>
          );
        });
      })}
    </div>
  );
};
