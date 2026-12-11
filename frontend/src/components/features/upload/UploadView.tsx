import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { ingestMaterial, inspectDocumentFile, scrapeUrlText } from '../../../services/api';
import {
  extractSelectedContentClient,
  inspectFileClient,
  supportsClientParsing,
} from '../../../services/clientParser';
import { addMaterial } from '../../../db/db';
import { InspectFileResult } from '../../../types';
import {
  Upload02Icon,
  TextFilesIcon,
  LinkIcon,
  Brain02Icon,
  SparklesIcon,
  CircleAlertIcon,
  Tick01Icon,
  BookOpen01Icon,
} from '@/components/ui/icons';

const ACCEPTED_EXTENSIONS = ['pdf', 'tex', 'md', 'txt', 'docx', 'doc'];
const SERVER_UPLOAD_SAFE_BYTES = 4 * 1024 * 1024; // ~4 MB per endpoint serverless Vercel

export const UploadView: React.FC = () => {
  const { exams, activeExam, setActiveExamId, navigateTo, setActiveMaterial, refreshMaterials } =
    useApp();

  const [targetExamId, setTargetExamId] = useState<string>(() => activeExam?.id || exams[0]?.id || '');
  const [activeTab, setActiveTab] = useState<'file' | 'text' | 'url'>('file');

  const [pastedText, setPastedText] = useState<string>('');
  const [pastedTitle, setPastedTitle] = useState<string>('');
  const [webUrl, setWebUrl] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const [inspecting, setInspecting] = useState<boolean>(false);
  const [inspectProgress, setInspectProgress] = useState<number>(0);
  const [inspected, setInspected] = useState<InspectFileResult | null>(null);
  const [selectionMode, setSelectionMode] = useState<'section' | 'pages'>('section');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [startPage, setStartPage] = useState<number>(1);
  const [endPage, setEndPage] = useState<number>(15);
  const [customChapterTitle, setCustomChapterTitle] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [loadingStep, setLoadingStep] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!targetExamId && exams.length > 0) {
      setTargetExamId(activeExam?.id || exams[0].id);
    }
  }, [exams, activeExam, targetExamId]);

  const loadingMessages = [
    'Estrazione testo dal capitolo selezionato...',
    'Pulizia formule LaTeX / KaTeX e blocchi di codice...',
    'Analisi concetti e dimostrazioni con Gemini 3.8 Flash...',
    'Creazione flashcard SM-2 e quiz stile esame scritto...',
    'Generazione esercizi di completamento e domande orali...',
    'Salvataggio nel tuo spazio locale offline...',
  ];

  useEffect(() => {
    if (!loading) return;
    setLoadingStep(0);
    const interval = setInterval(() => {
      setLoadingStep((prev) => (prev < loadingMessages.length - 1 ? prev + 1 : prev));
    }, 1100);
    return () => clearInterval(interval);
  }, [loading]);

  const processSelectedFile = async (file: File) => {
    setErrorMsg(null);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setErrorMsg(
        `Formato .${ext} non supportato. Carica un file PDF, LaTeX (.tex), Markdown (.md), TXT o DOCX.`
      );
      return;
    }

    if (!supportsClientParsing(file.name) && file.size > SERVER_UPLOAD_SAFE_BYTES) {
      setErrorMsg(
        'I file DOCX superiori a 4 MB non possono essere inviati direttamente al server serverless. Esportalo in PDF (supportato senza limiti di dimensione anche oltre 50 MB) e ricaricalo!'
      );
      return;
    }

    setSelectedFile(file);
    setInspected(null);
    setInspecting(true);
    setInspectProgress(10);

    try {
      const info = supportsClientParsing(file.name)
        ? await inspectFileClient(file, (pct) => setInspectProgress(pct))
        : await inspectDocumentFile(file, (pct) => setInspectProgress(pct));

      setInspected(info);
      const firstSection = info.sections[0];
      if (firstSection) {
        setSelectedSectionId(firstSection.id);
        setStartPage(firstSection.startPage);
        setEndPage(firstSection.endPage);
        const baseName = file.name.replace(/\.[^/.]+$/, '');
        setCustomChapterTitle(info.sections.length > 1 ? firstSection.title : baseName);
      } else {
        setCustomChapterTitle(file.name.replace(/\.[^/.]+$/, ''));
      }
      setSelectionMode('section');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Errore durante l’analisi preliminare del documento.';
      setErrorMsg(message);
    } finally {
      setInspecting(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processSelectedFile(e.target.files[0]);
    }
  };

  const handleSectionSelect = (secId: string) => {
    setSelectedSectionId(secId);
    const sec = inspected?.sections.find((s) => s.id === secId);
    if (sec) {
      setStartPage(sec.startPage);
      setEndPage(sec.endPage);
      setCustomChapterTitle(sec.title);
    }
  };

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const examObj = exams.find((ex) => ex.id === targetExamId) || activeExam || exams[0];
    if (!examObj) {
      setErrorMsg('Crea prima un esame dalla schermata Esami.');
      return;
    }

    let title = '';
    let content = '';
    let useClientExtractedText = false;
    let clientPageCount: number | undefined;
    let clientPageRange: string | undefined;

    if (activeTab === 'file') {
      if (!selectedFile) return;
      if (
        inspected?.fileType === 'pdf' &&
        selectionMode === 'pages' &&
        (startPage < 1 || endPage < startPage || endPage > inspected.totalPages)
      ) {
        setErrorMsg(
          `Intervallo pagine non valido. Inserisci valori tra 1 e ${inspected.totalPages}.`
        );
        return;
      }
      title = customChapterTitle.trim() || selectedFile.name.replace(/\.[^/.]+$/, '');

      if (supportsClientParsing(selectedFile.name)) {
        setLoading(true);
        try {
          const extracted = await extractSelectedContentClient(selectedFile, {
            startPage: inspected?.fileType === 'pdf' ? startPage : undefined,
            endPage: inspected?.fileType === 'pdf' ? endPage : undefined,
            sectionId: selectionMode === 'section' ? selectedSectionId || undefined : undefined,
          });
          content = extracted.text;
          clientPageCount = extracted.pageCount;
          clientPageRange = extracted.pageRange;
          useClientExtractedText = true;
        } catch (err) {
          setLoading(false);
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Impossibile estrarre il testo dal capitolo selezionato.'
          );
          return;
        }
      }
    } else if (activeTab === 'text') {
      if (pastedText.trim().length < 20) {
        setErrorMsg('Incolla almeno 20 caratteri di appunti o testo.');
        return;
      }
      title = pastedTitle.trim() || pastedText.trim().split(/\s+/).slice(0, 5).join(' ') + '...';
      content = pastedText;
    } else {
      if (!webUrl.startsWith('http://') && !webUrl.startsWith('https://')) {
        setErrorMsg('Inserisci un URL valido che inizi con http:// o https://');
        return;
      }
      title = pastedTitle.trim() || webUrl.replace('https://', '').replace('http://', '').split('/')[0];
      setLoading(true);
      try {
        content = await scrapeUrlText(webUrl);
      } catch (err) {
        setLoading(false);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Impossibile leggere il contenuto dalla pagina web.'
        );
        return;
      }
    }

    setLoading(true);

    try {
      const isPdfPages = activeTab === 'file' && inspected?.fileType === 'pdf';
      const material = await ingestMaterial({
        title,
        examId: examObj.id,
        examName: examObj.name,
        rawContent: content,
        sourceType: useClientExtractedText ? 'text' : activeTab,
        file: useClientExtractedText ? undefined : selectedFile || undefined,
        startPage: !useClientExtractedText && isPdfPages ? startPage : undefined,
        endPage: !useClientExtractedText && isPdfPages ? endPage : undefined,
        sectionId:
          !useClientExtractedText && activeTab === 'file' && selectionMode === 'section'
            ? selectedSectionId || undefined
            : undefined,
        pageCount: clientPageCount,
        pageRange: clientPageRange,
      });

      await addMaterial(material);
      setActiveExamId(examObj.id);
      await refreshMaterials();
      setActiveMaterial(material);
      setLoading(false);
      navigateTo('detail');
    } catch (err) {
      console.error(err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Elaborazione non riuscita. Verifica la connessione e riprova.'
      );
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none bg-background font-sans">
        <div className="relative mb-8">
          <div className="absolute inset-0 bg-primary/20 rounded-full blur-2xl bilim-loading-pulse scale-125" />
          <div className="relative w-20 h-20 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary bilim-loading-pulse">
            <Brain02Icon size={40} className="text-primary animate-pulse" />
          </div>
        </div>

        <h2 className="font-heading font-extrabold text-xl text-foreground mb-3 tracking-tight">
          UniStudy sta preparando il capitolo...
        </h2>

        <div className="h-10 overflow-hidden max-w-[300px] mx-auto mb-6">
          <p className="text-sm font-medium text-muted-foreground transition-all">
            {loadingMessages[loadingStep]}
          </p>
        </div>

        <div className="w-56 h-1.5 bg-muted rounded-full overflow-hidden mx-auto">
          <div
            className="h-full bg-primary rounded-full transition-all duration-300"
            style={{ width: `${((loadingStep + 1) / loadingMessages.length) * 100}%` }}
          />
        </div>
      </div>
    );
  }

  const pageSpan = endPage - startPage + 1;

  return (
    <div className="flex-1 p-4 font-sans max-w-md md:max-w-xl mx-auto w-full">
      <div className="mb-5">
        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-1 tracking-tight">
          Carica Nuovo Capitolo
        </h2>
        <p className="text-sm text-muted-foreground">
          Supporta PDF di qualsiasi peso (anche &gt;50 MB e 400+ pagine grazie all’estrazione locale nel browser), LaTeX (.tex), Markdown (.md), TXT e DOCX.
        </p>
      </div>

      {/* SELETTORE ESAME DI DESTINAZIONE */}
      <div className="mb-5 space-y-1.5">
        <label htmlFor="target-exam-select" className="text-xs font-bold text-foreground">
          Esame di destinazione
        </label>
        <select
          id="target-exam-select"
          value={targetExamId}
          onChange={(e) => setTargetExamId(e.target.value)}
          className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground text-sm font-bold focus:outline-none focus:border-primary shadow-sm"
        >
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name} (Obiettivo {ex.targetGrade})
            </option>
          ))}
        </select>
      </div>

      {/* ERROR BANNER */}
      {errorMsg && (
        <div className="mb-5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-start gap-2.5">
          <CircleAlertIcon size={16} className="shrink-0 mt-0.5 text-rose-500" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TABS */}
      <div className="flex p-1 rounded-2xl bg-muted/60 border border-border/20 mb-5 select-none">
        {(
          [
            { key: 'file', label: 'File (PDF / TeX / MD)' },
            { key: 'text', label: 'Testo / Appunti' },
            { key: 'url', label: 'Link Web' },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setErrorMsg(null);
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                isActive
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.key === 'file' && <Upload02Icon size={15} />}
              {tab.key === 'text' && <TextFilesIcon size={15} />}
              {tab.key === 'url' && <LinkIcon size={15} />}
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <form onSubmit={handleIngest} className="space-y-5">
        {activeTab === 'file' && (
          <div className="space-y-4">
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-3xl p-7 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-300 group ${
                selectedFile
                  ? 'border-emerald-500/40 bg-emerald-500/[0.03]'
                  : isDragOver
                  ? 'border-primary bg-primary/5 text-primary scale-[1.01]'
                  : 'border-border hover:border-primary/40 hover:bg-muted/20 text-muted-foreground'
              }`}
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                accept=".pdf,.tex,.md,.txt,.docx,.doc"
                className="hidden"
              />
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 transition-all ${
                  selectedFile
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-muted/80 text-foreground/80'
                }`}
              >
                {selectedFile ? <Tick01Icon size={24} /> : <Upload02Icon size={24} />}
              </div>
              <h3 className="font-heading font-bold text-sm mb-1 text-foreground">
                {selectedFile ? selectedFile.name : 'Seleziona o trascina un file'}
              </h3>
              <p className="text-xs text-muted-foreground max-w-[280px]">
                {selectedFile
                  ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                  : 'PDF (senza limite 4,5 MB), LaTeX (.tex), Markdown (.md), TXT o DOCX'}
              </p>
            </div>

            {inspecting && (
              <div className="p-4 rounded-2xl bg-card border border-border/50 space-y-2">
                <div className="flex justify-between text-xs font-bold text-foreground">
                  <span>Analisi indice e pagine del documento...</span>
                  <span>{inspectProgress}%</span>
                </div>
                <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-200"
                    style={{ width: `${inspectProgress}%` }}
                  />
                </div>
              </div>
            )}

            {inspected && !inspecting && (
              <div className="p-4 rounded-3xl bg-card border border-primary/25 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-primary">
                    <BookOpen01Icon size={16} />
                    <span>
                      Scegli cosa studiare ({inspected.totalPages}{' '}
                      {inspected.fileType === 'pdf' ? 'pagine totali' : 'pagine stimate'})
                    </span>
                  </div>
                </div>

                {inspected.fileType === 'pdf' && (
                  <div className="flex p-1 rounded-xl bg-muted/60 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setSelectionMode('section')}
                      className={`flex-1 py-2 rounded-lg transition-all cursor-pointer ${
                        selectionMode === 'section'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground'
                      }`}
                    >
                      Capitoli rilevati ({inspected.sections.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectionMode('pages')}
                      className={`flex-1 py-2 rounded-lg transition-all cursor-pointer ${
                        selectionMode === 'pages'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground'
                      }`}
                    >
                      Intervallo pagine
                    </button>
                  </div>
                )}

                {selectionMode === 'section' ? (
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {inspected.sections.map((sec) => {
                      const active = selectedSectionId === sec.id;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => handleSectionSelect(sec.id)}
                          className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border/50 hover:border-border bg-background/60 text-muted-foreground'
                          }`}
                        >
                          <span className="text-xs font-bold line-clamp-1">{sec.title}</span>
                          <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-foreground/80">
                            pp. {sec.startPage}–{sec.endPage}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-muted-foreground">
                          Da pagina
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={inspected.totalPages}
                          value={startPage}
                          onChange={(e) => setStartPage(Number(e.target.value) || 1)}
                          className="w-full px-3 py-2.5 rounded-xl border border-border bg-background text-sm font-bold"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-muted-foreground">
                          A pagina
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={inspected.totalPages}
                          value={endPage}
                          onChange={(e) => setEndPage(Number(e.target.value) || 1)}
                          className="w-full px-3 py-2.5 rounded-xl border border-border bg-background text-sm font-bold"
                        />
                      </div>
                    </div>
                    {pageSpan > 35 && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                        <CircleAlertIcon size={13} />
                        Stai selezionando {pageSpan} pagine: per una qualità migliore con Gemini ti consigliamo blocchi da 15–30 pagine.
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-bold text-foreground">
                    Titolo del capitolo da salvare
                  </label>
                  <input
                    type="text"
                    value={customChapterTitle}
                    onChange={(e) => setCustomChapterTitle(e.target.value)}
                    placeholder="es. Cap. 4 · Programmazione Dinamica"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'text' && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="material-title" className="text-xs font-bold text-foreground">
                Titolo Capitolo (Opzionale)
              </label>
              <input
                id="material-title"
                type="text"
                value={pastedTitle}
                onChange={(e) => setPastedTitle(e.target.value)}
                placeholder="es. Teorema di Bayes e Inferenza"
                className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-primary text-sm shadow-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="material-body" className="text-xs font-bold text-foreground">
                Appunti, codice LaTeX o Markdown
              </label>
              <textarea
                id="material-body"
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Incolla qui gli appunti della lezione (anche con formule $...$)..."
                rows={7}
                className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-primary text-sm shadow-sm resize-none"
              />
            </div>
          </div>
        )}

        {activeTab === 'url' && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="material-url-title" className="text-xs font-bold text-foreground">
                Titolo Capitolo (Opzionale)
              </label>
              <input
                id="material-url-title"
                type="text"
                value={pastedTitle}
                onChange={(e) => setPastedTitle(e.target.value)}
                placeholder="es. Dispensa Alberi Bilanciati"
                className="w-full px-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-primary text-sm shadow-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="scrape-url" className="text-xs font-bold text-foreground">
                Indirizzo Pagina Web (URL)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-muted-foreground">
                  <LinkIcon size={18} />
                </div>
                <input
                  id="scrape-url"
                  type="url"
                  value={webUrl}
                  onChange={(e) => setWebUrl(e.target.value)}
                  placeholder="https://it.wikipedia.org/wiki/Albero_rosso-nero"
                  className="w-full pl-10 pr-4 py-3 rounded-2xl border border-border/80 bg-card text-foreground focus:outline-none focus:border-primary text-sm shadow-sm"
                />
              </div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-1 px-1">
                <CircleAlertIcon size={12} />
                UniStudy estrarrà automaticamente il testo didattico principale della pagina.
              </p>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={
            inspecting ||
            (activeTab === 'file' && !selectedFile) ||
            (activeTab === 'text' && pastedText.trim().length < 20) ||
            (activeTab === 'url' && !webUrl.trim())
          }
          className="w-full py-4 bg-primary text-primary-foreground font-bold rounded-2xl shadow-lg hover:scale-[1.01] active:scale-95 disabled:scale-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 select-none cursor-pointer text-sm"
        >
          <SparklesIcon size={18} className="animate-pulse" />
          Genera Pacchetto di Studio AI
        </button>
      </form>
    </div>
  );
};
