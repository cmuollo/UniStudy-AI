import React, { useEffect, useState } from 'react';
import { useApp } from '../../../context/AppContext';
import { exportAllDataJSON, importAllDataJSON, resetAppDatabase } from '../../../db/db';
import {
  fetchVapidStatus,
  getExistingPushSubscription,
  isIOSDevice,
  isPushSupported,
  isStandalonePWA,
  sendTestPushNotification,
  subscribeToPushNotifications,
  unsubscribeFromPushNotifications,
} from '../../../services/push';
import {
  UserIcon,
  Notification02Icon,
  Sun01Icon,
  Moon02Icon,
  Download02Icon,
  Upload02Icon,
  CleanIcon,
  Help02Icon,
  ArrowLeft01Icon,
  CircleAlertIcon,
  SparklesIcon,
  Tick01Icon,
} from '@/components/ui/icons';

export const SettingsView: React.FC = () => {
  const {
    theme,
    toggleTheme,
    navigateTo,
    refreshMaterials,
    refreshExams,
    refreshStats,
    activeExam,
    examMaterials,
    studentName,
    updateStudentName,
    syncPin,
    lastSyncedAt,
    syncNow,
    linkDevicePin,
  } = useApp();

  const [username, setUsername] = useState<string>(studentName || '');
  const [pinInput, setPinInput] = useState<string>('');
  const [pinCopied, setPinCopied] = useState<boolean>(false);
  const [syncBusy, setSyncBusy] = useState<boolean>(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncErr, setSyncErr] = useState<string | null>(null);

  const [dailyReminder, setDailyReminder] = useState<boolean>(false);
  const [pushBusy, setPushBusy] = useState<boolean>(false);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);
  const [pushErrorMsg, setPushErrorMsg] = useState<string | null>(null);
  const [vapidReady, setVapidReady] = useState<boolean>(false);

  useEffect(() => {
    setUsername(studentName || '');
  }, [studentName]);

  const handleNameChange = (val: string) => {
    setUsername(val);
    updateStudentName(val);
  };

  useEffect(() => {
    const checkPush = async () => {
      const [sub, vapid] = await Promise.all([
        getExistingPushSubscription(),
        fetchVapidStatus(),
      ]);
      setDailyReminder(Boolean(sub));
      setVapidReady(vapid.configured);
    };
    checkPush();
  }, []);

  const handleTogglePush = async () => {
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    setPushBusy(true);

    try {
      if (!dailyReminder) {
        const nextMat = examMaterials.find((m) => !m.completed) || examMaterials[0];
        await subscribeToPushNotifications({
          username,
          examId: activeExam?.id,
          examName: activeExam?.name,
          materialId: nextMat?.id,
          todayChapter: nextMat?.title || 'Ripasso rapido',
          todayPages: 12,
          syncPin,
        });
        setDailyReminder(true);
        localStorage.setItem('bilim_daily_reminder', 'true');
        setPushStatusMsg('Promemoria Web Push attivati su questo dispositivo!');
      } else {
        await unsubscribeFromPushNotifications();
        setDailyReminder(false);
        localStorage.setItem('bilim_daily_reminder', 'false');
        setPushStatusMsg('Notifiche giornaliere disattivate.');
      }
    } catch (err) {
      setPushErrorMsg(
        err instanceof Error ? err.message : 'Impossibile aggiornare le notifiche push.'
      );
      setDailyReminder(false);
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    setPushBusy(true);
    try {
      await sendTestPushNotification();
      setPushStatusMsg('Notifica di prova inviata! Dovresti riceverla entro pochi secondi.');
    } catch (err) {
      setPushErrorMsg(
        err instanceof Error ? err.message : 'Errore durante l’invio della notifica di prova.'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleExport = async () => {
    try {
      const dataStr = await exportAllDataJSON();
      const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
      const fileName = `unistudy_backup_${new Date().toISOString().split('T')[0]}.json`;
      const link = document.createElement('a');
      link.setAttribute('href', dataUri);
      link.setAttribute('download', fileName);
      link.click();
    } catch (err) {
      console.error(err);
      alert('Esportazione non riuscita.');
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const jsonStr = event.target?.result as string;
          await importAllDataJSON(jsonStr);
          await refreshExams();
          await refreshMaterials();
          refreshStats();
          alert('Backup importato con successo!');
          navigateTo('home');
        } catch (err) {
          console.error(err);
          alert('File non valido. Assicurati di selezionare un backup JSON di UniStudy.');
        }
      };
      reader.readAsText(file);
    }
  };

  const handleClearData = async () => {
    if (
      window.confirm(
        'ATTENZIONE: questa operazione cancellerà tutti gli esami, capitoli, flashcard, chat con il Tutor e statistiche locali. Vuoi procedere?'
      )
    ) {
      try {
        await resetAppDatabase();
        await refreshExams();
        await refreshMaterials();
        refreshStats();
        updateStudentName('');
        setUsername('');
        setDailyReminder(false);
        alert('Dati azzerati.');
        navigateTo('onboarding');
      } catch (err) {
        console.error(err);
        alert('Impossibile azzerare il database locale.');
      }
    }
  };

  const showIOSGuide = isIOSDevice() && !isStandalonePWA();

  const handleCopyPin = async () => {
    try {
      await navigator.clipboard.writeText(syncPin);
      setPinCopied(true);
      setTimeout(() => setPinCopied(false), 1800);
    } catch {
      setSyncMsg(`PIN personale: ${syncPin}`);
    }
  };

  const handleManualSync = async () => {
    setSyncBusy(true);
    setSyncMsg(null);
    setSyncErr(null);
    const ok = await syncNow();
    setSyncBusy(false);
    if (ok) {
      setSyncMsg('Stato sincronizzato con successo!');
    } else {
      setSyncErr('Impossibile sincronizzare adesso. Riprova tra poco.');
    }
  };

  const handleLinkPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim().toUpperCase();
    if (!cleaned) return;
    setSyncBusy(true);
    setSyncMsg(null);
    setSyncErr(null);
    const res = await linkDevicePin(cleaned);
    setSyncBusy(false);
    if (!res.ok) {
      setSyncErr('PIN non valido. Inserisci un codice come UNI-4829-K7.');
      return;
    }
    setPinInput('');
    setSyncMsg(
      res.found
        ? 'Dispositivo collegato! Esami e progressi importati con successo.'
        : 'Nuovo PIN collegato e dati attuali caricati.'
    );
  };

  return (
    <div className="flex-1 p-4 safe-page-bottom font-sans max-w-md md:max-w-xl mx-auto w-full min-w-0 select-none space-y-5 overflow-x-clip">
      <div>
        <h2 className="font-heading font-extrabold text-2xl text-foreground mb-1 tracking-tight">
          Impostazioni
        </h2>
        <p className="text-sm text-muted-foreground">
          Personalizza profilo, notifiche giornaliere PWA e backup dei tuoi esami.
        </p>
      </div>

      {/* PROFILO */}
      <div className="p-5 rounded-3xl bg-card border border-border/40 shadow-sm space-y-3">
        <h3 className="text-xs font-black uppercase text-muted-foreground flex items-center gap-1.5">
          <UserIcon size={14} /> Profilo Studente
        </h3>

        <div className="space-y-1.5">
          <label htmlFor="user-name-settings" className="text-xs font-bold text-foreground">
            Il tuo nome (usato nei promemoria)
          </label>
          <input
            id="user-name-settings"
            type="text"
            value={username}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Il tuo nome..."
            className="w-full max-w-full min-w-0 box-border px-4 py-3 rounded-2xl border border-border/80 bg-background text-foreground focus:outline-none focus:border-primary text-sm shadow-sm font-semibold"
          />
        </div>
      </div>

      {/* SINCRONIZZAZIONE DISPOSITIVI */}
      <div className="p-5 arcade-card space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-black uppercase text-muted-foreground flex items-center gap-1.5">
            <SparklesIcon size={14} className="text-blue-500" /> Sincronizzazione Dispositivi
          </h3>
          {lastSyncedAt > 0 && (
            <span className="text-[10px] font-semibold text-emerald-500">
              Aggiornato alle{' '}
              {new Date(lastSyncedAt).toLocaleTimeString('it-IT', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          Usa questo PIN personale per ritrovare esami, lezioni, flashcard e progressi tra computer e smartphone senza registrarti.
        </p>

        <div className="p-3.5 rounded-2xl bg-muted/60 border border-border flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-[10px] font-bold uppercase text-muted-foreground">
              Il tuo PIN
            </span>
            <span
              data-testid="sync-pin-display"
              className="font-mono font-bold text-base tracking-wider text-foreground select-all"
            >
              {syncPin}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyPin}
              className="px-3 py-2 rounded-xl bg-card border border-border text-xs font-bold text-foreground hover:border-blue-500/40 cursor-pointer flex items-center gap-1"
            >
              {pinCopied && <Tick01Icon size={13} className="text-emerald-500" />}
              <span>{pinCopied ? 'Copiato' : 'Copia'}</span>
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={handleManualSync}
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              {syncBusy ? '...' : 'Sincronizza ora'}
            </button>
          </div>
        </div>

        <form onSubmit={handleLinkPin} className="space-y-2 pt-1">
          <label htmlFor="link-sync-pin-input" className="text-xs font-bold text-foreground block">
            Collega un altro dispositivo con il suo PIN
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="link-sync-pin-input"
              type="text"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.toUpperCase())}
              placeholder="es. UNI-4829-K7"
              className="flex-1 w-full max-w-full min-w-0 box-border px-3.5 py-2.5 rounded-xl border border-border bg-background font-mono text-sm uppercase focus:outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={!pinInput.trim() || syncBusy}
              className="px-4 py-2.5 arcade-btn text-xs disabled:opacity-40 shrink-0"
            >
              Collega dispositivo
            </button>
          </div>
        </form>

        {syncMsg && (
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{syncMsg}</p>
        )}
        {syncErr && (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{syncErr}</p>
        )}
      </div>

      {/* NOTIFICHE WEB PUSH & TEMA */}
      <div className="p-5 rounded-3xl bg-card border border-border/40 shadow-sm space-y-4">
        <h3 className="text-xs font-black uppercase text-muted-foreground flex items-center gap-1.5">
          <Help02Icon size={14} /> Preferenze & Notifiche Push
        </h3>

        <div className="flex items-center justify-between py-1 border-b border-border/20">
          <div className="flex items-center gap-3 pr-2">
            <div className="w-9 h-9 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Notification02Icon size={18} />
            </div>
            <div>
              <span className="block text-xs font-bold text-foreground">
                Promemoria Giornaliero Push
              </span>
              <span className="text-[10px] text-muted-foreground">
                Ricevi l’unità del giorno e un promemoria rapido di studio
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={pushBusy}
            onClick={handleTogglePush}
            className={`w-11 h-6 rounded-full p-1 transition-all cursor-pointer shrink-0 disabled:opacity-50 ${
              dailyReminder
                ? 'bg-primary flex justify-end'
                : 'bg-muted border border-border/60 flex justify-start'
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-card shadow-sm block" />
          </button>
        </div>

        {showIOSGuide && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-foreground/90 flex items-start gap-2">
            <CircleAlertIcon size={15} className="text-amber-500 shrink-0 mt-0.5" />
            <span>
              <strong>iPhone / iPad:</strong> per ricevere notifiche push su iOS Safari tocca{' '}
              <em>Condividi</em> → <em>Aggiungi a schermata Home</em> e poi attiva l’interruttore dall’app installata.
            </span>
          </div>
        )}

        {!vapidReady && isPushSupported() && (
          <p className="text-[11px] text-muted-foreground">
            Le notifiche push non sono ancora attive su questo server.
          </p>
        )}

        {dailyReminder && (
          <button
            type="button"
            disabled={pushBusy}
            onClick={handleSendTestPush}
            className="w-full py-2.5 rounded-2xl bg-primary/10 text-primary border border-primary/20 font-bold text-xs cursor-pointer hover:bg-primary/15 transition-all"
          >
            Invia Notifica Push di Prova
          </button>
        )}

        {pushStatusMsg && (
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {pushStatusMsg}
          </p>
        )}
        {pushErrorMsg && (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            {pushErrorMsg}
          </p>
        )}

        <div className="flex items-center justify-between py-1 pt-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              {theme === 'dark' ? <Moon02Icon size={18} /> : <Sun01Icon size={18} />}
            </div>
            <div>
              <span className="block text-xs font-bold text-foreground">Tema Scuro</span>
              <span className="text-[10px] text-muted-foreground">
                Passa tra modalità chiara e scura
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className={`w-11 h-6 rounded-full p-1 transition-all cursor-pointer ${
              theme === 'dark'
                ? 'bg-primary flex justify-end'
                : 'bg-muted border border-border/60 flex justify-start'
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-card shadow-sm block" />
          </button>
        </div>
      </div>

      {/* BACKUP & ARCHIVIAZIONE */}
      <div className="p-5 rounded-3xl bg-card border border-border/40 shadow-sm space-y-4">
        <h3 className="text-xs font-black uppercase text-muted-foreground flex items-center gap-1.5">
          <Download02Icon size={14} /> Dati & Backup Locale
        </h3>

        <button
          type="button"
          onClick={handleExport}
          className="w-full flex items-center justify-between py-2 border-b border-border/20 text-left cursor-pointer group text-xs text-foreground font-semibold"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Download02Icon size={16} />
            </div>
            <span>Esporta backup completo (JSON)</span>
          </div>
          <ArrowLeft01Icon size={14} className="rotate-180 text-muted-foreground" />
        </button>

        <label className="w-full flex items-center justify-between py-2 border-b border-border/20 text-left cursor-pointer group text-xs text-foreground font-semibold">
          <input type="file" accept=".json" onChange={handleImport} className="hidden" />
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center">
              <Upload02Icon size={16} />
            </div>
            <span>Importa backup (JSON)</span>
          </div>
          <ArrowLeft01Icon size={14} className="rotate-180 text-muted-foreground" />
        </label>

        <button
          type="button"
          onClick={handleClearData}
          className="w-full flex items-center justify-between py-2 text-left cursor-pointer group text-xs text-rose-500 font-semibold"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <CleanIcon size={16} />
            </div>
            <span>Cancella tutti i dati locali e ripristina demo</span>
          </div>
          <ArrowLeft01Icon size={14} className="rotate-180 text-rose-500/80" />
        </button>
      </div>

      <div className="text-center pb-6">
        <span className="text-[10px] font-bold text-muted-foreground/60 uppercase tracking-widest block mb-1">
          UniStudy AI · PWA Universitaria
        </span>
        <span className="text-[10px] font-semibold text-muted-foreground/40 block">
          v2.0 · Studio Universitario
        </span>
      </div>
    </div>
  );
};
