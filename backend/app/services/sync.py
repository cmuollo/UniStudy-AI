import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional
import httpx

from app.config import IS_VERCEL, UPSTASH_REDIS_REST_TOKEN, UPSTASH_REDIS_REST_URL

SYNC_TTL_SECONDS = 180 * 24 * 60 * 60  # 180 giorni
MAX_SYNC_BYTES = 2 * 1024 * 1024  # 2 MB max payload JSON leggero
PIN_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{4,22}[A-Z0-9]$")


def is_sync_configured() -> bool:
    return bool(UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)


def normalize_pin(pin: str) -> str:
    cleaned = (pin or "").strip().upper()
    if not PIN_RE.match(cleaned):
        raise ValueError("Formato PIN non valido. Usa un codice tipo UNI-4829-K7.")
    return cleaned


def _redis_key(pin: str) -> str:
    return f"unistudy:sync:{normalize_pin(pin)}"


def _local_sync_path() -> Path:
    if IS_VERCEL:
        return Path("/tmp/unistudy_sync_store.json")
    base_dir = Path(__file__).resolve().parents[2] / "data"
    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir / "sync_store.json"


async def _upstash_command(cmd: List[Any]) -> Any:
    headers = {
        "Authorization": f"Bearer {UPSTASH_REDIS_REST_TOKEN}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(UPSTASH_REDIS_REST_URL, headers=headers, json=cmd)
        resp.raise_for_status()
        data = resp.json()
        return data.get("result")


def _strip_binary_fields(obj: Any) -> Any:
    """Rimuove qualsiasi riferimento a blob o immagini pesanti prima della persistenza su Redis."""
    if isinstance(obj, dict):
        return {
            k: _strip_binary_fields(v)
            for k, v in obj.items()
            if k not in ("blob", "previewDataUrl", "documents")
        }
    if isinstance(obj, list):
        return [_strip_binary_fields(x) for x in obj]
    return obj


def _read_local_sync() -> Dict[str, Any]:
    path = _local_sync_path()
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _write_local_sync(data: Dict[str, Any]) -> None:
    path = _local_sync_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


async def save_sync_state(pin: str, state: Dict[str, Any], updated_at: int) -> Dict[str, Any]:
    norm_pin = normalize_pin(pin)
    clean_state = _strip_binary_fields(state or {})
    envelope = {
        "pin": norm_pin,
        "updatedAt": int(updated_at),
        "state": clean_state,
    }
    serialized = json.dumps(envelope, ensure_ascii=False)
    if len(serialized.encode("utf-8")) > MAX_SYNC_BYTES:
        raise ValueError("Lo stato da sincronizzare supera il limite massimo di 2 MB.")

    if is_sync_configured():
        await _upstash_command(["SET", _redis_key(norm_pin), serialized, "EX", SYNC_TTL_SECONDS])
        return {"ok": True, "pin": norm_pin, "updatedAt": int(updated_at), "backend": "upstash"}

    store = _read_local_sync()
    store[norm_pin] = envelope
    _write_local_sync(store)
    return {"ok": True, "pin": norm_pin, "updatedAt": int(updated_at), "backend": "local"}


async def load_sync_state(pin: str) -> Dict[str, Any]:
    norm_pin = normalize_pin(pin)

    if is_sync_configured():
        raw = await _upstash_command(["GET", _redis_key(norm_pin)])
        if not raw or not isinstance(raw, str):
            return {"found": False, "pin": norm_pin, "updatedAt": 0, "state": None}
        parsed = json.loads(raw)
        return {
            "found": True,
            "pin": norm_pin,
            "updatedAt": int(parsed.get("updatedAt") or 0),
            "state": parsed.get("state") or {},
        }

    store = _read_local_sync()
    entry = store.get(norm_pin)
    if not entry:
        return {"found": False, "pin": norm_pin, "updatedAt": 0, "state": None}
    return {
        "found": True,
        "pin": norm_pin,
        "updatedAt": int(entry.get("updatedAt") or 0),
        "state": entry.get("state") or {},
    }


def extract_reminder_snapshot(state: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Estrae esame attivo, unità del giorno e pagine giornaliere dallo stato sincronizzato per il cron push."""
    if not isinstance(state, dict):
        return None
    exams = state.get("exams") or []
    materials = state.get("materials") or []
    if not exams:
        return None

    active_exam_id = state.get("activeExamId")
    active_exam = next((e for e in exams if e.get("id") == active_exam_id), exams[0])
    exam_id = active_exam.get("id")
    exam_name = active_exam.get("name") or "Esame Universitario"

    exam_mats = [m for m in materials if m.get("examId") == exam_id]
    pending = [m for m in exam_mats if not m.get("completed") and not m.get("alreadyStudied")]
    if not pending:
        pending = [m for m in exam_mats if not m.get("completed")]
    next_mat = pending[0] if pending else (exam_mats[0] if exam_mats else None)

    today_pages = 10
    if next_mat and next_mat.get("pageCount"):
        today_pages = max(4, min(25, int(next_mat.get("pageCount"))))

    return {
        "username": (state.get("studentName") or "").strip(),
        "examId": exam_id,
        "examName": exam_name,
        "materialId": next_mat.get("id") if next_mat else None,
        "todayChapter": next_mat.get("title") if next_mat else "Ripasso rapido",
        "todayPages": today_pages,
    }
