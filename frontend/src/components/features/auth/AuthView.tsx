import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { persistStudentNameCloud } from '../../../db/db';
import {
  getAuthRedirectUrl,
  getSupabaseClient,
  isSupabaseConfigured,
} from '../../../services/supabase';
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
    return 'Email o password non corretti. Riprova o usa "Password dimenticata?".';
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
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Troppi tentativi ravvicinati. Attendi qualche istante e riprova.';
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid format')) {
    return 'Inserisci un indirizzo email valido.';
  }
  return message;
}

const EyeToggleIcon: React.FC<{ visible: boolean }> = ({ visible }) =>
  visible ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-6.94" />
      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a21.77 21.77 0 0 1-3.17 4.74" />
      <path d="M1 1l22 22" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );

export const AuthView: React.FC = () => {
  const {
    passwordRecoveryMode,
    clearPasswordRecovery,
    authRedirectError,
    clearAuthRedirectError,
  } = useApp();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState<number>(0);

  useEffect(() => {
    if (authRedirectError) {
      setErrorMsg(authRedirectError);
    }
  }, [authRedirectError]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setInfoMsg(null);
    setResetSentEmail(null);
    setShowPassword(false);
    clearAuthRedirectError();
  };

  const sendPasswordReset = async (targetEmail: string) => {
    const cleaned = targetEmail.trim();
    if (!cleaned || !cleaned.includes('@')) {
      throw new Error('Inserisci un indirizzo email valido.');
    }
    const client = getSupabaseClient();
    const redirectTo = getAuthRedirectUrl();
    const { error } = await client.auth.resetPasswordForEmail(
      cleaned,
      redirectTo ? { redirectTo } : undefined
    );
    if (error) throw error;
    setResetSentEmail(cleaned);
    setResendCooldown(30);
    setInfoMsg(
      `Abbiamo inviato le istruzioni di recupero a ${cleaned}. Controlla anche la cartella Spam.`
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    clearAuthRedirectError();

    if (!isSupabaseConfigured) {
      setErrorMsg('Servizio di autenticazione non configurato.');
      return;
    }

    const client = getSupabaseClient();
    const redirectUrl = getAuthRedirectUrl();
    setBusy(true);

    try {
      if (passwordRecoveryMode) {
        if (newPassword.length < 6) {
          throw new Error('La nuova password deve avere almeno 6 caratteri.');
        }
        if (newPassword !== confirmNewPassword) {
          throw new Error('Le due password non coincidono.');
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
            emailRedirectTo: redirectUrl || undefined,
          },
        });
        if (error) throw error;

        if (data.session) {
          await persistStudentNameCloud(cleanedName);
        } else {
          setInfoMsg(
            `Account creato! Controlla l’email inviata a ${email.trim()} per confermare la registrazione.`
          );
          setMode('login');
        }
      } else if (mode === 'reset') {
        await sendPasswordReset(email);
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Operazione non riuscita.';
      setErrorMsg(translateAuthError(raw));
    } finally {
      setBusy(false);
    }
  };

  const handleResendReset = async () => {
    if (busy || resendCooldown > 0 || !resetSentEmail) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      await sendPasswordReset(resetSentEmail);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Invio non riuscito.';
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
              <div className="relative">
                <input
                  id="auth-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimo 6 caratteri"
                  className="w-full max-w-full min-w-0 box-border pl-4 pr-11 py-3 rounded-2xl border border-border bg-background text-foreground text-sm focus:outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label={showNewPassword ? 'Nascondi password' : 'Mostra password'}
                  className="absolute inset-y-0 right-0 px-3.5 flex items-center text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <EyeToggleIcon visible={showNewPassword} />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auth-confirm-new-password" className="text-xs font-bold text-foreground">
                Conferma nuova password
              </label>
              <input
                id="auth-confirm-new-password"
                type={showNewPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Ripeti la nuova password"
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
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-medium text-emerald-700 dark:text-emerald-300 space-y-2">
            <div className="flex items-start gap-2">
              <Tick01Icon size={15} className="shrink-0 mt-0.5 text-emerald-500" />
              <span>{infoMsg}</span>
            </div>
            {mode === 'reset' && resetSentEmail && (
              <button
                type="button"
                disabled={busy || resendCooldown > 0}
                onClick={handleResendReset}
                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
              >
                {resendCooldown > 0
                  ? `Puoi reinviare tra ${resendCooldown}s`
                  : 'Reinvia email di recupero'}
              </button>
            )}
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
                    onClick={() => switchMode('reset')}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Password dimenticata?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full max-w-full min-w-0 box-border pl-4 pr-11 py-3 rounded-2xl border border-border bg-background text-foreground text-sm font-medium focus:outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}
                  className="absolute inset-y-0 right-0 px-3.5 flex items-center text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <EyeToggleIcon visible={showPassword} />
                </button>
              </div>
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
                onClick={() => switchMode('signup')}
                className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Registrati
              </button>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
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
