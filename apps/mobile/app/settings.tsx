import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { Button, Loading, Note, PageTitle, Panel, Screen, T } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  disableNativePush,
  enableNativePush,
  nativePushAvailable,
  nativePushEnabled,
} from '@/lib/native-push';

function PushSettings() {
  const api = useApi();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    void nativePushEnabled()
      .then(setEnabled)
      .catch(() => {});
  }, []);

  async function toggle() {
    setBusy(true);
    setError(undefined);
    try {
      if (enabled) await disableNativePush(api.interaction);
      else await enableNativePush(api.interaction);
      setEnabled(!enabled);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось изменить подписку.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <PageTitle title="Настройки" />
      <Panel title="Пуш-уведомления">
        <T muted>Сообщения и запросы на знакомство, когда приложение закрыто.</T>
        {nativePushAvailable ? (
          <Button
            primary
            disabled={busy}
            onPress={() => void toggle()}
            title={busy ? 'Подождите…' : enabled ? 'Отключить уведомления' : 'Включить уведомления'}
          />
        ) : (
          <T muted>Для мобильных пушей нужна сборка с настроенным Expo-проектом.</T>
        )}
        {error && <Note>{error}</Note>}
      </Panel>
    </Screen>
  );
}

export default function SettingsRoute() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'anonymous') return <Redirect href="/" />;
  return <PushSettings />;
}
