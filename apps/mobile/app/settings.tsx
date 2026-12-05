import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { Button, Loading, Note, PageTitle, Panel, Screen, T } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBlocks } from '@/lib/blocks';
import {
  disableNativePush,
  enableNativePush,
  nativePushAvailable,
  nativePushEnabled,
} from '@/lib/native-push';

function Settings() {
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
      <BlockedUsers />
    </Screen>
  );
}

function BlockedUsers() {
  const api = useApi();
  const { ids, problem, reload } = useBlocks();
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!ids?.size) return;
    const request = new AbortController();
    api.matching
      .GET('/v1/blocks/names', { signal: request.signal })
      .then(({ data }) => {
        if (data && !request.signal.aborted) {
          setNames(
            Object.fromEntries(data.items.map(({ user_id, display_name }) => [user_id, display_name])),
          );
        }
      })
      .catch(() => undefined);
    return () => request.abort();
  }, [api, ids]);

  async function unblock(id: string) {
    setBusy(id);
    setFailed(false);
    try {
      const { response } = await api.interaction.DELETE('/v1/blocks/{user_id}', {
        params: { path: { user_id: id } },
      });
      if (!response.ok) setFailed(true);
      else await reload();
    } catch {
      setFailed(true);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Panel title="Заблокированные">
      {problem && <Note>Не удалось загрузить список.</Note>}
      {!ids?.size && !problem && <T muted>{ids ? 'Список пуст.' : 'Загружаем список…'}</T>}
      {ids &&
        [...ids].map((id) => (
          <Button
            key={id}
            title={
              busy === id
                ? 'Снимаем блокировку…'
                : `Разблокировать: ${names[id] ?? `пользователь …${id.slice(-6)}`}`
            }
            disabled={Boolean(busy)}
            onPress={() => void unblock(id)}
          />
        ))}
      {failed && <Note>Не удалось снять блокировку.</Note>}
    </Panel>
  );
}

export default function SettingsRoute() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'anonymous') return <Redirect href="/" />;
  return <Settings />;
}
