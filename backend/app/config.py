import os
from dotenv import load_dotenv

# Carica le variabili d'ambiente dal file .env (se presente)
load_dotenv()

# Configurazione Gemini API
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()

# Configurazione server locale
PORT = int(os.getenv("PORT", 8000))
HOST = os.getenv("HOST", "127.0.0.1")

# Limite massimo di caratteri da inviare a Gemini per singolo capitolo o intervallo
MAX_CONTENT_CHARS = int(os.getenv("MAX_CONTENT_CHARS", 28000))

# Configurazione Web Push (VAPID)
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "").strip()
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "").strip()
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:admin@unistudy.local").strip()

# Segreto per autorizzazione Vercel Cron
CRON_SECRET = os.getenv("CRON_SECRET", "").strip()

# Persistenza opzionale su Upstash Redis / Vercel KV per iscrizioni push serverless
UPSTASH_REDIS_REST_URL = (
    os.getenv("UPSTASH_REDIS_REST_URL") or os.getenv("KV_REST_API_URL") or ""
).strip()
UPSTASH_REDIS_REST_TOKEN = (
    os.getenv("UPSTASH_REDIS_REST_TOKEN") or os.getenv("KV_REST_API_TOKEN") or ""
).strip()

IS_VERCEL = bool(os.getenv("VERCEL"))
