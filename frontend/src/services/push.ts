import { API_BASE } from './api';

export interface PushSyncMeta {
  username?: string;
  examId?: string;
  examName?: string;
  materialId?: string;
  todayChapter?: string;
  todayPages?: number;
  syncPin?: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function fetchVapidStatus(): Promise<{ publicKey: string; configured: boolean }> {
  try {
    const resp = await fetch(`${API_BASE}/push/vapid-public-key`);
    if (!resp.ok) return { publicKey: '', configured: false };
    return await resp.json();
  } catch {
    return { publicKey: '', configured: false };
  }
}

export async function subscribeToPushNotifications(meta: PushSyncMeta): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error(
      isIOSDevice() && !isStandalonePWA()
        ? 'Su iPhone/iPad le notifiche push funzionano solo dopo aver aggiunto UniStudy alla schermata Home (Condividi → Aggiungi a schermata Home).'
        : 'Questo browser non supporta le notifiche Web Push.'
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Permesso notifiche negato dal browser o dal dispositivo.');
  }

  const vapid = await fetchVapidStatus();
  if (!vapid.configured || !vapid.publicKey) {
    throw new Error(
      'Chiavi VAPID non ancora configurate sul server. Imposta VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.'
    );
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
    });
  }

  const response = await fetch(`${API_BASE}/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subscription: subscription.toJSON(),
      ...meta,
    }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail || 'Impossibile registrare la notifica push sul server.');
  }

  return subscription;
}

export async function syncPushMetadata(meta: PushSyncMeta): Promise<void> {
  try {
    const sub = await getExistingPushSubscription();
    if (!sub) return;
    await fetch(`${API_BASE}/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        ...meta,
      }),
    });
  } catch {
    // Sync silenzioso non bloccante
  }
}

export async function unsubscribeFromPushNotifications(): Promise<void> {
  const sub = await getExistingPushSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await fetch(`${API_BASE}/push/unsubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  }).catch(() => undefined);
}

export async function sendTestPushNotification(): Promise<void> {
  const sub = await getExistingPushSubscription();
  const response = await fetch(`${API_BASE}/push/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: sub?.endpoint || null }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail || 'Impossibile inviare la notifica di prova.');
  }
}
