'use client';

import {
  formatActivityDate,
  notificationLabels,
  useActivityNames,
  useNotifications,
} from '@sozhiteli/api-client/activity';
import Link from 'next/link';

import { RequireAuth } from '@/components/require-auth';
import { EmptyState, ErrorMessage, Loading } from '@/components/states';
import { useApi } from '@/lib/api';
import { usePageVisible } from '@/lib/visibility';
import { dismissWebNotification } from '@/lib/web-push';

function Notifications() {
  const api = useApi();
  const visible = usePageVisible();
  const { items, loading, next, problem, reload, markRead } = useNotifications(
    api.interaction,
    visible,
    dismissWebNotification,
  );
  const names = useActivityNames(
    api.matching,
    items.map((item) => item.counterpart_id),
  );

  return (
    <>
      <div className="page-head">
        <h1>Уведомления</h1>
        <button className="btn" type="button" onClick={() => reload()} disabled={loading}>
          Обновить
        </button>
      </div>
      {problem && <ErrorMessage problem={problem} />}
      {loading && items.length === 0 && <Loading />}
      {!loading && !problem && !next && items.length === 0 && (
        <EmptyState icon="🔔" title="Уведомлений пока нет" />
      )}
      <ul className="stack activity-list" aria-label="Уведомления">
        {items.map((item) => {
          const href =
            item.kind === 'chat_message' || item.kind === 'request_accepted'
              ? `/requests/${item.request_id}/chat`
              : {
                  pathname: '/requests',
                  query: {
                    direction: item.direction,
                    counterpart_id: item.counterpart_id,
                    ...(item.kind === 'agreement_updated' ? { agreement: item.request_id } : {}),
                  },
                };
          return (
            <li className="panel notification" key={item.id}>
              <div>
                <Link
                  href={href}
                  className="tile-title"
                  onClick={() => {
                    if (item.kind !== 'chat_message') void markRead(item.id);
                  }}
                >
                  {notificationLabels[item.kind]}
                </Link>
                <p className="small muted">
                  {names[item.counterpart_id] && `${names[item.counterpart_id]} · `}
                  {formatActivityDate(item.created_at)}
                </p>
              </div>
              <button className="btn btn-ghost" type="button" onClick={() => void markRead(item.id)}>
                Отметить прочитанным
              </button>
            </li>
          );
        })}
      </ul>
      {next && (
        <button className="btn mt-16" type="button" disabled={loading} onClick={() => reload(next)}>
          Показать ещё
        </button>
      )}
    </>
  );
}

export default function NotificationsPage() {
  return (
    <main className="page page-narrow">
      <RequireAuth>
        <Notifications />
      </RequireAuth>
    </main>
  );
}
