# UniStudy AI — PWA Universitaria Multi-Esame (Scritto & Orale)

**UniStudy AI** è una Progressive Web App 100% in italiano progettata per studenti universitari italiani (esami con prova scritta e orale, votazione `18–30L`, dimostrazioni formali, algoritmi, matematica e statistica).

Costruita con **React 19 + TypeScript + Vite PWA + KaTeX + IndexedDB** sul frontend e **FastAPI + Google Gemini (`gemini-3.8-flash` con fallback automatico su `gemini-4-hydrogen` e `gemini-3.5-flash-lite`) + Web Push** sul backend, pronta per il deploy su **Vercel** e l'installazione su **iPhone (Aggiungi a schermata Home), Android e Desktop**.

---

## Funzionalità Principali

- **Workspace Multi-Esame**: gestisci più corsi contemporaneamente (es. *Data Science*, *Design & Analysis of Algorithms*, `+ Nuovo Esame`) con data Scritto, data Orale, obiettivo voto (`18–30L`) e capitoli separati.
- **Caricamento Intelligente (PDF 400+ pagine, `.tex`, `.md`, `.txt`, `.docx`)**:
  - Analizza automaticamente l'indice (TOC/intestazioni) o divide i PDF grandi in blocchi da 15 pagine, permettendo di estrarre e studiare **un singolo capitolo o intervallo di pagine**.
  - Pulisce automaticamente il preambolo LaTeX dei file `.tex` preservando matematica KaTeX (`$...$`, `$$...$$`, `\[...\]`) e blocchi di codice.
- **Lezione Guidata & Tutor AI Calmo**:
  - *Lezione Guidata*: spiegazione strutturata in italiano (concetti chiave, intuizione pratica, formule KaTeX, esempio svolto ed errori comuni).
  - *Tutor AI*: chat ancorata al capitolo/esame attivo con tono paziente, calmo e incoraggiante per sbloccare dimostrazioni e passaggi complessi.
- **Active Recall Completo (SM-2)**:
  - **Flashcard 3D** con algoritmo di ripetizione spaziata SM-2.
  - **Quiz a Scelta Multipla** stile esame scritto con spiegazioni dettagliate.
  - **Completamento (Cloze Deletion)** mirato a complessità asintotiche, teoremi, invarianti e formule.
  - **Simulazione Orale** con domande realistiche da esame orale, risposta modello, punti chiave e autovalutazione `1–5` integrata in SM-2.
  - **Ripasso Intensivo (Boss Mode)** con timer rapido da 3 secondi sui punti deboli.
- **Piano di Studio Anti-Procrastinazione & Web Push**:
  - Calcola le pagine/capitoli giornalieri da qui all'appello e include il timer **Avvio Rapido** da 10 minuti.
  - Notifiche Web Push (VAPID) con cron giornaliero Vercel (`/api/cron/daily-reminder`) e deep-link diretto al quiz del giorno.

---

## Variabili d'Ambiente Richieste

Copia `.env.example` (per Vercel) o `backend/.env.example` (per sviluppo locale) in `.env`:

| Variabile | Descrizione |
|---|---|
| `GEMINI_API_KEY` | Chiave API Google Gemini (da Google AI Studio) — **obbligatoria** |
| `VAPID_PUBLIC_KEY` | Chiave pubblica VAPID in Base64 URL-safe per Web Push |
| `VAPID_PRIVATE_KEY` | Chiave privata VAPID per firmare le notifiche Push |
| `VAPID_SUBJECT` | Contatto VAPID, es. `mailto:tuo@email.it` (default `mailto:admin@unistudy.local`) |
| `CRON_SECRET` | Segreto per proteggere l'endpoint `/api/cron/daily-reminder` su Vercel |
| `UPSTASH_REDIS_REST_URL` | *(Opzionale)* URL REST Upstash Redis per persistere le iscrizioni Push su Vercel serverless |
| `UPSTASH_REDIS_REST_TOKEN` | *(Opzionale)* Token REST Upstash Redis |

### Come generare le chiavi VAPID in 1 comando
```bash
python -m pip install py-vapid
python -c "import base64; from py_vapid import Vapid; from cryptography.hazmat.primitives import serialization; v = Vapid(); v.generate_keys(); pub = base64.urlsafe_b64encode(v.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)).rstrip(b'=').decode(); priv = base64.urlsafe_b64encode(v.private_key.private_numbers().private_value.to_bytes(32, 'big')).rstrip(b'=').decode(); print('VAPID_PUBLIC_KEY=' + pub); print('VAPID_PRIVATE_KEY=' + priv)"
```

---

## Deploy su Vercel in 3 Step

1. **Collega il repository su Vercel**: importa il repo su [vercel.com/new](https://vercel.com/new) (Vercel leggerà automaticamente [`vercel.json`](vercel.json), buildando `frontend/` e montando FastAPI su `/api/*` tramite [`api/index.py`](api/index.py)).
2. **Imposta le Environment Variables** nelle impostazioni del progetto Vercel:
   - `GEMINI_API_KEY`
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `CRON_SECRET`
   *(Opzionale ma consigliato per le notifiche push in produzione serverless: aggiungi `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN`).*
3. **Fai Deploy & Installa su iPhone/Desktop**:
   - Dopo il deploy, apri l'URL su **iOS Safari**, tocca **Condividi → Aggiungi a schermata Home**, apri l'app dalla Home e attiva **Promemoria Giornaliero Push** in *Impostazioni*. Il cron Vercel invierà automaticamente il promemoria ogni mattina alle 08:00 UTC (`/api/cron/daily-reminder`).

---

## Sviluppo Locale

### Backend (FastAPI)
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env  # Inserisci la tua GEMINI_API_KEY
uvicorn app.main:app --reload --port 8000
```

### Frontend (React + Vite PWA)
```bash
cd frontend
npm install
npm run dev
```

L'app sarà disponibile su `http://localhost:5173` e comunicherà automaticamente con `http://localhost:8000/api`.
