import {
  formatActivityDate,
  notificationLabels,
  useActivityNames,
  useNotifications,
} from '@sozhiteli/api-client/activity';
import { Redirect, router, useIsFocused } from 'expo-router';

import { Button, ErrorBox, Loading, Note, Panel, Screen, T } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAppActive } from '@/lib/app-active';
import { useAuth } from '@/lib/auth';
import { dismissNativeNotification } from '@/lib/native-push';

function Notifications() {
  const api = useApi();
  const focused = useIsFocused();
  const foreground = useAppActive();
  const { items, loading, next, problem, reload, markRead } = useNotifications(
    api.interaction,
    focused && foreground,
    dismissNativeNotification,
  );
  const names = useActivityNames(
    api.matching,
    items.map((item) => item.counterpart_id),
  );

  return (
    <Screen>
      <Button title="Обновить" disabled={loading} onPress={() => reload()} />
      {problem && <ErrorBox problem={problem} />}
      {loading && items.length === 0 && <Loading />}
      {!loading && !problem && !next && items.length === 0 && (
        <Note kind="empty" icon="🔔">
          Уведомлений пока нет
        </Note>
      )}
      {items.map((item) => (
        <Panel key={item.id} title={notificationLabels[item.kind]}>
          <T muted size={13}>
            {names[item.counterpart_id] && `${names[item.counterpart_id]} · `}
            {formatActivityDate(item.created_at)}
          </T>
          <Button
            primary
            title="Открыть"
            onPress={() => {
              if (item.kind !== 'chat_message') void markRead(item.id);
              if (item.kind === 'chat_message' || item.kind === 'request_accepted') {
                router.push({ pathname: '/chat/[requestId]', params: { requestId: item.request_id } });
              } else {
                router.push({
                  pathname: '/requests',
                  params: {
                    direction: item.direction,
                    counterpart_id: item.counterpart_id,
                    ...(item.kind === 'agreement_updated' ? { agreement: item.request_id } : {}),
                  },
                });
              }
            }}
          />
          <Button title="Отметить прочитанным" onPress={() => void markRead(item.id)} />
        </Panel>
      ))}
      {next && <Button title="Показать ещё" disabled={loading} onPress={() => reload(next)} />}
    </Screen>
  );
}

export default function NotificationsRoute() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'anonymous') return <Redirect href="/" />;
  return <Notifications />;
}
