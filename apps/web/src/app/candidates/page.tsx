'use client';

import {
  type MatchingSchemas,
  type Problem,
  type ProfileSchemas,
  formatBudget,
  networkProblem,
} from '@sozhiteli/api-client';
import Link from 'next/link';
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
import { useWebAnalytics } from '@/lib/use-web-analytics';
import type { AnalyticsAction } from '@/lib/web-analytics';

type Card = MatchingSchemas['CandidateCard'];
type Profile = ProfileSchemas['Profile'];
type Scenario = Card['scenario'];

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
  const record = useWebAnalytics();
  const cities = useCities();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [items, setItems] = useState<Card[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(true);
  const blocks = useBlocks();
  const favorites = useFavorites();
  const [mode, setMode] = useState<'feed' | 'favorites'>('feed');
  const [scenario, setScenario] = useState<Scenario | ''>('');
  const canChooseScenario = profile?.scenario === 'pair' && profile.accepts_room;
  const scenarioFilter = canChooseScenario && scenario ? scenario : undefined;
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
      const recordResult = (status: Extract<AnalyticsAction, { name: 'search' }>['search_status']) => {
        if (cursor) return;
        record({
          name: 'search',
          page: 'search',
          search_status: status,
          search_filtered: Boolean(scenarioFilter),
        });
      };
      try {
        const { data, error } = await api.matching.GET('/v1/candidates', {
          params: {
            query: {
              sort,
              cursor: cursor ?? undefined,
              scenario: scenarioFilter,
            },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!data) {
          setProblem(error ?? networkProblem);
          recordResult(error?.code === 'profile_not_ready' ? 'profile_required' : 'error');
          return;
        }
        recordResult(data.items.length ? 'results' : 'empty');
        setItems((prev) => (cursor ? [...prev, ...data.items] : data.items));
        setNext(data.next_cursor);
      } catch {
        if (!controller.signal.aborted) {
          setProblem(networkProblem);
          recordResult('error');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [api, record, scenarioFilter, sort],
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
            <div className="candidate-filter-grid mb-16">
              <label className="stack stack-tight">
                <span className="small muted">Сортировка</span>
                <select
                  className="input"
                  value={sort}
                  onChange={(e) => setSort(e.target.value === 'recommended' ? 'recommended' : 'recent')}
                >
                  <option value="recent">Сначала новые</option>
                  <option value="recommended">По совпадениям</option>
                </select>
              </label>
              {canChooseScenario && (
                <label className="stack stack-tight">
                  <span className="small muted">Тип предложения</span>
                  <select
                    className="input"
                    value={scenario}
                    onChange={(e) => {
                      const value = e.target.value;
                      setScenario(value === 'pair' || value === 'room_offer' ? value : '');
                    }}
                  >
                    <option value="">Все варианты</option>
                    <option value="pair">Ищет соседа</option>
                    <option value="room_offer">Есть свободное место</option>
                  </select>
                </label>
              )}
            </div>
            {sort === 'recommended' && (
              <p className="small muted mb-16">
                Выше анкеты с большим числом бытовых совпадений и меньшим числом различий.
              </p>
            )}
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
              <EmptyState title={scenarioFilter ? 'Нет анкет этого типа' : 'Пока нет подходящих анкет'}>
                {scenarioFilter ? (
                  <button className="btn" type="button" onClick={() => setScenario('')}>
                    Показать все варианты
                  </button>
                ) : (
                  <p className="muted">
                    Загляните позже или попробуйте расширить бюджет и сроки в своей анкете.
                  </p>
                )}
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
