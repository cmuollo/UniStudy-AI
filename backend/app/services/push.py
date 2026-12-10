import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import httpx

from app.config import (
    IS_VERCEL,
    UPSTASH_REDIS_REST_TOKEN,
    UPSTASH_REDIS_REST_URL,
    VAPID_PRIVATE_KEY,
    VAPID_PUBLIC_KEY,
    VAPID_SUBJECT,
)

REDIS_HASH_KEY = "unistudy:push_subscriptions"


def _local_store_path() -> Path:
    if IS_VERCEL:
        return Path("/tmp/unistudy_push_subscriptions.json")
    base_dir = Path(__file__).resolve().parents[2] / "data"
    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir / "push_subscriptions.json"


def _sub_key(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode("utf-8")).hexdigest()[:32]


def _use_upstash() -> bool:
    return bool(UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)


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


def _read_local_map() -> Dict[str, Dict[str, Any]]:
    path = _local_store_path()
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _write_local_map(data: Dict[str, Dict[str, Any]]) -> None:
    path = _local_store_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


async def save_subscription(record: Dict[str, Any]) -> None:
    """Salva o aggiorna una sottoscrizione Web Push con i metadati del piano di studio."""
    sub = record.get("subscription") or {}
    endpoint = sub.get("endpoint")
    if not endpoint:
        raise ValueError("Endpoint della sottoscrizione Web Push mancante.")

    key = _sub_key(endpoint)
    if _use_upstash():
        await _upstash_command(["HSET", REDIS_HASH_KEY, key, json.dumps(record, ensure_ascii=False)])
        return

    current = _read_local_map()
    current[key] = record
    _write_local_map(current)


async def remove_subscription(endpoint: str) -> None:
    """Rimuove una sottoscrizione Web Push."""
    if not endpoint:
        return
    key = _sub_key(endpoint)
    if _use_upstash():
        await _upstash_command(["HDEL", REDIS_HASH_KEY, key])
        return

    current = _read_local_map()
    if key in current:
        del current[key]
        _write_local_map(current)


async def list_subscriptions() -> List[Dict[str, Any]]:
    """Restituisce tutte le sottoscrizioni Web Push attive."""
    if _use_upstash():
        raw = await _upstash_command(["HVALS", REDIS_HASH_KEY])
        if not raw or not isinstance(raw, list):
            return []
        records: List[Dict[str, Any]] = []
        for item in raw:
            try:
                records.append(json.loads(item))
            except Exception:
                continue
        return records

    return list(_read_local_map().values())


def is_push_configured() -> bool:
    return bool(VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY)


def send_web_push(
    record: Dict[str, Any], title: str, body: str, url: str = "/?screen=planner"
) -> Tuple[bool, Optional[int], Optional[str]]:
    """Invia una notifica Web Push firmata VAPID tramite pywebpush."""
    if not is_push_configured():
        return False, None, "Chiavi VAPID non configurate sul server."

    subscription = record.get("subscription")
    if not subscription or not subscription.get("endpoint"):
        return False, None, "Sottoscrizione non valida."

    try:
        from pywebpush import WebPushException, webpush
    except ImportError as exc:
        return False, None, f"Modulo pywebpush non disponibile: {exc}"

    payload = json.dumps(
        {
            "title": title,
            "body": body,
            "url": url,
            "tag": "unistudy-daily",
            "icon": "/app-icon.png",
        },
        ensure_ascii=False,
    )

    try:
        webpush(
            subscription_info=subscription,
            data=payload,
            vapid_private_key=VAPID_PRIVATE_KEY,
            vapid_claims={"sub": VAPID_SUBJECT or "mailto:admin@unistudy.local"},
        )
        return True, 201, None
    except WebPushException as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        return False, status_code, str(exc)
    except Exception as exc:
        return False, None, str(exc)
