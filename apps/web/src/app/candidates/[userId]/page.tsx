'use client';

import {
  type InteractionSchemas,
  type MatchingSchemas,
  type Problem,
  contactLabel,
  contactUrl,
  formatBudget,
  formatRub,
  optionLabel,
  placeCosts,
  problemMessage,
  questionTitle,
} from '@sozhiteli/api-client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Avatar } from '@/components/avatar';
import { RoomGallery } from '@/components/room-gallery';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { CandidateSpecs, MatchChip, candidateTitle } from '@/components/candidate-summary';
import { RequireAuth } from '@/components/require-auth';
import { SafetyActions } from '@/components/safety-actions';
import { ErrorMessage, Loading } from '@/components/states';
import { useApi } from '@/lib/api';
import { useBlocks } from '@/lib/blocks';
import { useFavorites } from '@/lib/favorites';
import { useCities, useQuestionnaire } from '@/lib/reference';

type Detail = MatchingSchemas['CandidateDetail'];
type Habit = MatchingSchemas['HabitComparison'];
type ContactRequest = InteractionSchemas['ContactRequest'];

const conditionLabels: [keyof Detail['conditions'], string][] = [
  ['same_city', 'Один город'],
  ['budget_overlap', 'Бюджеты пересекаются'],
  ['move_in_overlap', 'Сроки заселения пересекаются'],
  ['roommate_gender_ok', 'Подходит по полу соседа'],
  ['scenario_ok', 'Подходит по сценарию поиска'],
  ['required_habits_ok', 'Обязательные привычки совпадают'],
];

const resultOrder: Habit['result'][] = ['difference', 'match', 'not_comparable'];

function Mark({ result }: { result: Habit['result'] }) {
  if (result === 'match')
    return (
      <span className="mark mark-yes" title="Совпадает">
        ✓
      </span>
    );
  if (result === 'difference')
    return (
      <span className="mark mark-no" title="Различается">
        ≠
      </span>
    );
  return (
    <span className="mark mark-none" title="Не с чем сравнить">
      ?
    </span>
  );
}

/** Состояние обмена контактами и кнопка запроса - правая панель. */
function ContactPanel({
  detail,
  blocked,
  canBlock,
  onBlockedChange,
}: {
  detail: Detail;
  blocked: boolean;
  canBlock: boolean;
  onBlockedChange: (blocked: boolean) => void;
}) {
  const api = useApi();
  const userId = detail.card.user_id;
  const [request, setRequest] = useState<ContactRequest | null | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sending, setSending] = useState(false);
  const favorites = useFavorites();
  const saved = favorites.ids?.has(userId) ?? false;

  async function toggleFavorite() {
    const params = { params: { path: { user_id: userId } } };
    const { error } = saved
      ? await api.interaction.DELETE('/v1/favorites/{user_id}', params)
      : await api.interaction.PUT('/v1/favorites/{user_id}', params);
    if (error) setProblem(error);
    else await favorites.reload();
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      (['outgoing', 'incoming'] as const).map((direction) =>
        api.interaction.GET('/v1/contact-requests', {
          params: { query: { direction, counterpart_id: userId, limit: 1 } },
        }),
      ),
    ).then((results) => {
      if (cancelled) return;
      const failed = results.find((r) => !r.data);
      if (failed) setProblem(failed.error ?? null);
      else
        setRequest(
          results.flatMap((r) => r.data?.items ?? []).find((item) => item.status !== 'cancelled') ?? null,
        );
    });
    return () => {
      cancelled = true;
    };
  }, [api, userId, blocked]);

  async function send() {
    setSending(true);
    setProblem(null);
    const { data, error } = await api.interaction.POST('/v1/contact-requests', {
      body: { recipient_id: userId },
    });
    setSending(false);
    if (data) setRequest(data);
    else setProblem(error ?? null);
  }

  const contact = request?.status === 'accepted' ? request.counterpart_contact : undefined;

  return (
    <aside className="panel sticky stack">
      <div>
        <div className="price">{formatBudget(detail.card.budget_min_rub, detail.card.budget_max_rub)}</div>
        <p className="small muted">
          {placeCosts(detail.card)
            ? `аренда за место; при заселении ${formatRub(placeCosts(detail.card)!.moveIn)}`
            : 'в месяц на человека, без коммунальных'}
        </p>
      </div>
      <MatchChip card={detail.card} />
      {favorites.ids && !blocked && (
        <button type="button" className="btn btn-block" onClick={() => void toggleFavorite()}>
          {saved ? '★ В избранном — убрать' : '☆ В избранное'}
        </button>
      )}

      {request === undefined && !problem && <Loading />}
      {blocked && <p className="info">Вы заблокировали этого человека: запросы и контакты недоступны.</p>}
      {!blocked && contact && (
        <>
          <p className="success">Вы обменялись контактами</p>
          <a className="contact-link" href={contactUrl(contact)} target="_blank" rel="noopener noreferrer">
            {contactLabel(contact)}
          </a>
          {request && (
            <Link className="btn btn-accent btn-block" href={`/requests/${request.id}/chat`}>
              Открыть чат
            </Link>
          )}
        </>
      )}
      {!blocked && request?.status === 'pending' && request.direction === 'outgoing' && (
        <p className="info">Запрос отправлен. Контакт появится здесь, когда кандидат его примет.</p>
      )}
      {!blocked && request?.status === 'pending' && request.direction === 'incoming' && (
        <>
          <p className="info">Этот человек уже прислал вам запрос.</p>
          <Link href="/requests" className="btn btn-accent btn-block">
            Ответить на запрос
          </Link>
        </>
      )}
      {!blocked && request?.status === 'declined' && <p className="muted">Запрос отклонён.</p>}
      {!blocked && request === null && (
        <>
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={sending}
            onClick={() => void send()}
          >
            {sending ? 'Отправляем…' : 'Запросить контакт'}
          </button>
          <p className="small muted">
            Кандидат увидит ваш контакт, только если примет запрос. Тогда и вы увидите его контакт.
          </p>
        </>
      )}
      {problem && (
        <div className="alert" role="alert">
          <p>{problemMessage(problem)}</p>
          {problem.code === 'contact_required' && <Link href="/contact">Указать контакт →</Link>}
        </div>
      )}
      {canBlock && <SafetyActions userId={userId} blocked={blocked} onBlockedChange={onBlockedChange} />}
    </aside>
  );
}

function CandidateScreen({ userId }: { userId: string }) {
  const api = useApi();
  const questionnaire = useQuestionnaire();
  const cities = useCities();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const blocks = useBlocks();
  const [blockedOverride, setBlockedOverride] = useState<boolean | null>(null);
  const blocked = blockedOverride ?? blocks.ids?.has(userId) ?? false;
  const photos = useProfilePhotos(
    api.profile,
    blocks.ids && !blocked && detail?.card.search_status === 'searching' ? [userId] : [],
  );

  useEffect(() => {
    let cancelled = false;
    api.matching
      .GET('/v1/candidates/{user_id}', { params: { path: { user_id: userId } } })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (data) setDetail(data);
        else setProblem(error ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [api, userId]);

  if (problem) return <ErrorMessage problem={problem} />;
  if (!detail) return <Loading />;

  const q = questionnaire.data;
  const habits = [...detail.habits].sort(
    (a, b) => resultOrder.indexOf(a.result) - resultOrder.indexOf(b.result),
  );
  const { matched_count: matched, compared_count: compared } = detail.card.compatibility;

  return (
    <div className="layout-detail">
      <div>
        <div className="page-head page-head-person">
          <Avatar id={detail.card.user_id} name={detail.card.display_name} size="l" photo={photos[userId]} />
          <div>
            <h1>{candidateTitle(detail.card)}</h1>
            <p className="muted">{detail.card.occupation}</p>
          </div>
        </div>

        {blocks.ids && !blocked && detail.card.scenario === 'room_offer' && <RoomGallery owner={userId} />}
        <section className="panel">
          <h2 className="panel-title">Характеристики</h2>
          <CandidateSpecs card={detail.card} cities={cities.data} />
        </section>

        <section className="panel">
          <h2 className="panel-title">Обязательные условия</h2>
          <ul className="checklist">
            {conditionLabels.map(([key, label]) => (
              <li key={key}>
                <span className={`mark ${detail.conditions[key] ? 'mark-yes' : 'mark-no'}`}>
                  {detail.conditions[key] ? '✓' : '✗'}
                </span>
                {label}
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <div className="page-head mb-12">
            <h2>Бытовые привычки</h2>
            {compared > 0 && (
              <span className="muted">
                совпадает {matched} из {compared}
              </span>
            )}
          </div>
          {compared > 0 && (
            <meter
              className="meter mb-12"
              min={0}
              max={compared}
              value={matched}
              aria-label={`Совпадает ${matched} из ${compared}`}
            />
          )}
          <p className="small muted mb-8">
            Сначала — различия: о них стоит договориться заранее. «?» — кто-то из вас не ответил на вопрос:
            уточните при знакомстве. «обяз.» — вопрос обязателен для одного из вас.
          </p>
          <div className="compare">
            <div className="compare-row compare-head">
              <span />
              <span>Вопрос</span>
              <span>Вы</span>
              <span>{detail.card.display_name}</span>
            </div>
            {habits.map((h) => (
              <div key={h.question_code} className="compare-row">
                <Mark result={h.result} />
                <span className="compare-question">
                  {questionTitle(q, h.question_code)}
                  {(h.required_by_me || h.required_by_them) && (
                    <span className="chip chip-info small">
                      обяз.
                      {h.required_by_me && h.required_by_them
                        ? ' для обоих'
                        : h.required_by_me
                          ? ' для вас'
                          : ' для кандидата'}
                    </span>
                  )}
                </span>
                <span>{optionLabel(q, h.question_code, h.my_option)}</span>
                <span>{optionLabel(q, h.question_code, h.their_option)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <ContactPanel
        detail={detail}
        blocked={blocked}
        canBlock={Boolean(blocks.ids)}
        onBlockedChange={setBlockedOverride}
      />
    </div>
  );
}

export default function CandidatePage() {
  const { userId } = useParams<{ userId: string }>();
  return (
    <main className="page">
      <p className="mb-16">
        <Link href="/candidates">← Все кандидаты</Link>
      </p>
      <RequireAuth>
        <CandidateScreen userId={userId} />
      </RequireAuth>
    </main>
  );
}
