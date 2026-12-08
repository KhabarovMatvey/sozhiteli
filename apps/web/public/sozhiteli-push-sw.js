self.addEventListener('push', (event) => {
  let alert = {};
  try {
    alert = event.data?.json() ?? {};
  } catch {
    // A notification without a payload still opens the inbox.
  }
  const id =
    typeof alert.request_id === 'string' && /^[0-9a-f-]{36}$/i.test(alert.request_id)
      ? alert.request_id
      : undefined;
  const opensChat = alert.kind === 'chat_message' || alert.kind === 'request_accepted';
  const path = id && opensChat ? `/requests/${id}/chat` : '/notifications';
  event.waitUntil(
    self.registration.showNotification('Уживемся', {
      body: typeof alert.body === 'string' ? alert.body : 'У вас новое уведомление.',
      icon: '/uzhivemsya-mark.svg',
      tag: id ? `${alert.kind}-${id}` : 'sozhiteli',
      data: { path, requestId: id, kind: alert.kind, id: alert.notification_id },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = event.notification.data?.path ?? '/notifications';
  const url = new URL(path, self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = clients.find((client) => client.url === url.href);
      if (existing) await existing.focus();
      else await self.clients.openWindow(url.href);
    })(),
  );
});
