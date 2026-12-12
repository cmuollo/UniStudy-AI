import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DocumentSection, LessonMode, StoredDocument } from '../../../types';
import {
  buildTenPageBookUnits,
  countUsefulDocumentPages,
  getDocumentSectionText,
  renderPdfPageThumbnail,
} from '../../../services/clientParser';
import { MixedTextRenderer } from '../../ui/MathRenderer';
import {
  BookOpen01Icon,
  Cancel01Icon,
  CircleAlertIcon,
  LayersIcon,
  SparklesIcon,
  Tick01Icon,
  ZapIcon,
} from '@/components/ui/icons';

export interface DocumentPreviewSelection {
  pages?: number[];
  sectionIds?: string[];
  lessonMode: LessonMode;
  title: string;
}

interface DocumentPreviewModalProps {
  doc: StoredDocument;
  onClose: () => void;
  onConfirmSelection: (selection: DocumentPreviewSelection) => void;
  onCreateFullCoursePath?: (doc: StoredDocument) => void;
}

interface PdfPageThumbProps {
  blob: Blob;
  pageNum: number;
  selected: boolean;
  cachedSrc?: string;
  onCached: (pageNum: number, dataUrl: string) => void;
  onToggle: (pageNum: number) => void;
}

const PdfPageThumb: React.FC<PdfPageThumbProps> = ({
  blob,
  pageNum,
  selected,
  cachedSrc,
  onCached,
  onToggle,
}) => {
  const cardRef = useRef<HTMLButtonElement>(null);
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
    <button
      ref={cardRef}
      type="button"
      onClick={() => onToggle(pageNum)}
      className={`group relative rounded-2xl border-2 p-1.5 text-left transition-all cursor-pointer flex flex-col ${
        selected
          ? 'border-blue-600 bg-blue-500/10 shadow-sm'
          : 'border-border/60 bg-card hover:border-blue-400/60'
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

        <div
          className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-md flex items-center justify-center border transition-all ${
            selected
              ? 'bg-blue-600 border-blue-600 text-white'
              : 'bg-white/90 dark:bg-slate-900/90 border-slate-300 dark:border-slate-600 text-transparent group-hover:border-blue-400'
          }`}
        >
          <Tick01Icon size={12} />
        </div>
      </div>

      <span
        className={`mt-1.5 text-center text-[11px] font-bold ${
          selected ? 'text-blue-700 dark:text-blue-300' : 'text-muted-foreground'
        }`}
      >
        Pag. {pageNum}
      </span>
    </button>
  );
};

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  doc,
  onClose,
  onConfirmSelection,
  onCreateFullCoursePath,
}) => {
  const baseDocTitle = useMemo(() => doc.name.replace(/\.[^/.]+$/, ''), [doc.name]);

  const batchUnitsPreview = useMemo(() => {
    if (doc.fileType === 'image') return [];
    return buildTenPageBookUnits(doc, 10);
  }, [doc]);

  const usefulPagesCount = useMemo(() => countUsefulDocumentPages(doc), [doc]);
  const skippedPagesCount = Math.max(0, doc.totalPages - usefulPagesCount);

  const skippedSet = useMemo(() => new Set(doc.skippedPages || []), [doc.skippedPages]);

  const [selectedPages, setSelectedPages] = useState<number[]>(() => {
    if (doc.fileType !== 'pdf') return [];
    const skip = new Set(doc.skippedPages || []);
    const firstSec = doc.sections.find((s) => !s.excludedByDefault) || doc.sections[0];
    if (firstSec) {
      const end = Math.min(firstSec.endPage, firstSec.startPage + 14);
      const list: number[] = [];
      for (let p = firstSec.startPage; p <= end; p++) {
        if (!skip.has(p)) list.push(p);
      }
      if (list.length > 0) return list;
    }
    const maxDefault = Math.min(doc.totalPages, 10);
    const out: number[] = [];
    for (let p = 1; p <= maxDefault; p++) {
      if (!skip.has(p)) out.push(p);
    }
    return out.length > 0 ? out : [1];
  });

  const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>(() => {
    if (doc.fileType === 'pdf' || doc.fileType === 'image') return [];
    const firstUseful = doc.sections.find((s) => !s.excludedByDefault) || doc.sections[0];
    return firstUseful ? [firstUseful.id] : [];
  });

  const [lessonMode, setLessonMode] = useState<LessonMode>('full');
  const [title, setTitle] = useState<string>(() => {
    const firstUseful = doc.sections.find((s) => !s.excludedByDefault) || doc.sections[0];
    if (firstUseful && doc.sections.length > 1) {
      return firstUseful.title;
    }
    return baseDocTitle;
  });
  const [titleEdited, setTitleEdited] = useState(false);

  const [thumbCache, setThumbCache] = useState<Record<number, string>>({});
  const THUMBS_PER_PAGE = 24;
  const [thumbWindowStart, setThumbWindowStart] = useState<number>(() => {
    const firstUseful = doc.sections.find((s) => !s.excludedByDefault) || doc.sections[0];
    const startP = firstUseful?.startPage ?? 1;
    return Math.floor((startP - 1) / THUMBS_PER_PAGE) * THUMBS_PER_PAGE + 1;
  });

  const handleCachedThumb = useMemo(
    () => (pageNum: number, dataUrl: string) => {
      setThumbCache((prev) => {
        if (prev[pageNum]) return prev;
        const keys = Object.keys(prev);
        if (keys.length < 36) {
          return { ...prev, [pageNum]: dataUrl };
        }
        // Evict oldest cached thumbnails to protect iOS Safari memory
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

  const selectedPageSet = useMemo(() => new Set(selectedPages), [selectedPages]);

  const togglePage = (pageNum: number) => {
    setSelectedPages((prev) => {
      const exists = prev.includes(pageNum);
      const next = exists ? prev.filter((p) => p !== pageNum) : [...prev, pageNum];
      return next.sort((a, b) => a - b);
    });
  };

  const isSectionSelected = (sec: DocumentSection): boolean => {
    for (let p = sec.startPage; p <= sec.endPage; p++) {
      if (!selectedPageSet.has(p)) return false;
    }
    return sec.endPage >= sec.startPage;
  };

  const togglePdfSection = (sec: DocumentSection) => {
    const allIn = isSectionSelected(sec);
    setSelectedPages((prev) => {
      const set = new Set(prev);
      for (let p = sec.startPage; p <= sec.endPage; p++) {
        if (allIn) set.delete(p);
        else set.add(p);
      }
      return Array.from(set).sort((a, b) => a - b);
    });
    if (!allIn && !titleEdited) {
      setTitle(sec.title);
    }
    setThumbWindowStart(
      Math.floor((Math.max(1, sec.startPage) - 1) / THUMBS_PER_PAGE) * THUMBS_PER_PAGE + 1
    );
  };

  const selectAllPdfPages = () => {
    const all: number[] = [];
    for (let p = 1; p <= doc.totalPages; p++) {
      if (!skippedSet.has(p)) all.push(p);
    }
    setSelectedPages(
      all.length > 0 ? all : Array.from({ length: doc.totalPages }, (_, i) => i + 1)
    );
    if (!titleEdited) setTitle(baseDocTitle);
  };

  const clearPdfPages = () => {
    setSelectedPages([]);
  };

  const toggleTextSection = (sec: DocumentSection) => {
    setSelectedSectionIds((prev) => {
      const exists = prev.includes(sec.id);
      const next = exists ? prev.filter((id) => id !== sec.id) : [...prev, sec.id];
      if (!exists && !titleEdited && next.length === 1) {
        setTitle(sec.title);
      }
      return next;
    });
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
        // Evita di tagliare a metà una formula $...$ o $$...$$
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

  const canConfirm = useMemo(() => {
    if (!title.trim()) return false;
    if (doc.fileType === 'pdf') return selectedPages.length > 0;
    if (doc.fileType === 'image') return true;
    return selectedSectionIds.length > 0;
  }, [title, doc.fileType, selectedPages.length, selectedSectionIds.length]);

  const handleConfirm = () => {
    if (!canConfirm) return;
    if (doc.fileType === 'pdf') {
      onConfirmSelection({
        pages: selectedPages,
        lessonMode,
        title: title.trim(),
      });
    } else if (doc.fileType === 'image') {
      onConfirmSelection({
        pages: [1],
        sectionIds: ['sec_1'],
        lessonMode,
        title: title.trim(),
      });
    } else {
      onConfirmSelection({
        sectionIds: selectedSectionIds,
        lessonMode,
        title: title.trim(),
      });
    }
  };

  const allPdfPagesArray = useMemo(() => {
    if (doc.fileType !== 'pdf') return [];
    return Array.from({ length: doc.totalPages }, (_, i) => i + 1);
  }, [doc.fileType, doc.totalPages]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4 font-sans">
      <div className="w-full max-w-3xl max-h-[92vh] bg-background border border-border/60 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border/40 flex items-center justify-between gap-3 bg-card">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase bg-blue-500/10 text-blue-600 dark:text-blue-400">
                {doc.fileType}
              </span>
              <span className="text-xs font-semibold text-muted-foreground">
                {doc.totalPages} {doc.totalPages === 1 ? 'pagina' : 'pagine'}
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
          {onCreateFullCoursePath &&
            doc.fileType !== 'image' &&
            (doc.totalPages >= 11 || batchUnitsPreview.length >= 2) && (
              <div className="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/30 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400 block">
                      Importazione automatica libro intero
                    </span>
                    <h4 className="font-heading font-extrabold text-sm text-foreground mt-0.5">
                      {batchUnitsPreview.length} livelli pronti (~10 pagine per livello)
                    </h4>
                    <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                      {usefulPagesCount} pagine di studio selezionate
                      {skippedPagesCount > 0
                        ? `, ${skippedPagesCount} pagine preliminari o bibliografiche escluse automaticamente`
                        : ''}
                      . Generi lezioni e quiz solo quando apri un livello.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onCreateFullCoursePath(doc)}
                  className="w-full py-3 px-4 arcade-btn text-xs flex items-center justify-center gap-2"
                >
                  <LayersIcon size={15} />
                  <span>Crea tutto il percorso (blocchi da 10 pagine)</span>
                </button>
              </div>
            )}

          {/* Titolo lezione + Modalità */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="preview-lesson-title"
                className="text-xs font-bold text-foreground block"
              >
                Titolo della lezione
              </label>
              <input
                id="preview-lesson-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleEdited(true);
                }}
                placeholder="es. Cap. 3 · Equazioni Differenziali"
                className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-card text-sm font-semibold text-foreground focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-bold text-foreground block">
                Formato della lezione
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLessonMode('mini')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    lessonMode === 'mini'
                      ? 'border-amber-500 bg-amber-500/10 text-foreground'
                      : 'border-border/60 bg-card text-muted-foreground hover:border-border'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold">
                    <ZapIcon
                      size={14}
                      className={lessonMode === 'mini' ? 'text-amber-500' : ''}
                    />
                    <span>Minilezione</span>
                  </div>
                  <span className="text-[10px] opacity-80 block mt-0.5">
                    Sintesi rapida (~5 min)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setLessonMode('full')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    lessonMode === 'full'
                      ? 'border-blue-600 bg-blue-500/10 text-foreground'
                      : 'border-border/60 bg-card text-muted-foreground hover:border-border'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold">
                    <BookOpen01Icon
                      size={14}
                      className={lessonMode === 'full' ? 'text-blue-600 dark:text-blue-400' : ''}
                    />
                    <span>Completa</span>
                  </div>
                  <span className="text-[10px] opacity-80 block mt-0.5">
                    Studio approfondito
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Contenuto specifico per tipo file */}
          {doc.fileType === 'pdf' && doc.blob && (
            <div className="space-y-4">
              {doc.sections.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <LayersIcon size={14} className="text-blue-600 dark:text-blue-400" />
                      Selezione rapida per capitolo o blocco
                    </span>
                    <div className="flex items-center gap-2 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={selectAllPdfPages}
                        className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Tutte
                      </button>
                      <span className="text-border">·</span>
                      <button
                        type="button"
                        onClick={clearPdfPages}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Nessuna
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
                    {doc.sections.map((sec) => {
                      const active = isSectionSelected(sec);
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => togglePdfSection(sec)}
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
                              Scartata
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

              {selectedPages.length > (doc.sourceCategory === 'handwritten' ? 12 : 35) && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
                  <CircleAlertIcon size={15} className="shrink-0 mt-0.5 text-amber-500" />
                  <span>
                    Hai selezionato {selectedPages.length} pagine: per lezioni più chiare e dettagliate conviene lavorare su blocchi da{' '}
                    {doc.sourceCategory === 'handwritten' ? '4–10' : '15–30'} pagine alla volta.
                  </span>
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
                    Anteprima pp. {thumbWindowStart}–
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
                      selected={selectedPageSet.has(pageNum)}
                      cachedSrc={thumbCache[pageNum]}
                      onCached={handleCachedThumb}
                      onToggle={togglePage}
                    />
                  ))}
              </div>
            </div>
          )}

          {doc.fileType !== 'pdf' && doc.fileType !== 'image' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">
                  Seleziona le sezioni da includere ({doc.sections.length})
                </span>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setSelectedSectionIds(doc.sections.map((s) => s.id))}
                    className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Tutte
                  </button>
                  <span className="text-border">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSectionIds([])}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Nessuna
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {doc.sections.map((sec) => {
                  const active = selectedSectionIds.includes(sec.id);
                  const snippet = sectionSnippets[sec.id];
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => toggleTextSection(sec)}
                      className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3 ${
                        active
                          ? 'border-blue-600 bg-blue-500/[0.06]'
                          : 'border-border/60 bg-card hover:border-blue-400/50'
                      }`}
                    >
                      <div
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                          active
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-border bg-background text-transparent'
                        }`}
                      >
                        <Tick01Icon size={12} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-foreground truncate">
                            <MixedTextRenderer text={sec.title} />
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {sec.excludedByDefault && (
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">
                                Scartata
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
                    </button>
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

        {/* Footer */}
        <div className="px-5 py-4 border-t border-border/40 bg-card flex items-center justify-between gap-3">
          <div className="text-xs font-bold text-muted-foreground">
            {doc.fileType === 'pdf' && (
              <span>
                {selectedPages.length}{' '}
                {selectedPages.length === 1 ? 'pagina selezionata' : 'pagine selezionate'}
              </span>
            )}
            {doc.fileType !== 'pdf' && doc.fileType !== 'image' && (
              <span>
                {selectedSectionIds.length}{' '}
                {selectedSectionIds.length === 1 ? 'sezione selezionata' : 'sezioni selezionate'}
              </span>
            )}
            {doc.fileType === 'image' && <span>1 pagina selezionata</span>}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl border border-border/70 text-xs font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={handleConfirm}
              className="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <SparklesIcon size={15} />
              Genera lezione
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
