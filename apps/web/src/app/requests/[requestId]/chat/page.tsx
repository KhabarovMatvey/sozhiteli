'use client';

import { contactUrl, networkProblem, type Problem } from '@sozhiteli/api-client';
import { presentChatMessages, useActivityNames, useConversation } from '@sozhiteli/api-client/activity';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';

import { AgreementEditor } from '@/components/agreement-editor';
import { Avatar } from '@/components/avatar';
import { RequireAuth } from '@/components/require-auth';
import { SafetyActions } from '@/components/safety-actions';
import { ErrorMessage, Loading } from '@/components/states';
import { useApi } from '@/lib/api';
import { usePageVisible } from '@/lib/visibility';

function Chat({ requestId }: { requestId: string }) {
  const api = useApi();
  const router = useRouter();
  const visible = usePageVisible();
  const chat = useConversation(api.interaction, requestId, visible);
  const counterpart = chat.unavailable ? undefined : chat.counterpart;
  const photos = useProfilePhotos(api.profile, counterpart && visible ? [counterpart] : []);
  const names = useActivityNames(api.matching, counterpart ? [counterpart] : []);
  const name = (counterpart && names[counterpart]) || 'Собеседник';
  const [draft, setDraft] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactProblem, setContactProblem] = useState<Problem | null>(null);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const form = useRef<HTMLFormElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (log.current && atEnd.current) log.current.scrollTop = log.current.scrollHeight;
  }, [chat.items, counterpart]);

  function scrollToLatest() {
    atEnd.current = true;
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    setAwayFromLatest(false);
  }

  async function prepareContact() {
    setContactLoading(true);
    setContactProblem(null);
    try {
      const { data, error } = await api.interaction.GET('/v1/me/contact');
      if (data) {
        setDraft(contactUrl(data));
        setToolsOpen(false);
        composer.current?.focus();
      } else setContactProblem(error ?? networkProblem);
    } catch {
      setContactProblem(networkProblem);
    } finally {
      setContactLoading(false);
    }
  }

  return (
    <section className="conversation" aria-label="Чат">
      <header className="chat-header">
        <Link className="chat-back" href="/chats" aria-label="К чатам">
          ‹
        </Link>
        {counterpart && <Avatar id={counterpart} name={name} photo={photos[counterpart]} />}
        <h1>{counterpart ? name : 'Чат'}</h1>
        {counterpart && (
          <button
            className="btn btn-small chat-tools-button"
            type="button"
            aria-expanded={toolsOpen}
            aria-controls="chat-tools"
            onClick={() => setToolsOpen(!toolsOpen)}
          >
            {toolsOpen ? 'Свернуть' : 'Действия'}
          </button>
        )}
      </header>
      {!counterpart ? (
        <div className="chat-state">
          {(chat.sendProblem ?? chat.problem) && <ErrorMessage problem={chat.sendProblem ?? chat.problem} />}
          {!chat.unavailable &&
            (chat.problem ? (
              <button className="btn" type="button" onClick={() => void chat.retry()}>
                Повторить
              </button>
            ) : (
              <Loading />
            ))}
        </div>
      ) : (
        <>
          {toolsOpen && (
            <div className="chat-tools stack" id="chat-tools">
              <div className="row">
                <Link className="btn btn-small" href={`/candidates/${counterpart}`}>
                  Анкета
                </Link>
                <button
                  className="btn btn-small"
                  type="button"
                  onClick={() => setAgreementOpen(!agreementOpen)}
                >
                  {agreementOpen ? 'Скрыть договорённости' : 'Договорённости'}
                </button>
                <button
                  className="btn btn-small"
                  type="button"
                  disabled={contactLoading || chat.sending || Boolean(draft.trim())}
                  onClick={() => void prepareContact()}
                >
                  Добавить контакт в сообщение
                </button>
              </div>
              {contactProblem?.code === 'contact_not_found' ? (
                <p className="small muted">
                  Можно вписать ссылку в сообщение или <Link href="/contact">сохранить контакт</Link>.
                </p>
              ) : (
                contactProblem && <ErrorMessage problem={contactProblem} />
              )}
              {agreementOpen && <AgreementEditor requestId={requestId} />}
              <SafetyActions
                userId={counterpart}
                blocked={false}
                onBlockedChange={() => router.replace('/chats')}
              />
            </div>
          )}
          <div className="chat-history">
            <div
              className="chat-log"
              ref={log}
              role="log"
              aria-label="Переписка"
              tabIndex={0}
              onScroll={(event) => {
                const el = event.currentTarget;
                atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
                setAwayFromLatest(!atEnd.current);
              }}
            >
              {chat.older && (
                <button
                  className="chat-older"
                  type="button"
                  disabled={chat.loadingOlder}
                  onClick={() => {
                    atEnd.current = false;
                    void chat.loadOlder();
                  }}
                >
                  {chat.loadingOlder ? 'Загружаем…' : 'Предыдущие сообщения'}
                </button>
              )}
              {chat.items.length === 0 && (
                <div className="chat-empty">
                  <strong>Начните разговор</strong>
                  <p>Сообщений пока нет</p>
                </div>
              )}
              <ol className="activity-list chat-messages">
                {presentChatMessages(chat.items).map(({ message, dayLabel, grouped, time }) => (
                  <li
                    className={`chat-entry${message.sent_by_me ? ' chat-mine' : ''}${grouped ? ' chat-grouped' : ''}`}
                    key={message.id}
                  >
                    {dayLabel && <span className="chat-date">{dayLabel}</span>}
                    <div className="chat-bubble">
                      <p>{message.text}</p>
                      <div className="chat-meta">
                        <time dateTime={message.created_at}>{time}</time>
                        {message.sent_by_me && (
                          <span role="img" aria-label="Отправлено">
                            ✓
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            {awayFromLatest && (
              <button
                className="chat-latest"
                type="button"
                aria-label="К последним сообщениям"
                onClick={scrollToLatest}
              >
                ↓
              </button>
            )}
          </div>
          <form
            ref={form}
            className="chat-composer"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await chat.send(draft)) {
                setDraft('');
                scrollToLatest();
              }
            }}
          >
            {chat.problem && <ErrorMessage problem={chat.problem} />}
            {chat.sendProblem && <ErrorMessage problem={chat.sendProblem} />}
            <div className="chat-compose-row">
              <textarea
                ref={composer}
                aria-label="Сообщение"
                placeholder="Сообщение"
                rows={1}
                maxLength={2000}
                value={draft}
                readOnly={chat.sending || contactLoading}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (!chat.sending && draft.trim()) form.current?.requestSubmit();
                  }
                }}
              />
              <button
                className="chat-send"
                type="submit"
                aria-label={chat.sending ? 'Отправляем сообщение' : 'Отправить сообщение'}
                disabled={chat.sending || !draft.trim()}
              >
                {chat.sending ? '…' : '↑'}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}

export default function ChatPage() {
  const { requestId } = useParams<{ requestId: string }>();
  return (
    <main className="page page-narrow chat-page">
      <RequireAuth>
        <Chat key={requestId} requestId={requestId} />
      </RequireAuth>
    </main>
  );
}
