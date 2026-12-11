import React, { useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { generateGuidedLesson } from '../../../services/api';
import { updateMaterial } from '../../../db/db';
import { MathRenderer, MixedTextRenderer, RichStudyRenderer } from '../../ui/MathRenderer';
import {
  BookOpen02Icon,
  SparklesIcon,
  HourglassIcon,
  CircleAlertIcon,
  Help02Icon,
  Brain02Icon,
} from '@/components/ui/icons';

function buildMaterialFallbackText(material: NonNullable<ReturnType<typeof useApp>['activeMaterial']>): string {
  if (material.sourceText && material.sourceText.trim()) {
    return material.sourceText;
  }
  const conceptLines = material.concepts
    .map((c) => `- ${c.term}: ${c.definition}${c.formula ? ` ($${c.formula}$)` : ''}`)
    .join('\n');
  return `${material.title}\n\n${material.summary}\n\nConcetti:\n${conceptLines}`;
}

export const LessonView: React.FC = () => {
  const {
    activeMaterial,
    activeExam,
    studentName,
    setActiveMaterial,
    refreshMaterials,
    navigateTo,
    goBack,
  } = useApp();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!activeMaterial) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-muted-foreground mb-4">Nessun capitolo selezionato.</p>
        <button
          onClick={goBack}
          className="px-5 py-2.5 bg-primary text-primary-foreground rounded-2xl text-xs font-bold cursor-pointer"
        >
          Torna indietro
        </button>
      </div>
    );
  }

  const lesson = activeMaterial.guidedLesson;

  const handleGenerateLesson = async () => {
    setGenerating(true);
    setError(null);
    try {
      const result = await generateGuidedLesson({
        examName: activeExam?.name || 'Corso Universitario',
        chapterTitle: activeMaterial.title,
        content: buildMaterialFallbackText(activeMaterial),
        targetGrade: activeExam?.targetGrade || '28',
        difficultyLevel: activeMaterial.difficultyLevel || 'intermedio',
        lessonMode: activeMaterial.lessonMode || 'mini',
        studentName: studentName || undefined,
      });
      const updated = { ...activeMaterial, guidedLesson: result };
      await updateMaterial(updated);
      setActiveMaterial(updated);
      await refreshMaterials();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Errore durante la generazione della lezione.'
      );
    } finally {
      setGenerating(false);
    }
  };

  if (generating) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="w-16 h-16 rounded-3xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-500 mb-5 animate-pulse">
          <Brain02Icon size={34} />
        </div>
        <h2 className="font-heading font-extrabold text-xl text-foreground mb-2">
          Preparo la tua Lezione Guidata...
        </h2>
        <p className="text-sm text-muted-foreground max-w-[280px]">
          Sto organizzando intuizione, formule, esempio svolto ed errori da evitare per l’obiettivo {activeExam?.targetGrade || '28'}.
        </p>
      </div>
    );
  }

  if (!lesson) {
    return (
      <div className="flex-1 p-4 font-sans max-w-md md:max-w-2xl mx-auto w-full flex flex-col items-center justify-center text-center">
        <div className="w-16 h-16 rounded-3xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
          <BookOpen02Icon size={32} />
        </div>
        <h2 className="font-heading font-extrabold text-xl text-foreground mb-2">
          Lezione Guidata per questo capitolo
        </h2>
        <p className="text-sm text-muted-foreground max-w-sm mb-6">
          Ottieni una spiegazione calma e progressiva con intuizione pratica, formule matematiche e trucchi per scritto e orale.
        </p>

        {error && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 max-w-sm">
            {error}
          </div>
        )}

        <button
          onClick={handleGenerateLesson}
          className="px-6 py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-lg hover:scale-[1.02] active:scale-95 transition-all flex items-center gap-2 cursor-pointer"
        >
          <SparklesIcon size={16} />
          Genera Lezione Guidata
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 p-4 font-sans max-w-md md:max-w-2xl mx-auto w-full space-y-5">
      {/* HEADER LEZIONE */}
      <div className="p-5 rounded-3xl bg-gradient-to-br from-blue-600 to-blue-800 dark:from-blue-700 dark:to-slate-900 border border-blue-400/20 text-white shadow-md">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15">
            Lezione Guidata
          </span>
          <span className="text-xs font-bold flex items-center gap-1 text-white/85">
            <HourglassIcon size={13} />
            ~{lesson.estimatedMinutes} min
          </span>
        </div>
        <h2 className="font-heading font-extrabold text-xl leading-snug mb-2">
          <MixedTextRenderer text={lesson.title} />
        </h2>
        <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
          <MixedTextRenderer text={lesson.intro} />
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* BLOCCHI CONCETTUALI */}
      <div className="space-y-4">
        {lesson.keyConcepts.map((sec, idx) => (
          <div
            key={idx}
            className="p-5 rounded-3xl bg-card border border-border/50 shadow-sm space-y-3"
          >
            <h3 className="font-heading font-extrabold text-base text-foreground">
              <MixedTextRenderer text={sec.heading} />
            </h3>

            <div className="text-sm text-foreground/90 leading-relaxed">
              <RichStudyRenderer text={sec.explanation} />
            </div>

            {sec.formula && (
              <div className="p-3 rounded-2xl bg-muted/50 border border-border/40 overflow-x-auto">
                <MathRenderer formula={sec.formula} displayMode={true} />
              </div>
            )}

            <div className="p-3.5 rounded-2xl bg-emerald-500/8 border border-emerald-500/20">
              <span className="block text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-1">
                Intuizione pratica
              </span>
              <p className="text-xs sm:text-sm text-foreground/85 leading-relaxed">
                <MixedTextRenderer text={sec.intuition} />
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* ESEMPIO SVOLTO / DIMOSTRAZIONE */}
      <div className="p-5 rounded-3xl bg-card border border-primary/25 shadow-sm space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-primary">
          <SparklesIcon size={14} />
          <span>Esempio Svolto / Dimostrazione Passo-Passo</span>
        </div>
        <div className="text-sm text-foreground/90">
          <RichStudyRenderer text={lesson.workedExample} />
        </div>
      </div>

      {/* ERRORI COMUNI ALLO SCRITTO E ORALE */}
      {lesson.commonPitfalls.length > 0 && (
        <div className="p-5 rounded-3xl bg-rose-500/5 border border-rose-500/20 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            <CircleAlertIcon size={14} />
            <span>Errori comuni da evitare (Scritto & Orale)</span>
          </div>
          <ul className="space-y-2 list-disc list-inside text-xs sm:text-sm text-foreground/85">
            {lesson.commonPitfalls.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                <MixedTextRenderer text={item} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* CONSIGLI PER L'ESAME */}
      {lesson.examTips.length > 0 && (
        <div className="p-5 rounded-3xl bg-amber-500/5 border border-amber-500/20 space-y-2">
          <span className="block text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Strategia per obiettivo {activeExam?.targetGrade || '28+'}
          </span>
          <ul className="space-y-1.5 list-disc list-inside text-xs sm:text-sm text-foreground/85">
            {lesson.examTips.map((tip, idx) => (
              <li key={idx}>
                <MixedTextRenderer text={tip} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* AZIONI FINALI */}
      <div className="grid grid-cols-2 gap-3 pt-2">
        <button
          onClick={() => navigateTo('tutor')}
          className="py-3.5 px-4 rounded-2xl bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
        >
          <Help02Icon size={15} />
          <span>Approfondisci col Tutor</span>
        </button>
        <button
          onClick={handleGenerateLesson}
          className="py-3.5 px-4 rounded-2xl bg-card border border-border text-foreground font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer hover:bg-muted/40"
        >
          <SparklesIcon size={15} />
          <span>Rigenera Lezione</span>
        </button>
      </div>
    </div>
  );
};
