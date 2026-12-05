'use client';

import {
  type InteractionSchemas,
  type MatchingSchemas,
  type Problem,
  formatBudget,
  formatDate,
  networkProblem,
  problemMessage,
} from '@sozhiteli/api-client';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';

import { AgreementEditor } from '@/components/agreement-editor';
import { Avatar } from '@/components/avatar';
import { MatchChip, candidateTitle, cityName } from '@/components/candidate-summary';
import { RequireAuth } from '@/components/require-auth';
import { EmptyState, ErrorMessage, Loading } from '@/components/states';
import { useApi } from '@/lib/api';
import { useBlocks } from '@/lib/blocks';
import { refreshIncomingCount, useIncomingCount } from '@/lib/incoming';
import { useCities } from '@/lib/reference';

type Direction = InteractionSchemas['Direction'];
type ContactRequest = InteractionSchemas['ContactRequest'];
type Card = MatchingSchemas['CandidateCard'];

const statusChips: Record<ContactRequest['status'], { text: string; tone: string }> = {
  pending: { text: 'ждёт ответа', tone: 'chip-mid' },
  accepted: { text: 'принят', tone: 'chip-good' },
  declined: { text: 'отклонён', tone: 'chip-low' },
  cancelled: { text: 'отозван', tone: '' },
};

function RequestsList({
  direction,
  counterpart,
  agreement,
}: {
  direction: Direction;
  counterpart?: string;
  agreement?: string;
}) {
  const api = useApi();
  const router = useRouter();
  const cities = useCities();
  const [items, setItems] = useState<ContactRequest[]>([]);
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [actionProblem, setActionProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openAgreement, setOpenAgreement] = useState<string | null>(agreement ?? null);
  const blocks = useBlocks();

  const load = useCallback(
    async (cursor: string | null) => {
      setLoading(true);
      const { data, error } = await api.interaction.GET('/v1/contact-requests', {
        params: { query: { direction, cursor: cursor ?? undefined, counterpart_id: counterpart } },
      });
      if (!data) {
        setLoading(false);
        setProblem(error ?? null);
        return;
      }
      // Карточки собеседников страницы - одним запросом.
      const ids = [...new Set(data.items.map((r) => r.counterpart_id))];
      if (ids.length > 0) {
        const found = await api.matching.POST('/v1/candidates/lookup', { body: { user_ids: ids } });
        const fetched = found.data?.items ?? [];
        setCards((prev) => ({ ...prev, ...Object.fromEntries(fetched.map((c) => [c.user_id, c])) }));
      }
      setLoading(false);
      setProblem(null);
      setItems((prev) => (cursor ? [...prev, ...data.items] : data.items));
      setNext(data.next_cursor);
    },
    [api, counterpart, direction],
  );

  useEffect(() => {
    // Первая страница при открытии вкладки.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(null);
  }, [load]);

  async function answer(id: string, action: 'accept' | 'decline' | 'cancel') {
    setActionProblem(null);
    setBusy(id);
    const path = `/v1/contact-requests/{request_id}/${action}` as const;
    try {
      const { data, error } = await api.interaction.POST(path, { params: { path: { request_id: id } } });
      if (data) {
        setItems((prev) => prev.map((r) => (r.id === id ? data : r)));
        refreshIncomingCount();
        if (action === 'accept' && data.chat_available) router.push(`/requests/${id}/chat`);
      } else setActionProblem(error ?? networkProblem);
    } catch {
      setActionProblem(networkProblem);
    } finally {
      setBusy(null);
    }
  }

  // Запросы с заблокированными не показываются: блокировка их уже закрыла.
  const visible = items.filter((r) => !blocks.ids?.has(r.counterpart_id));
  const photos = useProfilePhotos(api.profile, blocks.ids ? visible.map((r) => r.counterpart_id) : []);

  if (problem) return <ErrorMessage problem={problem} />;
  if (loading && items.length === 0) return <Loading />;
  if (visible.length === 0 && !next) {
    if (counterpart) return <EmptyState title="Запрос недоступен" icon="✉️" />;
    return direction === 'incoming' ? (
      <EmptyState icon="📭" title="Входящих запросов пока нет">
        <p className="muted">Когда кто-то предложит познакомиться, запрос появится здесь.</p>
      </EmptyState>
    ) : (
      <EmptyState icon="✉️" title="Вы ещё никому не писали">
        <p className="muted">Предложите знакомство на странице анкеты подходящего человека.</p>
        <Link href="/candidates" className="btn btn-primary">
          Смотреть кандидатов
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="stack">
      {actionProblem && (
        <div className="alert" role="alert">
          <p>{problemMessage(actionProblem)}</p>
        </div>
      )}
      {visible.map((r) => {
        const card = cards[r.counterpart_id];
        const chip = statusChips[r.status];
        const city = card ? cityName(cities.data, card.city_id) : undefined;
        return (
          <article key={r.id} className="panel request">
            <Avatar
              id={r.counterpart_id}
              name={card?.display_name ?? '?'}
              size="m"
              photo={photos[r.counterpart_id]}
            />
            <div className="stack stack-tight">
              <div className="row">
                {card ? (
                  <Link href={`/candidates/${r.counterpart_id}`} className="tile-title">
                    {candidateTitle(card)}
                  </Link>
                ) : (
                  <span className="muted">Анкета недоступна</span>
                )}
                <span className={`chip ${chip.tone}`}>{chip.text}</span>
              </div>
              {card && (
                <>
                  <span className="small">
                    <strong>{formatBudget(card.budget_min_rub, card.budget_max_rub)}</strong>
                    {city ? ` · ${city}` : ''} · {card.occupation}
                  </span>
                  <span>
                    <MatchChip card={card} />
                  </span>
                </>
              )}
              <span className="small muted">
                {direction === 'incoming' ? 'Получен' : 'Отправлен'} {formatDate(r.created_at)}
              </span>
              {r.introduction && <p className="request-introduction">{r.introduction}</p>}
            </div>
            <div className="request-actions">
              {r.status === 'pending' && direction === 'outgoing' && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() => void answer(r.id, 'cancel')}
                >
                  Отозвать запрос
                </button>
              )}
              {r.chat_available && (
                <Link className="btn btn-accent" href={`/requests/${r.id}/chat`}>
                  Открыть чат
                </Link>
              )}
              {r.chat_available && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setOpenAgreement(openAgreement === r.id ? null : r.id)}
                >
                  {openAgreement === r.id ? 'Скрыть договорённости' : 'Договорённости'}
                </button>
              )}
              {r.status === 'pending' && direction === 'incoming' && (
                <>
                  <button
                    type="button"
                    className="btn btn-accent"
                    disabled={busy === r.id}
                    onClick={() => void answer(r.id, 'accept')}
                  >
                    Принять и открыть чат
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy === r.id}
                    onClick={() => void answer(r.id, 'decline')}
                  >
                    Отклонить
                  </button>
                </>
              )}
            </div>
            {r.chat_available && openAgreement === r.id && (
              <div className="request-extra">
                <AgreementEditor requestId={r.id} />
              </div>
            )}
          </article>
        );
      })}
      {next && (
        <div className="center">
          <button type="button" className="btn" disabled={loading} onClick={() => void load(next)}>
            {loading ? 'Загружаем…' : 'Показать ещё'}
          </button>
        </div>
      )}
    </div>
  );
}

/** Заблокированные: здесь блокировку можно снять, не открывая анкету. */
function BlockedList() {
  const api = useApi();
  const blocks = useBlocks();
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const ids = blocks.ids ? [...blocks.ids] : [];
  const key = ids.join(',');

  useEffect(() => {
    if (!key) return;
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
  }, [api, key]);

  async function unblock(id: string) {
    setBusy(id);
    setProblem(null);
    const { response, error } = await api.interaction.DELETE('/v1/blocks/{user_id}', {
      params: { path: { user_id: id } },
    });
    setBusy(null);
    if (response.ok) await blocks.reload();
    else setProblem(error ?? null);
  }

  if (ids.length === 0) return null;
  return (
    <section className="mt-24">
      <h2 className="mb-12">Заблокированные</h2>
      {problem && (
        <div className="alert" role="alert">
          <p>{problemMessage(problem)}</p>
        </div>
      )}
      <div className="stack">
        {ids.map((id) => {
          const name = names[id] ?? `Пользователь …${id.slice(-6)}`;
          return (
            <article key={id} className="panel request">
              <Avatar id={id} name={name} size="m" />
              <span>{name}</span>
              <div className="request-actions">
                <button type="button" className="btn" disabled={busy === id} onClick={() => void unblock(id)}>
                  Разблокировать
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function RequestsScreen({
  initialDirection,
  counterpart,
  agreement,
}: {
  initialDirection: Direction;
  counterpart?: string;
  agreement?: string;
}) {
  const [direction, setDirection] = useState(initialDirection);
  const incoming = useIncomingCount();
  return (
    <>
      <div className="page-head">
        <h1>Запросы на знакомство</h1>
        {counterpart && (
          <Link className="btn" href="/requests">
            Все запросы
          </Link>
        )}
      </div>
      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={direction === 'incoming'}
          onClick={() => setDirection('incoming')}
        >
          Входящие {incoming > 0 && <span className="counter">{incoming}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={direction === 'outgoing'}
          onClick={() => setDirection('outgoing')}
        >
          Исходящие
        </button>
      </div>
      <RequestsList key={direction} direction={direction} counterpart={counterpart} agreement={agreement} />
      <BlockedList />
    </>
  );
}

function RoutedRequests() {
  const params = useSearchParams();
  const direction = params.get('direction') === 'outgoing' ? 'outgoing' : 'incoming';
  const counterpart = params.get('counterpart_id') ?? undefined;
  const agreement = params.get('agreement') ?? undefined;
  return (
    <RequestsScreen
      key={`${direction}:${counterpart}:${agreement}`}
      initialDirection={direction}
      counterpart={counterpart}
      agreement={agreement}
    />
  );
}

export default function RequestsPage() {
  return (
    <main className="page page-narrow">
      <RequireAuth>
        <Suspense fallback={<Loading />}>
          <RoutedRequests />
        </Suspense>
      </RequireAuth>
    </main>
  );
}
