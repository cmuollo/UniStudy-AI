import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DocumentSection, StoredDocument } from '../../../types';
import {
  buildTenPageBookUnits,
  countUsefulDocumentPages,
  getDocumentSectionText,
  renderPdfPageThumbnail,
} from '../../../services/clientParser';
import { MixedTextRenderer } from '../../ui/MathRenderer';
import {
  Cancel01Icon,
  LayersIcon,
} from '@/components/ui/icons';

interface DocumentPreviewModalProps {
  doc: StoredDocument;
  onClose: () => void;
}

interface PdfPageThumbProps {
  blob: Blob;
  pageNum: number;
  isSkipped: boolean;
  cachedSrc?: string;
  onCached: (pageNum: number, dataUrl: string) => void;
}

const PdfPageThumb: React.FC<PdfPageThumbProps> = ({
  blob,
  pageNum,
  isSkipped,
  cachedSrc,
  onCached,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || cachedSrc) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '220px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [cachedSrc]);

  useEffect(() => {
    if (!visible || cachedSrc || failed) return;
    let cancelled = false;

    renderPdfPageThumbnail(blob, pageNum, 0.45)
      .then((url) => {
        if (!cancelled) onCached(pageNum, url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [visible, blob, pageNum, cachedSrc, failed, onCached]);

  return (
    <div
      ref={cardRef}
      className={`relative rounded-2xl border p-1.5 text-left flex flex-col ${
        isSkipped
          ? 'border-border/40 bg-muted/40 opacity-65'
          : 'border-border/60 bg-card'
      }`}
    >
      <div className="relative w-full aspect-[3/4] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center">
        {cachedSrc ? (
          <img
            src={cachedSrc}
            alt={`Pagina ${pageNum}`}
            className="w-full h-full object-contain bg-white"
            loading="lazy"
          />
        ) : failed ? (
          <span className="text-[11px] font-semibold text-muted-foreground px-2 text-center">
            Pag. {pageNum}
          </span>
        ) : (
          <div className="w-full h-full animate-pulse bg-slate-200/80 dark:bg-slate-700/60 flex items-center justify-center">
            <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
              {pageNum}
            </span>
          </div>
        )}

        {isSkipped && (
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-amber-500/90 text-white text-[9px] font-bold">
            Esclusa
          </span>
        )}
      </div>

      <span className="mt-1.5 text-center text-[11px] font-bold text-muted-foreground">
        Pag. {pageNum}
      </span>
    </div>
  );
};

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  doc,
  onClose,
}) => {
  const skippedSet = useMemo(() => new Set(doc.skippedPages || []), [doc.skippedPages]);
  const plannedUnitsCount = useMemo(
    () => (doc.fileType === 'image' ? 1 : buildTenPageBookUnits(doc, 10).length),
    [doc]
  );
  const usefulPagesCount = useMemo(() => countUsefulDocumentPages(doc), [doc]);

  const [thumbCache, setThumbCache] = useState<Record<number, string>>({});
  const THUMBS_PER_PAGE = 24;
  const [thumbWindowStart, setThumbWindowStart] = useState<number>(() => {
    const firstUseful = doc.sections.find((s) => !s.excludedByDefault) || doc.sections[0];
    const startP = firstUseful?.startPage ?? 1;
    return Math.floor((startP - 1) / THUMBS_PER_PAGE) * THUMBS_PER_PAGE + 1;
  });
  const [activeJumpId, setActiveJumpId] = useState<string | null>(null);

  const handleCachedThumb = useMemo(
    () => (pageNum: number, dataUrl: string) => {
      setThumbCache((prev) => {
        if (prev[pageNum]) return prev;
        const keys = Object.keys(prev);
        if (keys.length < 36) {
          return { ...prev, [pageNum]: dataUrl };
        }
        const trimmed: Record<number, string> = {};
        const keepKeys = keys.slice(keys.length - 35);
        for (const k of keepKeys) {
          const numK = Number(k);
          trimmed[numK] = prev[numK];
        }
        trimmed[pageNum] = dataUrl;
        return trimmed;
      });
    },
    []
  );

  const jumpToSection = (sec: DocumentSection) => {
    setActiveJumpId(sec.id);
    setThumbWindowStart(
      Math.floor((Math.max(1, sec.startPage) - 1) / THUMBS_PER_PAGE) * THUMBS_PER_PAGE + 1
    );
  };

  const sectionSnippets = useMemo(() => {
    if (doc.fileType === 'pdf' || doc.fileType === 'image') return {};
    const map: Record<string, string> = {};
    for (const sec of doc.sections) {
      const raw = getDocumentSectionText(doc, sec.id);
      const flat = raw.replace(/\s+/g, ' ').trim();
      if (flat.length <= 220) {
        map[sec.id] = flat;
      } else {
        let cut = flat.slice(0, 220);
        const dollarCount = (cut.match(/(?<!\\)\$/g) || []).length;
        if (dollarCount % 2 === 1) {
          const lastDollar = cut.lastIndexOf('$');
          if (lastDollar > 20) cut = cut.slice(0, lastDollar).trim();
        }
        map[sec.id] = `${cut}…`;
      }
    }
    return map;
  }, [doc]);

  const allPdfPagesArray = useMemo(() => {
    if (doc.fileType !== 'pdf') return [];
    return Array.from({ length: doc.totalPages }, (_, i) => i + 1);
  }, [doc.fileType, doc.totalPages]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4 font-sans">
      <div className="w-full max-w-3xl max-h-[92vh] bg-background border border-border/60 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-4 border-b border-border/40 flex items-center justify-between gap-3 bg-card">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase bg-blue-500/10 text-blue-600 dark:text-blue-400">
                {doc.fileType}
              </span>
              <span className="text-xs font-semibold text-muted-foreground">
                {doc.totalPages} {doc.totalPages === 1 ? 'pagina' : 'pagine'} · {usefulPagesCount} utili
              </span>
            </div>
            <h3 className="font-heading font-extrabold text-base sm:text-lg text-foreground truncate mt-0.5">
              {doc.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi anteprima"
            className="w-9 h-9 rounded-xl bg-muted/70 hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
          >
            <Cancel01Icon size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {doc.fileType === 'pdf' && doc.blob && (
            <div className="space-y-4">
              {doc.sections.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <LayersIcon size={14} className="text-blue-600 dark:text-blue-400" />
                    Vai rapidamente a un capitolo o blocco
                  </span>

                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                    {doc.sections.map((sec) => {
                      const active = activeJumpId === sec.id;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => jumpToSection(sec)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            active
                              ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                              : 'border-border/70 bg-card text-foreground/85 hover:border-blue-400'
                          }`}
                        >
                          <span className="truncate max-w-[200px]">
                            <MixedTextRenderer text={sec.title} />
                          </span>
                          {sec.excludedByDefault && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-bold">
                              Preliminare
                            </span>
                          )}
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-md ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {sec.startPage === sec.endPage
                              ? `p.${sec.startPage}`
                              : `${sec.startPage}–${sec.endPage}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {doc.totalPages > THUMBS_PER_PAGE && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-muted/60 border border-border text-xs">
                  <button
                    type="button"
                    disabled={thumbWindowStart <= 1}
                    onClick={() =>
                      setThumbWindowStart((prev) => Math.max(1, prev - THUMBS_PER_PAGE))
                    }
                    className="px-2.5 py-1 rounded-xl bg-card border border-border font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Precedenti
                  </button>
                  <span className="font-bold text-muted-foreground">
                    Pagine {thumbWindowStart}–
                    {Math.min(doc.totalPages, thumbWindowStart + THUMBS_PER_PAGE - 1)} di{' '}
                    {doc.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={thumbWindowStart + THUMBS_PER_PAGE > doc.totalPages}
                    onClick={() =>
                      setThumbWindowStart((prev) =>
                        Math.min(doc.totalPages, prev + THUMBS_PER_PAGE)
                      )
                    }
                    className="px-2.5 py-1 rounded-xl bg-card border border-border font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Successive
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                {allPdfPagesArray
                  .slice(thumbWindowStart - 1, thumbWindowStart - 1 + THUMBS_PER_PAGE)
                  .map((pageNum) => (
                    <PdfPageThumb
                      key={pageNum}
                      blob={doc.blob!}
                      pageNum={pageNum}
                      isSkipped={skippedSet.has(pageNum)}
                      cachedSrc={thumbCache[pageNum]}
                      onCached={handleCachedThumb}
                    />
                  ))}
              </div>
            </div>
          )}

          {doc.fileType !== 'pdf' && doc.fileType !== 'image' && (
            <div className="space-y-3">
              <span className="text-xs font-bold text-foreground block">
                Sezioni rilevate nel file ({doc.sections.length})
              </span>

              <div className="space-y-2">
                {doc.sections.map((sec) => {
                  const snippet = sectionSnippets[sec.id];
                  return (
                    <div
                      key={sec.id}
                      className="w-full text-left p-3.5 rounded-2xl border border-border/60 bg-card flex items-start gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-foreground truncate">
                            <MixedTextRenderer text={sec.title} />
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {sec.excludedByDefault && (
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">
                                Esclusa
                              </span>
                            )}
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                              ~pp. {sec.startPage}–{sec.endPage}
                            </span>
                          </div>
                        </div>
                        {snippet && (
                          <div className="text-[11px] text-muted-foreground mt-1.5 line-clamp-2 leading-relaxed">
                            <MixedTextRenderer text={snippet} />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {doc.fileType === 'image' && (
            <div className="rounded-2xl border border-border/60 bg-card p-3 flex items-center justify-center">
              {doc.previewDataUrl ? (
                <img
                  src={doc.previewDataUrl}
                  alt={doc.name}
                  className="max-h-80 w-auto rounded-xl object-contain"
                />
              ) : (
                <span className="text-xs text-muted-foreground py-12">
                  Anteprima immagine non disponibile
                </span>
              )}
            </div>
          )}
        </div>

        {/* Footer puramente informativo */}
        <div className="px-4 sm:px-5 py-4 border-t border-border/40 bg-card flex items-center justify-between gap-3">
          <span className="text-xs font-bold text-muted-foreground">
            {plannedUnitsCount}{' '}
            {plannedUnitsCount === 1 ? 'livello previsto' : 'livelli previsti'} nel percorso
          </span>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
          >
            Chiudi anteprima
          </button>
        </div>
      </div>
    </div>
  );
};
