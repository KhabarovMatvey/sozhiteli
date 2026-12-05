import { router } from 'expo-router';
import { useEffect } from 'react';

import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { enableNativePush, nativePushAvailable, nativePushEnabled } from '@/lib/native-push';

export function PushNavigation() {
  const api = useApi();
  const { status } = useAuth();

  useEffect(() => {
    if (!nativePushAvailable || status !== 'authenticated') return;
    let active = true;
    let responseSubscription: { remove: () => void } | undefined;
    function refresh() {
      void nativePushEnabled()
        .then((enabled) => {
          if (active && enabled) return enableNativePush(api.interaction, false);
        })
        .catch(() => {});
    }
    void import('expo-notifications')
      .then((notifications) => {
        if (!active) return;
        const open = (response: ReturnType<typeof notifications.getLastNotificationResponse>) => {
          if (!response) return;
          const { request_id, kind } = response.notification.request.content.data ?? {};
          notifications.clearLastNotificationResponse();
          if (
            (kind === 'chat_message' || kind === 'request_accepted') &&
            typeof request_id === 'string' &&
            /^[0-9a-f-]{36}$/i.test(request_id)
          ) {
            router.push({ pathname: '/chat/[requestId]', params: { requestId: request_id } });
          } else {
            router.push('/notifications');
          }
        };
        responseSubscription = notifications.addNotificationResponseReceivedListener(open);
        open(notifications.getLastNotificationResponse());
        refresh();
      })
      .catch(() => {});
    return () => {
      active = false;
      responseSubscription?.remove();
    };
  }, [api, status]);

  return null;
}
