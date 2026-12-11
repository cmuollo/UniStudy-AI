import React, { useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { SparklesIcon, ArrowRight01Icon } from '@/components/ui/icons';

export const OnboardingView: React.FC = () => {
  const { studentName, updateStudentName, navigateTo } = useApp();
  const [name, setName] = useState(studentName || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) return;
    updateStudentName(cleaned);
    navigateTo('wizard');
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 max-w-md mx-auto w-full font-sans select-none">
      <div className="w-full p-7 rounded-3xl bg-card border border-border/60 shadow-xl space-y-6">
        <div className="w-12 h-12 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
          <SparklesIcon size={24} />
        </div>

        <div className="space-y-2">
          <h1 className="font-heading font-extrabold text-3xl tracking-tight text-foreground">
            Come ti chiami?
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Il tuo tutor personalizzerà spiegazioni, ripassi e piano di studio in base al tuo percorso.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="onboarding-name" className="sr-only">
              Il tuo nome
            </label>
            <input
              id="onboarding-name"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Scrivi il tuo nome..."
              className="w-full px-4 py-3.5 rounded-2xl border border-border bg-background text-foreground text-base font-semibold focus:outline-none focus:border-primary shadow-sm"
            />
          </div>

          <button
            type="submit"
            disabled={!name.trim()}
            className="w-full py-3.5 px-5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-md hover:opacity-95 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Continua</span>
            <ArrowRight01Icon size={16} />
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            if (name.trim()) updateStudentName(name.trim());
            navigateTo('home');
          }}
          className="w-full py-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          Vai alla dashboard
        </button>
      </div>
    </div>
  );
};
