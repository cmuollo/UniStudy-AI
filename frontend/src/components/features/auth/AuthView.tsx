import React, { useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { persistStudentNameCloud } from '../../../db/db';
import { getSupabaseClient, isSupabaseConfigured } from '../../../services/supabase';
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CircleAlertIcon,
  SparklesIcon,
  Tick01Icon,
} from '@/components/ui/icons';

type AuthMode = 'login' | 'signup' | 'reset';

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email o password non corretti. Riprova.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Conferma prima il tuo indirizzo email tramite il link ricevuto.';
  }
  if (lower.includes('user already registered')) {
    return 'Esiste già un account con questa email. Prova ad accedere.';
  }
  if (lower.includes('password should be at least')) {
    return 'La password deve contenere almeno 6 caratteri.';
  }
  if (lower.includes('rate limit')) {
    return 'Troppi tentativi ravvicinati. Attendi un minuto e riprova.';
  }
  return message;
}

export const AuthView: React.FC = () => {
  const { passwordRecoveryMode, clearPasswordRecovery } = useApp();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!isSupabaseConfigured) {
      setErrorMsg('Servizio di autenticazione non configurato.');
      return;
    }

    const client = getSupabaseClient();
    setBusy(true);

    try {
      if (passwordRecoveryMode) {
        if (newPassword.length < 6) {
          throw new Error('La nuova password deve avere almeno 6 caratteri.');
        }
        const { error } = await client.auth.updateUser({ password: newPassword });
        if (error) throw error;
        clearPasswordRecovery();
        setInfoMsg('Password aggiornata con successo.');
        return;
      }

      if (mode === 'login') {
        const { error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      } else if (mode === 'signup') {
        const cleanedName = name.trim();
        if (!cleanedName) {
          throw new Error('Inserisci il tuo nome per iniziare.');
        }
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { student_name: cleanedName },
            emailRedirectTo: window.location.origin,
          },
        });
        if (error) throw error;

        if (data.session) {
          await persistStudentNameCloud(cleanedName);
        } else {
          setInfoMsg(
            'Account creato! Controlla la tua casella email per confermare la registrazione e poi accedi.'
          );
          setMode('login');
        }
      } else if (mode === 'reset') {
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        setInfoMsg(
          'Ti abbiamo inviato un’email con il link per reimpostare la password.'
        );
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Operazione non riuscita.';
      setErrorMsg(translateAuthError(raw));
    } finally {
      setBusy(false);
    }
  };

  if (passwordRecoveryMode) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-4 max-w-md mx-auto w-full min-w-0 font-sans">
        <div className="w-full p-6 sm:p-7 arcade-card space-y-5">
          <div className="space-y-1.5">
            <h1 className="font-heading font-extrabold text-2xl text-foreground tracking-tight">
              Imposta nuova password
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Scegli una nuova password di almeno 6 caratteri per il tuo account UniStudy.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300 flex items-start gap-2">
              <CircleAlertIcon size={15} className="shrink-0 mt-0.5 text-rose-500" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="auth-new-password" className="text-xs font-bold text-foreground">
                Nuova password
              </label>
              <input
                id="auth-new-password"
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimo 6 caratteri"
                className="w-full max-w-full min-w-0 box-border px-4 py-3 rounded-2xl border border-border bg-background text-foreground text-sm focus:outline-none focus:border-primary"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3.5 px-5 arcade-btn text-sm disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <span>{busy ? 'Salvataggio...' : 'Aggiorna password'}</span>
              <ArrowRight01Icon size={16} />
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 max-w-md mx-auto w-full min-w-0 font-sans select-none">
      <div className="w-full p-6 sm:p-7 arcade-card space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-primary/15 border border-primary/25 text-primary flex items-center justify-center shrink-0">
            <SparklesIcon size={22} />
          </div>
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-blue-600 dark:text-blue-400 block">
              UniStudy AI
            </span>
            <h1 className="font-heading font-extrabold text-2xl text-foreground tracking-tight">
              {mode === 'login'
                ? 'Bentornato'
                : mode === 'signup'
                ? 'Crea il tuo account'
                : 'Recupera password'}
            </h1>
          </div>
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          {mode === 'login'
            ? 'Accedi per ritrovare esami, lezioni, flashcard e progressi sincronizzati tra computer e smartphone.'
            : mode === 'signup'
            ? 'Registrati in un attimo per salvare in sicurezza tutti i tuoi esami e i progressi SM-2.'
            : 'Inserisci l’indirizzo email del tuo account per ricevere il link di ripristino.'}
        </p>

        {!isSupabaseConfigured && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <CircleAlertIcon size={15} className="shrink-0 mt-0.5 text-amber-500" />
            <span>
              Imposta `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` per abilitare accesso e sincronizzazione.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs font-medium text-rose-600 dark:text-rose-300 flex items-start gap-2">
            <CircleAlertIcon size={15} className="shrink-0 mt-0.5 text-rose-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
            <Tick01Icon size={15} className="shrink-0 mt-0.5 text-emerald-500" />
            <span>{infoMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="text-xs font-bold text-foreground">
                Come ti chiami?
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Il tuo nome..."
                className="w-full max-w-full min-w-0 box-border px-4 py-3 rounded-2xl border border-border bg-background text-foreground text-sm font-medium focus:outline-none focus:border-primary"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="text-xs font-bold text-foreground">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@studenti.unisa.it"
              className="w-full max-w-full min-w-0 box-border px-4 py-3 rounded-2xl border border-border bg-background text-foreground text-sm font-medium focus:outline-none focus:border-primary"
            />
          </div>

          {mode !== 'reset' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="auth-password" className="text-xs font-bold text-foreground">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Password dimenticata?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full max-w-full min-w-0 box-border px-4 py-3 rounded-2xl border border-border bg-background text-foreground text-sm font-medium focus:outline-none focus:border-primary"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !isSupabaseConfigured}
            className="w-full py-3.5 px-5 arcade-btn text-sm disabled:opacity-40 flex items-center justify-center gap-2 mt-1"
          >
            <span>
              {busy
                ? 'Attendere...'
                : mode === 'login'
                ? 'Accedi'
                : mode === 'signup'
                ? 'Crea account'
                : 'Invia link di recupero'}
            </span>
            <ArrowRight01Icon size={16} />
          </button>
        </form>

        <div className="pt-2 border-t border-border/50 text-center">
          {mode === 'login' ? (
            <p className="text-xs text-muted-foreground">
              Non hai ancora un account?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Registrati
              </button>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <ArrowLeft01Icon size={14} />
              <span>Torna ad Accedi</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
