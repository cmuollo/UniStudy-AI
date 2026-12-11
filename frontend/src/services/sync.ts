import { API_BASE } from './api';

const SYNC_PIN_KEY = 'unistudy_sync_pin';
const SYNC_UPDATED_AT_KEY = 'unistudy_sync_updated_at';
const SYNC_LINKED_FLAG_KEY = 'unistudy_sync_last_ok';

export interface SyncSnapshotPayload {
  version: number;
  studentName: string;
  activeExamId: string | null;
  exams: unknown[];
  materials: unknown[];
  cardStates: unknown[];
  quizHistory: unknown[];
  chatMessages: unknown[];
  stats: unknown;
}

const PIN_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRandomSyncPin(): string {
  const numPart = String(Math.floor(1000 + Math.random() * 9000));
  const suffix =
    PIN_CHARS[Math.floor(Math.random() * PIN_CHARS.length)] +
    PIN_CHARS[Math.floor(Math.random() * PIN_CHARS.length)];
  return `UNI-${numPart}-${suffix}`;
}

export function getOrCreateSyncPin(): string {
  const existing = (localStorage.getItem(SYNC_PIN_KEY) || '').trim().toUpperCase();
  if (existing && /^[A-Z0-9][A-Z0-9-]{4,22}[A-Z0-9]$/.test(existing)) {
    return existing;
  }
  const fresh = generateRandomSyncPin();
  localStorage.setItem(SYNC_PIN_KEY, fresh);
  return fresh;
}

export function setSyncPin(pin: string): string {
  const norm = pin.trim().toUpperCase();
  localStorage.setItem(SYNC_PIN_KEY, norm);
  return norm;
}

export function getLocalSyncUpdatedAt(): number {
  const raw = Number(localStorage.getItem(SYNC_UPDATED_AT_KEY) || '0');
  return Number.isFinite(raw) ? raw : 0;
}

export function setLocalSyncUpdatedAt(ts: number): void {
  localStorage.setItem(SYNC_UPDATED_AT_KEY, String(ts));
}

export function getLastSuccessfulSyncAt(): number {
  const raw = Number(localStorage.getItem(SYNC_LINKED_FLAG_KEY) || '0');
  return Number.isFinite(raw) ? raw : 0;
}

export async function pushSyncToServer(
  pin: string,
  state: SyncSnapshotPayload,
  updatedAt: number
): Promise<boolean> {
  try {
    const resp = await fetch(`${API_BASE}/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin, state, updatedAt }),
    });
    if (!resp.ok) return false;
    setLocalSyncUpdatedAt(updatedAt);
    localStorage.setItem(SYNC_LINKED_FLAG_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export async function pullSyncFromServer(pin: string): Promise<{
  found: boolean;
  pin: string;
  updatedAt: number;
  state: SyncSnapshotPayload | null;
} | null> {
  try {
    const norm = encodeURIComponent(pin.trim().toUpperCase());
    const resp = await fetch(`${API_BASE}/sync/pull/${norm}`);
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data && data.found) {
      localStorage.setItem(SYNC_LINKED_FLAG_KEY, String(Date.now()));
    }
    return data;
  } catch {
    return null;
  }
}
