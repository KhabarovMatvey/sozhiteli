'use client';

import {
  type MatchingSchemas,
  type Problem,
  type ProfileSchemas,
  formatBudget,
  networkProblem,
} from '@sozhiteli/api-client';
import Link from 'next/link';
import { candidateFilters, emptyCandidateFilters } from '@sozhiteli/api-client';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { useCallback, useEffect, useRef, useState } from 'react';

import { CandidateTile, cityName, shortDay } from '@/components/candidate-summary';
import { FavoritesList } from '@/components/favorites-list';
import { RequireAuth } from '@/components/require-auth';
import { EmptyState, ErrorMessage, TilesSkeleton } from '@/components/states';
import { useApi } from '@/lib/api';
import { useBlocks } from '@/lib/blocks';
import { useFavorites } from '@/lib/favorites';
import { type City, useCities } from '@/lib/reference';

type Card = MatchingSchemas['CandidateCard'];
type Profile = ProfileSchemas['Profile'];

/** Боковая панель: условия, по которым построена выдача. */
function MyConditions({ profile, cities }: { profile: Profile | null; cities?: City[] }) {
  if (!profile) return null;
  const city = cityName(cities, profile.city_id);
  return (
    <aside className="panel sticky">
      <h3 className="panel-title">Ваши условия</h3>
      <dl className="specs specs-stack">
        <div>
          <dt>Город</dt>
          <dd>{city ?? '—'}</dd>
        </div>
        <div>
          <dt>{profile.scenario === 'room_offer' ? 'Аренда за место' : 'Бюджет в месяц'}</dt>
          <dd>{formatBudget(profile.budget_min_rub, profile.budget_max_rub)}</dd>
        </div>
        <div>
          <dt>Заселение</dt>
          <dd>
            {shortDay(profile.move_in_from)} — {shortDay(profile.move_in_to)}
          </dd>
        </div>
        <div>
          <dt>Сосед</dt>
          <dd>{profile.roommate_gender === 'same' ? 'только того же пола' : 'пол не важен'}</dd>
        </div>
      </dl>
      {profile.search_status === 'paused' && (
        <p className="info small mt-16">Ваша анкета на паузе: другие вас не видят.</p>
      )}
      {profile.search_status === 'found' && (
        <p className="info small mt-16">Вы отметили, что сосед найден: другие вас не видят.</p>
      )}
      <Link href="/profile" className="btn btn-block mt-16">
        Изменить условия
      </Link>
    </aside>
  );
}

function CandidatesScreen() {
  const api = useApi();
  const cities = useCities();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [items, setItems] = useState<Card[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(true);
  const blocks = useBlocks();
  const favorites = useFavorites();
  const [mode, setMode] = useState<'feed' | 'favorites'>('feed');
  const [draft, setDraft] = useState(emptyCandidateFilters);
  const [filters, setFilters] = useState(emptyCandidateFilters);
  const filterError = candidateFilters(draft).error;
  const hasFilters = Object.values(filters).some((value) => value.trim());
  const [sort, setSort] = useState<'recent' | 'recommended'>('recent');
  const request = useRef<AbortController>(null);
  const visible = items.filter((card) => !blocks.ids?.has(card.user_id));
  const photos = useProfilePhotos(
    api.profile,
    blocks.ids && mode === 'feed' ? visible.map((card) => card.user_id) : [],
  );

  const load = useCallback(
    async (cursor: string | null) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setProblem(null);
      if (!cursor) {
        setItems([]);
        setNext(null);
      }
      try {
        const { data, error } = await api.matching.GET('/v1/candidates', {
          params: {
            query: {
              sort,
              cursor: cursor ?? undefined,
              ...candidateFilters(filters).query,
            },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!data) {
          setProblem(error ?? networkProblem);
          return;
        }
        setItems((prev) => (cursor ? [...prev, ...data.items] : data.items));
        setNext(data.next_cursor);
      } catch {
        if (!controller.signal.aborted) setProblem(networkProblem);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [api, filters, sort],
  );

  useEffect(() => {
    // Первая страница при смене фильтра или сортировки.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(null);
    return () => request.current?.abort();
  }, [load]);

  useEffect(() => {
    api.profile.GET('/v1/me/profile').then(({ data }) => setProfile(data ?? null));
  }, [api]);

  if (problem?.code === 'profile_not_ready') {
    return (
      <EmptyState title="Сначала заполните анкету">
        <p className="muted">
          Выдача строится по вашим условиям: городу, бюджету и срокам. Если анкета только что сохранена,
          подождите несколько секунд.
        </p>
        <div className="row row-center">
          <Link href="/profile" className="btn btn-primary">
            Заполнить анкету
          </Link>
          <button type="button" className="btn" onClick={() => void load(null)}>
            Обновить
          </button>
        </div>
      </EmptyState>
    );
  }
  const city = profile ? cityName(cities.data, profile.city_id) : undefined;

  return (
    <div className="layout-sidebar">
      <MyConditions profile={profile} cities={cities.data} />
      <section>
        <div className="page-head">
          <h1>Соседи{city ? ` в городе ${city}` : ''}</h1>
        </div>
        <div className="tabs mb-16" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'feed'} onClick={() => setMode('feed')}>
            Подходящие
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'favorites'}
            onClick={() => {
              setMode('favorites');
              void favorites.reload();
            }}
          >
            Избранное{' '}
            {favorites.ids && favorites.ids.size > 0 && <span className="counter">{favorites.ids.size}</span>}
          </button>
        </div>
        {mode === 'favorites' ? (
          <FavoritesList ids={[...(favorites.ids ?? [])]} cities={cities.data} blockedIds={blocks.ids} />
        ) : (
          <>
            <label className="row mb-12">
              <span className="small muted">Сортировка</span>
              <select
                className="input"
                value={sort}
                onChange={(e) => setSort(e.target.value === 'recommended' ? 'recommended' : 'recent')}
              >
                <option value="recent">Сначала новые</option>
                <option value="recommended">Рекомендации</option>
              </select>
            </label>
            {sort === 'recommended' && (
              <p className="small muted mb-16">
                Выше анкеты с большим числом бытовых совпадений и меньшим числом различий.
              </p>
            )}
            <form
              className="panel stack mb-16"
              onSubmit={(e) => {
                e.preventDefault();
                if (!filterError) setFilters(draft);
              }}
            >
              <div className="candidate-filter-grid">
                <label className="stack stack-tight">
                  <span className="small muted">Район</span>
                  <input
                    className="input"
                    type="search"
                    maxLength={50}
                    placeholder="Например: центр"
                    value={draft.district}
                    onChange={(e) => setDraft({ ...draft, district: e.target.value })}
                  />
                </label>
                <label className="stack stack-tight">
                  <span className="small muted">Бюджет от, ₽</span>
                  <input
                    className="input"
                    inputMode="numeric"
                    maxLength={7}
                    value={draft.budget_min}
                    onChange={(e) => setDraft({ ...draft, budget_min: e.target.value })}
                  />
                </label>
                <label className="stack stack-tight">
                  <span className="small muted">Бюджет до, ₽</span>
                  <input
                    className="input"
                    inputMode="numeric"
                    maxLength={7}
                    value={draft.budget_max}
                    onChange={(e) => setDraft({ ...draft, budget_max: e.target.value })}
                  />
                </label>
                <label className="stack stack-tight">
                  <span className="small muted">Дата заселения</span>
                  <input
                    className="input"
                    type="date"
                    value={draft.move_in}
                    onChange={(e) => setDraft({ ...draft, move_in: e.target.value })}
                  />
                </label>
                <label className="stack stack-tight">
                  <span className="small muted">Тип предложения</span>
                  <select
                    className="input"
                    value={draft.scenario}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraft({
                        ...draft,
                        scenario: value === 'pair' || value === 'room_offer' ? value : '',
                      });
                    }}
                  >
                    <option value="">Все варианты</option>
                    <option value="pair">Ищет соседа</option>
                    <option value="room_offer">Есть свободное место</option>
                  </select>
                </label>
              </div>
              {filterError && (
                <p className="small alert" role="alert">
                  {filterError}
                </p>
              )}
              <div className="row">
                <button className="btn btn-primary" type="submit" disabled={Boolean(filterError)}>
                  Показать анкеты
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => {
                    setDraft(emptyCandidateFilters);
                    setFilters(emptyCandidateFilters);
                  }}
                >
                  Сбросить
                </button>
              </div>
            </form>
            {loading && items.length === 0 ? (
              <TilesSkeleton />
            ) : visible.length > 0 ? (
              <ul className="grid-cards">
                {visible.map((card) => (
                  <li key={card.user_id}>
                    <CandidateTile card={card} cities={cities.data} photo={photos[card.user_id]} />
                  </li>
                ))}
              </ul>
            ) : !problem && !next ? (
              <EmptyState title={hasFilters ? 'По этим условиям никого нет' : 'Пока нет подходящих анкет'}>
                <p className="muted">
                  {hasFilters
                    ? 'Измените фильтры или сбросьте их, чтобы увидеть больше анкет.'
                    : 'Загляните позже или попробуйте расширить бюджет и сроки в своей анкете.'}
                </p>
              </EmptyState>
            ) : null}
            {problem ? (
              <ErrorMessage problem={problem}>
                <button type="button" className="btn" onClick={() => void load(next)}>
                  Повторить
                </button>
              </ErrorMessage>
            ) : next ? (
              <div className="center mt-24">
                <button type="button" className="btn" disabled={loading} onClick={() => void load(next)}>
                  {loading ? 'Загружаем…' : 'Показать ещё'}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

export default function CandidatesPage() {
  return (
    <main className="page">
      <RequireAuth>
        <CandidatesScreen />
      </RequireAuth>
    </main>
  );
}
