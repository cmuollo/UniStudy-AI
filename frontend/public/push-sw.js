/* Handler Web Push per UniStudy AI (importato dal Service Worker Workbox) */

self.addEventListener('push', (event) => {
  let payload = {
    title: 'UniStudy · Obiettivo di oggi',
    body: 'Apri il tuo piano di studio e fai 10 minuti di ripasso!',
    url: '/?screen=planner',
    icon: '/app-icon.png',
    tag: 'unistudy-daily',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || '/app-icon.png',
      badge: '/app-icon.png',
      tag: payload.tag || 'unistudy-daily',
      data: { url: payload.url || '/?screen=planner' },
      vibrate: [100, 50, 100],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = (event.notification.data && event.notification.data.url) || '/?screen=planner';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetPath);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
      return undefined;
    })
  );
});
