// Privacy-safe Web Push listener for ESCRITOSIA.
// Never embeds sensitive personal data in push payloads.
self.addEventListener('push', (event) => {
  let payload = {
    title: 'ESCRITOSIA · Seguridad y notificaciones',
    body: 'Tienes un nuevo aviso importante en tu Centro de notificaciones y seguridad.',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed.title === 'string') payload.title = parsed.title;
      if (parsed && typeof parsed.body === 'string') payload.body = parsed.body;
      if (parsed && typeof parsed.url === 'string') payload.url = parsed.url;
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      data: {url: payload.url},
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
