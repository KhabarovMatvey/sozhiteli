'use client';

import { formatActivityDate, useActivityNames, useChatInbox } from '@sozhiteli/api-client/activity';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import Link from 'next/link';
import { useState } from 'react';

import { Avatar } from '@/components/avatar';
import { RequireAuth } from '@/components/require-auth';
import { EmptyState, ErrorMessage, Loading } from '@/components/states';
import { useApi } from '@/lib/api';
import { usePageVisible } from '@/lib/visibility';

function ChatList() {
  const [archived, setArchived] = useState(false);
  return (
    <div className="stack">
      <div className="row" role="group" aria-label="Список чатов">
        <button
          type="button"
          className={archived ? 'btn' : 'btn btn-accent'}
          aria-pressed={!archived}
          onClick={() => setArchived(false)}
        >
          Активные
        </button>
        <button
          type="button"
          className={archived ? 'btn btn-accent' : 'btn'}
          aria-pressed={archived}
          onClick={() => setArchived(true)}
        >
          Архив
        </button>
      </div>
      <ChatListItems key={String(archived)} archived={archived} />
    </div>
  );
}

function ChatListItems({ archived }: { archived: boolean }) {
  const api = useApi();
  const inbox = useChatInbox(api.interaction, usePageVisible(), archived);
  const ids = inbox.items.map((item) => item.counterpart_id);
  const names = useActivityNames(api.matching, ids);
  const photos = useProfilePhotos(api.profile, ids);
  return (
    <div className="stack">
      {inbox.problem && (
        <div className="stack">
          <ErrorMessage problem={inbox.problem} />
          <button type="button" className="btn" disabled={inbox.loading} onClick={() => inbox.reload()}>
            Повторить
          </button>
        </div>
      )}
      {inbox.loading && inbox.items.length === 0 && <Loading />}
      {!inbox.loading && !inbox.problem && inbox.items.length === 0 && (
        <EmptyState title={archived ? 'Архив пуст' : 'Пока нет диалогов'}>
          {!archived && (
            <>
              <p className="muted">Диалог появится, когда один из вас примет запрос на знакомство.</p>
              <Link className="btn" href="/requests">
                К запросам
              </Link>
            </>
          )}
        </EmptyState>
      )}
      {inbox.items.length > 0 && (
        <ul className="panel activity-list inbox">
          {inbox.items.map((item) => {
            const name = names[item.counterpart_id] ?? 'Собеседник';
            return (
              <li key={item.request_id}>
                <Link className="inbox-row" href={`/requests/${item.request_id}/chat`}>
                  <Avatar id={item.counterpart_id} name={name} photo={photos[item.counterpart_id]} />
                  <span className="inbox-message">
                    <strong>{name}</strong>
                    <span>
                      {item.last_message?.sent_by_me ? 'Вы: ' : ''}
                      {item.last_message?.text ?? 'Начните разговор'}
                    </span>
                  </span>
                  <span className="inbox-meta">
                    <time dateTime={item.activity_at}>{formatActivityDate(item.activity_at)}</time>
                    {item.unread_count > 0 && (
                      <span className="counter" aria-label={`Непрочитанных: ${item.unread_count}`}>
                        {item.unread_count}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {inbox.cursor && (
        <button
          type="button"
          className="btn"
          disabled={inbox.loading}
          onClick={() => inbox.reload(inbox.cursor)}
        >
          Ещё диалоги
        </button>
      )}
    </div>
  );
}

export default function ChatsPage() {
  return (
    <main className="page page-narrow">
      <RequireAuth>
        <div className="page-head">
          <h1>Чаты</h1>
        </div>
        <ChatList />
      </RequireAuth>
    </main>
  );
}
