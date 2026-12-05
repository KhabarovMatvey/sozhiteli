import {
  formatActivityDate,
  notificationLabels,
  useActivityNames,
  useNotifications,
} from '@sozhiteli/api-client/activity';
import { Redirect, router } from 'expo-router';

import { Button, ErrorBox, Loading, Note, Panel, Screen, T } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function Notifications() {
  const api = useApi();
  const { items, loading, next, problem, reload, markRead } = useNotifications(api.interaction);
  const names = useActivityNames(
    api.matching,
    items.map((item) => item.counterpart_id),
  );

  return (
    <Screen>
      <Button title="Обновить" disabled={loading} onPress={() => reload()} />
      {problem && <ErrorBox problem={problem} />}
      {loading && items.length === 0 && <Loading />}
      {!loading && !problem && items.length === 0 && (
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
            primary={!item.read}
            title="Открыть"
            onPress={() => {
              if (!item.read) void markRead(item.id);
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
          {!item.read && <Button title="Отметить прочитанным" onPress={() => void markRead(item.id)} />}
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
