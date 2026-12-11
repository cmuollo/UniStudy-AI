import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import {
  addMaterial,
  getCatalogCourses,
  saveCatalogCourse,
  saveDocument,
  saveExam,
} from '../../../db/db';
import { inspectFileToStoredDocument } from '../../../services/clientParser';
import {
  CatalogCourse,
  DifficultyLevel,
  Exam,
  LessonMode,
  Material,
  SourceCategory,
  StoredDocument,
} from '../../../types';
import { DocumentPreviewModal } from '../upload/DocumentPreviewModal';
import { GradeDial } from './GradeDial';
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  BookOpen01Icon,
  Calendar01Icon,
  PlusSignIcon,
  SparklesIcon,
  Tick01Icon,
  Trash01Icon,
  Upload02Icon,
} from '@/components/ui/icons';

interface DraftUnit {
  id: string;
  title: string;
  pageCount: number;
  pageRange: string;
  lessonMode: LessonMode;
  difficultyLevel: DifficultyLevel;
  alreadyStudied: boolean;
  documentId?: string;
  selectedPages?: number[];
  selectedSectionIds?: string[];
  sourceText?: string;
}

function isoDateOffset(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().split('T')[0];
}

function buildPageArray(start: number, end: number): number[] {
  const arr: number[] = [];
  for (let p = start; p <= end; p++) arr.push(p);
  return arr;
}

const SOURCE_OPTIONS: { id: SourceCategory; label: string; desc: string }[] = [
  { id: 'book', label: 'Libri o Dispense', desc: 'Testi estesi divisi per capitoli' },
  { id: 'slides', label: 'Slide', desc: 'Presentazioni divise in blocchi tematici' },
  { id: 'handwritten', label: 'Appunti manoscritti', desc: 'Pagine o foto di quaderni' },
];

const DIFFICULTY_OPTIONS: { id: DifficultyLevel; label: string }[] = [
  { id: 'base', label: 'Base' },
  { id: 'intermedio', label: 'Intermedio' },
  { id: 'avanzato', label: 'Avanzato' },
];

export const ExamWizardView: React.FC = () => {
  const {
    studentName,
    setActiveExamId,
    refreshExams,
    refreshMaterials,
    navigateTo,
    goBack,
  } = useApp();

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [draftExamId] = useState<string>(
    () => `exam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  );

  // Step 1: Materia & Catalogo UNISA
  const [catalog, setCatalog] = useState<CatalogCourse[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [curriculumFilter, setCurriculumFilter] = useState<string>('Tutti');
  const [selectedCourse, setSelectedCourse] = useState<CatalogCourse | null>(null);
  const [customExamName, setCustomExamName] = useState('');
  const [saveToCatalog, setSaveToCatalog] = useState(true);

  // Step 2: Scadenza
  const [deadlineChoice, setDeadlineChoice] = useState<'1' | '3' | '10' | 'custom'>('10');
  const [writtenDate, setWrittenDate] = useState<string>(() => isoDateOffset(10));
  const [oralDate, setOralDate] = useState<string>('');

  // Step 3: Obiettivo voto
  const [targetGrade, setTargetGrade] = useState<string>('28');

  // Step 4: Caricamento materiale multi-file
  const [sourceCategory, setSourceCategory] = useState<SourceCategory>('book');
  const [uploadedDocs, setUploadedDocs] = useState<StoredDocument[]>([]);
  const [parsingFiles, setParsingFiles] = useState(false);
  const [parseProgress, setParseProgress] = useState(0);
  const [previewDoc, setPreviewDoc] = useState<StoredDocument | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 5: Bozza & Calibrazione
  const [globalDifficulty, setGlobalDifficulty] = useState<DifficultyLevel>('intermedio');
  const [draftUnits, setDraftUnits] = useState<DraftUnit[]>([]);
  const [newUnitTitle, setNewUnitTitle] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getCatalogCourses().then(setCatalog).catch(console.error);
  }, []);

  const curriculaList = useMemo(() => {
    const preferredOrder = [
      '1° Anno Comune',
      'Artificial Intelligence and Intelligent Robotics',
      'Cybersecurity',
      'Enterprise Software Architectures',
      'IoT and Embedded Systems',
      'A scelta (Tutti i Curricula)',
    ];
    const present = new Set<string>();
    catalog.forEach((c) => c.curricula?.forEach((cur) => present.add(cur)));
    const ordered: string[] = [];
    for (const item of preferredOrder) {
      if (present.has(item)) {
        ordered.push(item);
        present.delete(item);
      }
    }
    return ['Tutti', ...ordered, ...Array.from(present).sort((a, b) => a.localeCompare(b, 'it'))];
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((c) => {
      const matchesCurr =
        curriculumFilter === 'Tutti' || c.curricula.includes(curriculumFilter);
      const matchesQ =
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.code && c.code.toLowerCase().includes(q));
      return matchesCurr && matchesQ;
    });
  }, [catalog, searchQuery, curriculumFilter]);

  const examName = selectedCourse ? selectedCourse.name : customExamName.trim();

  const deadlineDays = useMemo(() => {
    if (!writtenDate) return 10;
    const target = new Date(`${writtenDate}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.max(1, Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)));
  }, [writtenDate]);

  const handleSelectDeadlinePreset = (preset: '1' | '3' | '10' | 'custom') => {
    setDeadlineChoice(preset);
    if (preset === '1') setWrittenDate(isoDateOffset(1));
    else if (preset === '3') setWrittenDate(isoDateOffset(3));
    else if (preset === '10') setWrittenDate(isoDateOffset(10));
  };

  const handleFilesAdded = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setParsingFiles(true);
    setParseProgress(5);

    try {
      const fileArray = Array.from(files);
      const createdDocs: StoredDocument[] = [];
      for (let i = 0; i < fileArray.length; i++) {
        const file = fileArray[i];
        const doc = await inspectFileToStoredDocument(
          file,
          draftExamId,
          sourceCategory,
          (pct) => {
            const overall = Math.round(((i + pct / 100) / fileArray.length) * 100);
            setParseProgress(overall);
          },
          examName || 'Esame Universitario'
        );
        createdDocs.push(doc);
      }
      setUploadedDocs((prev) => [...prev, ...createdDocs]);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Impossibile leggere uno dei file selezionati.'
      );
    } finally {
      setParsingFiles(false);
      setParseProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const buildInitialDraftUnits = () => {
    if (draftUnits.length > 0) return;

    const generated: DraftUnit[] = [];
    for (const doc of uploadedDocs) {
      const usefulSections = (doc.sections || []).filter((sec) => !sec.excludedByDefault);
      const sourceSections = usefulSections.length > 0 ? usefulSections : doc.sections || [];
      if (sourceSections.length > 0) {
        sourceSections.slice(0, 20).forEach((sec) => {
          const span = Math.max(1, sec.endPage - sec.startPage + 1);
          generated.push({
            id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: sec.title,
            pageCount: span,
            pageRange:
              doc.fileType === 'pdf'
                ? `pp. ${sec.startPage}–${sec.endPage}`
                : `${span} pag.`,
            lessonMode: span <= 10 ? 'mini' : 'full',
            difficultyLevel: globalDifficulty,
            alreadyStudied: false,
            documentId: doc.id,
            selectedPages:
              doc.fileType === 'pdf' ? buildPageArray(sec.startPage, sec.endPage) : undefined,
            selectedSectionIds: doc.fileType !== 'pdf' ? [sec.id] : undefined,
          });
        });
      } else {
        generated.push({
          id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: doc.name.replace(/\.[^/.]+$/, ''),
          pageCount: Math.max(1, doc.totalPages),
          pageRange: `pp. 1–${Math.max(1, doc.totalPages)}`,
          lessonMode: doc.totalPages <= 10 ? 'mini' : 'full',
          difficultyLevel: globalDifficulty,
          alreadyStudied: false,
          documentId: doc.id,
          selectedPages:
            doc.fileType === 'pdf'
              ? buildPageArray(1, Math.max(1, doc.totalPages))
              : undefined,
        });
      }
    }

    if (generated.length === 0) {
      generated.push(
        {
          id: `unit_${Date.now()}_1`,
          title: 'Modulo 1 · Fondamenti e Definizioni',
          pageCount: 15,
          pageRange: '15 pag.',
          lessonMode: 'mini',
          difficultyLevel: globalDifficulty,
          alreadyStudied: false,
        },
        {
          id: `unit_${Date.now()}_2`,
          title: 'Modulo 2 · Teoremi e Applicazioni',
          pageCount: 20,
          pageRange: '20 pag.',
          lessonMode: 'full',
          difficultyLevel: globalDifficulty,
          alreadyStudied: false,
        }
      );
    }

    setDraftUnits(generated);
  };

  const handleGoToStep5 = () => {
    buildInitialDraftUnits();
    setStep(5);
  };

  const handleApplyGlobalDifficulty = (level: DifficultyLevel) => {
    setGlobalDifficulty(level);
    setDraftUnits((prev) => prev.map((u) => ({ ...u, difficultyLevel: level })));
  };

  const handleConfirmPreview = (selection: {
    pages?: number[];
    sectionIds?: string[];
    lessonMode: LessonMode;
    title: string;
  }) => {
    if (!previewDoc) return;
    const count =
      selection.pages?.length ||
      (selection.sectionIds?.length ? selection.sectionIds.length * 6 : previewDoc.totalPages);
    const pageRange =
      selection.pages && selection.pages.length > 0
        ? selection.pages.length === 1
          ? `p. ${selection.pages[0]}`
          : `pp. ${selection.pages[0]}–${selection.pages[selection.pages.length - 1]}`
        : `${count} pag.`;

    setDraftUnits((prev) => [
      ...prev,
      {
        id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: selection.title,
        pageCount: Math.max(1, count),
        pageRange,
        lessonMode: selection.lessonMode,
        difficultyLevel: globalDifficulty,
        alreadyStudied: false,
        documentId: previewDoc.id,
        selectedPages: selection.pages,
        selectedSectionIds: selection.sectionIds,
      },
    ]);
    setPreviewDoc(null);
  };

  const handleAddManualUnit = () => {
    if (!newUnitTitle.trim()) return;
    setDraftUnits((prev) => [
      ...prev,
      {
        id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: newUnitTitle.trim(),
        pageCount: 12,
        pageRange: '12 pag.',
        lessonMode: 'mini',
        difficultyLevel: globalDifficulty,
        alreadyStudied: false,
      },
    ]);
    setNewUnitTitle('');
  };

  const handleFinishWizard = async () => {
    if (!examName || saving) return;
    setSaving(true);
    try {
      // Se è un esame personalizzato e l'utente vuole salvarlo nel catalogo
      if (!selectedCourse && saveToCatalog && customExamName.trim()) {
        const newCourse: CatalogCourse = {
          id: `custom_${Date.now()}`,
          name: customExamName.trim(),
          curricula: ['Personalizzato'],
          isCustom: true,
        };
        await saveCatalogCourse(newCourse);
      }

      const totalPages = Math.max(
        20,
        draftUnits.reduce((acc, u) => acc + (u.pageCount || 12), 0)
      );

      const newExam: Exam = {
        id: draftExamId,
        name: examName,
        code: selectedCourse?.code,
        cfu: selectedCourse?.cfu,
        curriculum: selectedCourse?.curricula?.[0],
        writtenDate: writtenDate || null,
        oralDate: oralDate || null,
        targetGrade,
        totalPages,
        knowledgeLevel: globalDifficulty,
        deadlineDays,
        color: 'blue',
        createdAt: Date.now(),
      };

      await saveExam(newExam);

      for (const doc of uploadedDocs) {
        await saveDocument(doc);
      }

      // Ordina spostando le unità già studiate in fondo come ripasso veloce
      const ordered = [
        ...draftUnits.filter((u) => !u.alreadyStudied),
        ...draftUnits.filter((u) => u.alreadyStudied),
      ];

      for (let i = 0; i < ordered.length; i++) {
        const u = ordered[i];
        const unitMaterial: Material = {
          id: `mat_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
          examId: draftExamId,
          title: u.title,
          summary: u.alreadyStudied
            ? 'Argomento già studiato: pronto per un ripasso mirato.'
            : 'Unità del tuo percorso di studio pronta per essere esplorata.',
          concepts: [],
          flashcards: [],
          quiz: [],
          clozeItems: [],
          oralQuestions: [],
          pageRange: u.pageRange,
          pageCount: u.pageCount,
          completed: false,
          unitOrder: i + 1,
          lessonMode: u.lessonMode,
          difficultyLevel: u.difficultyLevel,
          alreadyStudied: u.alreadyStudied,
          documentIds: u.documentId ? [u.documentId] : [],
          selectedPages: u.selectedPages,
          selectedSectionIds: u.selectedSectionIds,
          isPlannedOnly: true,
          errorsCount: 0,
          createdAt: Date.now() + i,
        };
        await addMaterial(unitMaterial);
      }

      await refreshExams();
      await refreshMaterials();
      setActiveExamId(draftExamId);
      navigateTo('detail');
    } catch (err) {
      console.error('Errore salvataggio esame:', err);
      alert('Impossibile completare la creazione dell’esame.');
    } finally {
      setSaving(false);
    }
  };

  const totalDraftPages = draftUnits
    .filter((u) => !u.alreadyStudied)
    .reduce((acc, u) => acc + u.pageCount, 0);
  const dailyPagesLoad =
    totalDraftPages > 0 ? Math.max(4, Math.ceil(totalDraftPages / Math.max(1, deadlineDays))) : 0;

  return (
    <div className="flex-1 p-4 md:p-6 max-w-md md:max-w-2xl mx-auto w-full min-w-0 font-sans space-y-5 safe-page-bottom overflow-x-clip">
      {/* Barra progresso Wizard */}
      <div className="space-y-2 select-none">
        <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2 | 3 | 4 | 5) : goBack())}
            className="flex items-center gap-1 text-foreground hover:text-primary transition-colors cursor-pointer"
          >
            <ArrowLeft01Icon size={15} />
            <span>{step > 1 ? 'Indietro' : 'Dashboard'}</span>
          </button>
          <span>Passo {step} di 5</span>
        </div>
        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-300"
            style={{ width: `${(step / 5) * 100}%` }}
          />
        </div>
      </div>

      {/* STEP 1: MATERIA */}
      {step === 1 && (
        <div className="space-y-4">
          <div>
            <h2 className="font-heading font-extrabold text-2xl text-foreground tracking-tight">
              {studentName ? `Ciao ${studentName}, quale esame prepari?` : 'Quale esame prepari?'}
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Scegli un insegnamento dal catalogo o inseriscine uno nuovo.
            </p>
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (selectedCourse && e.target.value !== selectedCourse.name) {
                setSelectedCourse(null);
              }
            }}
            placeholder="Cerca esame (es. Machine Learning, Cybersecurity...)"
            className="w-full max-w-full min-w-0 box-border px-4 py-3 rounded-2xl border border-border bg-card text-sm font-medium focus:outline-none focus:border-primary"
          />

          {/* Filtro curriculum */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {curriculaList.map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setCurriculumFilter(cur)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  curriculumFilter === cur
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-muted-foreground border-border/60 hover:text-foreground'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>

          {/* Lista insegnamenti */}
          <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
            {filteredCatalog.map((course) => {
              const isSelected = selectedCourse?.id === course.id;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => {
                    setSelectedCourse(course);
                    setCustomExamName('');
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border/50 bg-card hover:border-border text-foreground'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="block text-sm font-bold truncate">{course.name}</span>
                    <span className="block text-[11px] text-muted-foreground truncate">
                      {[
                        course.year,
                        course.code,
                        course.cfu ? `${course.cfu} CFU` : '',
                        course.semester,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  {isSelected && <Tick01Icon size={18} className="text-primary shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Inserimento manuale */}
          <div className="p-4 rounded-2xl bg-card border border-border/50 space-y-2.5">
            <label className="text-xs font-bold text-foreground block">
              Oppure inserisci un esame personalizzato
            </label>
            <input
              type="text"
              value={customExamName}
              onChange={(e) => {
                setCustomExamName(e.target.value);
                if (e.target.value.trim()) setSelectedCourse(null);
              }}
              placeholder="Nome dell'esame..."
              className="w-full max-w-full min-w-0 box-border px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
            />
            {customExamName.trim() && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToCatalog}
                  onChange={(e) => setSaveToCatalog(e.target.checked)}
                  className="rounded"
                />
                <span>Salva anche nel catalogo esami per i prossimi corsi</span>
              </label>
            )}
          </div>

          <button
            type="button"
            disabled={!examName}
            onClick={() => setStep(2)}
            className="w-full py-3.5 arcade-btn disabled:opacity-40 flex items-center justify-center gap-2 text-sm"
          >
            <span>Continua</span>
            <ArrowRight01Icon size={16} />
          </button>
        </div>
      )}

      {/* STEP 2: SCADENZA */}
      {step === 2 && (
        <div className="space-y-5">
          <div>
            <h2 className="font-heading font-extrabold text-2xl text-foreground tracking-tight">
              Tra quanti giorni hai l’esame di {examName}?
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Calcoleremo automaticamente il ritmo giornaliero migliore per arrivarci pronto.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { id: '1' as const, label: 'Domani', sub: isoDateOffset(1) },
              { id: '3' as const, label: 'Tra 3 giorni', sub: isoDateOffset(3) },
              { id: '10' as const, label: 'Prossimi 10 giorni', sub: isoDateOffset(10) },
              { id: 'custom' as const, label: 'Scegli dal calendario', sub: 'Data personalizzata' },
            ].map((opt) => {
              const active = deadlineChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectDeadlinePreset(opt.id)}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                    active
                      ? 'border-primary bg-primary/10 text-foreground shadow-sm'
                      : 'border-border/60 bg-card hover:border-border text-foreground'
                  }`}
                >
                  <div>
                    <span className="block text-sm font-bold">{opt.label}</span>
                    <span className="block text-xs text-muted-foreground mt-0.5">{opt.sub}</span>
                  </div>
                  <Calendar01Icon size={18} className={active ? 'text-primary' : 'text-muted-foreground'} />
                </button>
              );
            })}
          </div>

          {deadlineChoice === 'custom' && (
            <div className="p-4 rounded-2xl bg-card border border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-full min-w-0">
              <div className="space-y-1 min-w-0">
                <label htmlFor="wizard-written-date" className="text-xs font-bold text-foreground block">
                  Data Prova Scritta
                </label>
                <input
                  id="wizard-written-date"
                  type="date"
                  value={writtenDate}
                  onChange={(e) => setWrittenDate(e.target.value)}
                  onClick={(e) => {
                    try {
                      (e.currentTarget as HTMLInputElement).showPicker?.();
                    } catch {
                      // Browser senza showPicker programmato
                    }
                  }}
                  className="w-full max-w-full min-w-0 box-border px-3 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1 min-w-0">
                <label htmlFor="wizard-oral-date" className="text-xs font-bold text-foreground block">
                  Data Orale
                </label>
                <input
                  id="wizard-oral-date"
                  type="date"
                  value={oralDate}
                  onChange={(e) => setOralDate(e.target.value)}
                  onClick={(e) => {
                    try {
                      (e.currentTarget as HTMLInputElement).showPicker?.();
                    } catch {
                      // Browser senza showPicker programmato
                    }
                  }}
                  className="w-full max-w-full min-w-0 box-border px-3 py-2.5 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setStep(3)}
            className="w-full py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Continua</span>
            <ArrowRight01Icon size={16} />
          </button>
        </div>
      )}

      {/* STEP 3: OBIETTIVO VOTO (ROTELLINA) */}
      {step === 3 && (
        <div className="space-y-5 text-center">
          <div>
            <h2 className="font-heading font-extrabold text-2xl text-foreground tracking-tight">
              Quale risultato punti a ottenere?
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Calibreremo domande, dimostrazioni e simulazioni orali sul tuo obiettivo.
            </p>
          </div>

          <div className="py-2 flex justify-center">
            <GradeDial value={targetGrade} onChange={setTargetGrade} />
          </div>

          <button
            type="button"
            onClick={() => setStep(4)}
            className="w-full py-3.5 arcade-btn text-sm flex items-center justify-center gap-2"
          >
            <span>Conferma {targetGrade} e continua</span>
            <ArrowRight01Icon size={16} />
          </button>
        </div>
      )}

      {/* STEP 4: CARICAMENTO MATERIALE */}
      {step === 4 && (
        <div className="space-y-4">
          <div>
            <h2 className="font-heading font-extrabold text-2xl text-foreground tracking-tight">
              Carica i tuoi materiali
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Puoi aggiungere più file insieme e scegliere capitoli o singole pagine.
            </p>
          </div>

          {/* 3 Tipologie Sorgente */}
          <div className="grid grid-cols-3 gap-2">
            {SOURCE_OPTIONS.map((opt) => {
              const active = sourceCategory === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceCategory(opt.id)}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border/60 bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="block text-xs font-bold leading-snug">{opt.label}</span>
                  <span className="block text-[10px] opacity-80 mt-0.5 leading-tight">
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>

          {uploadError && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
              {uploadError}
            </div>
          )}

          {/* Dropzone Multi-File */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-border hover:border-primary/50 rounded-3xl p-6 text-center cursor-pointer transition-all bg-card/50"
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.tex,.docx,.doc,.md,.txt,.png,.jpg,.jpeg,.webp"
              onChange={(e) => handleFilesAdded(e.target.files)}
              className="hidden"
            />
            <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-2.5">
              <Upload02Icon size={22} />
            </div>
            <p className="text-sm font-bold text-foreground">
              Tocca per selezionare uno o più file
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              PDF, LaTeX, Word, Markdown, testo o foto di appunti
            </p>
          </div>

          {parsingFiles && (
            <div className="p-3.5 rounded-2xl bg-card border border-border/50 space-y-1.5">
              <div className="flex justify-between text-xs font-bold">
                <span>Lettura documenti in corso...</span>
                <span>{parseProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${parseProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Elenco file aggiunti */}
          {uploadedDocs.length > 0 && (
            <div className="space-y-2">
              {uploadedDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="p-3 rounded-2xl bg-card border border-border/60 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-foreground truncate">{doc.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {doc.totalPages} {doc.totalPages === 1 ? 'pagina' : 'pagine'} ·{' '}
                      {doc.sections.length} sezioni
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(doc)}
                    className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-bold cursor-pointer shrink-0"
                  >
                    Anteprima
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setUploadedDocs((prev) => prev.filter((d) => d.id !== doc.id))
                    }
                    className="p-1.5 rounded-xl text-muted-foreground hover:text-rose-500 cursor-pointer shrink-0"
                    aria-label="Rimuovi documento"
                  >
                    <Trash01Icon size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleGoToStep5}
              className="flex-1 py-3.5 rounded-2xl bg-muted text-foreground font-bold text-xs cursor-pointer"
            >
              {uploadedDocs.length === 0 ? 'Salta per ora' : 'Salta selezione'}
            </button>
            <button
              type="button"
              onClick={handleGoToStep5}
              className="flex-[2] py-3.5 arcade-btn text-sm flex items-center justify-center gap-2"
            >
              <span>Genera bozza piano</span>
              <ArrowRight01Icon size={16} />
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: CALIBRAZIONE CONOSCENZA & BOZZA PIANO */}
      {step === 5 && (
        <div className="space-y-4">
          <div>
            <h2 className="font-heading font-extrabold text-2xl text-foreground tracking-tight">
              Calibra la tua preparazione
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Indica cosa sai già e il livello di partenza: adatteremo esercizi e carico giornaliero.
            </p>
          </div>

          {/* Riepilogo Ritmo Calcolato */}
          <div className="p-4 rounded-2xl bg-primary/10 border border-primary/25 flex items-center justify-between">
            <div>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-primary">
                Ritmo suggerito
              </span>
              <span className="text-sm font-extrabold text-foreground">
                ~{dailyPagesLoad} pagine al giorno per {deadlineDays}{' '}
                {deadlineDays === 1 ? 'giorno' : 'giorni'}
              </span>
            </div>
            <SparklesIcon size={20} className="text-primary shrink-0" />
          </div>

          {/* Livello globale rapido */}
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-foreground block">
              Livello di conoscenza iniziale
            </span>
            <div className="grid grid-cols-3 gap-2">
              {DIFFICULTY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleApplyGlobalDifficulty(opt.id)}
                  className={`py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    globalDifficulty === opt.id
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card text-muted-foreground border-border/60 hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Unità del piano */}
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {draftUnits.map((unit) => (
              <div
                key={unit.id}
                className="p-3.5 rounded-2xl bg-card border border-border/60 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground line-clamp-1">{unit.title}</p>
                    <span className="text-[11px] text-muted-foreground">
                      {unit.pageRange} · {unit.lessonMode === 'mini' ? 'Minilezione' : 'Lezione completa'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftUnits((prev) => prev.filter((x) => x.id !== unit.id))
                    }
                    className="p-1 text-muted-foreground hover:text-rose-500 cursor-pointer"
                    aria-label="Rimuovi argomento"
                  >
                    <Trash01Icon size={14} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1">
                    {DIFFICULTY_OPTIONS.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() =>
                          setDraftUnits((prev) =>
                            prev.map((x) =>
                              x.id === unit.id ? { ...x, difficultyLevel: d.id } : x
                            )
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                          unit.difficultyLevel === d.id
                            ? 'bg-primary/15 border-primary/40 text-primary'
                            : 'bg-muted/50 border-transparent text-muted-foreground'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={unit.alreadyStudied}
                      onChange={(e) =>
                        setDraftUnits((prev) =>
                          prev.map((x) =>
                            x.id === unit.id
                              ? { ...x, alreadyStudied: e.target.checked }
                              : x
                          )
                        )
                      }
                    />
                    <span>Già studiato</span>
                  </label>
                </div>
              </div>
            ))}
          </div>

          {/* Aggiungi argomento manuale */}
          <div className="flex gap-2">
            <input
              type="text"
              value={newUnitTitle}
              onChange={(e) => setNewUnitTitle(e.target.value)}
              placeholder="Aggiungi un altro argomento..."
              className="flex-1 min-w-0 w-full max-w-full box-border px-3.5 py-2.5 rounded-xl border border-border bg-card text-xs focus:outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={handleAddManualUnit}
              disabled={!newUnitTitle.trim()}
              className="px-3.5 py-2.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1"
            >
              <PlusSignIcon size={14} />
              <span>Aggiungi</span>
            </button>
          </div>

          <button
            type="button"
            disabled={saving || draftUnits.length === 0}
            onClick={handleFinishWizard}
            className="w-full py-4 arcade-btn disabled:opacity-40 flex items-center justify-center gap-2 text-sm"
          >
            <BookOpen01Icon size={17} />
            <span>{saving ? 'Creazione percorso...' : 'Crea Percorso di Studio'}</span>
          </button>
        </div>
      )}

      {previewDoc && (
        <DocumentPreviewModal
          doc={previewDoc}
          onClose={() => setPreviewDoc(null)}
          onConfirmSelection={handleConfirmPreview}
        />
      )}
    </div>
  );
};
