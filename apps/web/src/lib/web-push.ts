import type { ApiClients } from '@sozhiteli/api-client';

const installationKey = 'sozhiteli-web-push-installation';

export function supportsWebPush() {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

async function dismissWebPush(matches: (data: Record<string, unknown> | undefined) => boolean) {
  if (!supportsWebPush()) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const notifications = await registration?.getNotifications();
  notifications?.forEach((notification) => {
    if (matches(notification.data)) notification.close();
  });
}

export function dismissWebNotification(id: string) {
  return dismissWebPush((data) => data?.id === id);
}

export function dismissWebChatNotifications(requestId: string, through: string) {
  return dismissWebPush(
    (data) =>
      data?.kind === 'chat_message' &&
      data.requestId === requestId &&
      typeof data.id === 'string' &&
      data.id <= through,
  );
}

export async function webPushEnabled() {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return Boolean(
    localStorage.getItem(installationKey) && (await registration?.pushManager.getSubscription()),
  );
}

export async function enableWebPush(api: ApiClients['interaction'], key: string) {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Разрешите уведомления для сайта в настройках браузера.');
  }
  await navigator.serviceWorker.register('/sozhiteli-push-sw.js');
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const currentId = localStorage.getItem(installationKey);
  if (existing && !currentId) await existing.unsubscribe();
  const applicationServerKey = Uint8Array.from(
    atob(key.replaceAll('-', '+').replaceAll('_', '/')),
    (character) => character.charCodeAt(0),
  );
  const subscription =
    (currentId ? existing : null) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    }));
  const shape = subscription.toJSON();
  const id = currentId ?? crypto.randomUUID();
  localStorage.setItem(installationKey, id);
  try {
    const { response } = await api.PUT('/v1/push/subscriptions/{installation_id}', {
      params: { path: { installation_id: id } },
      body: {
        provider: 'web',
        destination: subscription.endpoint,
        p256dh: shape.keys?.p256dh,
        auth: shape.keys?.auth,
      },
    });
    if (!response.ok) throw new Error();
  } catch {
    await subscription.unsubscribe();
    localStorage.removeItem(installationKey);
    throw new Error('Не удалось сохранить подписку. Попробуйте ещё раз.');
  }
}

export async function disableWebPush(api: ApiClients['interaction']) {
  if (!supportsWebPush()) return;
  const id = localStorage.getItem(installationKey);
  if (!id) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  const results = await Promise.allSettled([
    subscription?.unsubscribe(),
    api.DELETE('/v1/push/subscriptions/{installation_id}', { params: { path: { installation_id: id } } }),
  ]);
  const deleted = results[1].status === 'fulfilled' && results[1].value.response.ok;
  const unsubscribed = results[0].status === 'fulfilled' && results[0].value !== false;
  if (!deleted && !unsubscribed) throw new Error('Не удалось отключить уведомления.');
  if (deleted) localStorage.removeItem(installationKey);
}
