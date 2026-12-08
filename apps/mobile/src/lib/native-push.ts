import type { ApiClients } from '@sozhiteli/api-client';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const installationKey = 'sozhiteli-push-installation';
const preferenceKey = 'sozhiteli-push-enabled';
const projectID =
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID ??
  Constants.easConfig?.projectId ??
  Constants.expoConfig?.extra?.eas?.projectId;

export const nativePushAvailable =
  Platform.OS !== 'web' && typeof projectID === 'string' && Boolean(projectID);

async function dismissNativePush(matches: (data: Record<string, unknown> | undefined) => boolean) {
  if (!nativePushAvailable) return;
  const { getPresentedNotificationsAsync, dismissNotificationAsync } = await import('expo-notifications');
  const presented = await getPresentedNotificationsAsync();
  await Promise.all(
    presented
      .filter(({ request }) => matches(request.content.data))
      .map(({ request }) => dismissNotificationAsync(request.identifier)),
  );
}

export function dismissNativeNotification(id: string) {
  return dismissNativePush((data) => data?.notification_id === id);
}

export function dismissNativeChatNotifications(requestId: string, through: string) {
  return dismissNativePush(
    (data) =>
      data?.kind === 'chat_message' &&
      data.request_id === requestId &&
      typeof data.notification_id === 'string' &&
      data.notification_id <= through,
  );
}

export async function nativePushEnabled() {
  return nativePushAvailable && (await SecureStore.getItemAsync(preferenceKey)) === 'yes';
}

export async function enableNativePush(api: ApiClients['interaction'], askPermission = true) {
  if (!nativePushAvailable) throw new Error('В этой сборке мобильные пуши ещё не настроены.');
  const notifications = await import('expo-notifications');
  if (Platform.OS === 'android')
    await notifications.setNotificationChannelAsync('sozhiteli', {
      name: 'Сообщения и запросы',
      importance: notifications.AndroidImportance.DEFAULT,
    });
  let permission = await notifications.getPermissionsAsync();
  if (askPermission && !permission.granted) permission = await notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Разрешите уведомления в настройках телефона.');
  let id = await SecureStore.getItemAsync(installationKey);
  if (!id) {
    id = randomUUID();
    await SecureStore.setItemAsync(installationKey, id);
  }
  const token = (await notifications.getExpoPushTokenAsync({ projectId: projectID })).data;
  const { response } = await api.PUT('/v1/push/subscriptions/{installation_id}', {
    params: { path: { installation_id: id } },
    body: { provider: 'expo', destination: token },
  });
  if (!response.ok) throw new Error('Не удалось подключить уведомления.');
  await SecureStore.setItemAsync(preferenceKey, 'yes');
}

export async function disableNativePush(api: ApiClients['interaction']) {
  if (!nativePushAvailable || !(await nativePushEnabled())) return;
  const id = await SecureStore.getItemAsync(installationKey);
  if (!id) return;
  const notifications = await import('expo-notifications');
  const results = await Promise.allSettled([
    api.DELETE('/v1/push/subscriptions/{installation_id}', { params: { path: { installation_id: id } } }),
    notifications.unregisterForNotificationsAsync(),
  ]);
  if (
    !(results[0].status === 'fulfilled' && results[0].value.response.ok) &&
    results[1].status !== 'fulfilled'
  ) {
    throw new Error('Не удалось отключить уведомления.');
  }
  await SecureStore.deleteItemAsync(preferenceKey);
}
