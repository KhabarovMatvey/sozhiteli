import {
  formatBudget,
  networkProblem,
  shortDay,
  type MatchingSchemas,
  type Problem,
  type ProfileSchemas,
} from '@sozhiteli/api-client';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  Button,
  CandidateTile,
  Choice,
  ErrorBox,
  Loading,
  Note,
  PageTitle,
  Panel,
  Screen,
  T,
} from '@/components/ui';
import { useApi } from '@/lib/api';
import { useBlocks } from '@/lib/blocks';
import { useFavorites } from '@/lib/favorites';
import { useCities } from '@/lib/reference';

type Card = MatchingSchemas['CandidateCard'];
type Sort = 'recent' | 'recommended';
type Scenario = Card['scenario'];
type Profile = ProfileSchemas['Profile'];

export default function CandidatesScreen() {
  const api = useApi();
  const blocks = useBlocks();
  const favorites = useFavorites();
  const [mode, setMode] = useState<'feed' | 'favorites'>('feed');
  const [saved, setSaved] = useState<Card[]>([]);
  const favoritesKey = [...(favorites.ids ?? [])].join(',');

  useEffect(() => {
    if (mode !== 'favorites' || !favoritesKey) return;
    api.matching
      .POST('/v1/candidates/lookup', { body: { user_ids: favoritesKey.split(',').slice(0, 50) } })
      .then(({ data }) => setSaved(data?.items ?? []));
  }, [api, mode, favoritesKey]);
  const cities = useCities();
  const [items, setItems] = useState<Card[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [scenario, setScenario] = useState<Scenario | ''>('');
  const canChooseScenario = profile?.scenario === 'pair' && profile.accepts_room;
  const scenarioFilter = canChooseScenario && scenario ? scenario : undefined;
  const [sort, setSort] = useState<Sort>('recent');
  const request = useRef<AbortController>(null);
  const focused = useIsFocused();
  const visible = items.filter((card) => !blocks.ids?.has(card.user_id));
  const shown = favoritesKey ? saved.filter((card) => favorites.ids?.has(card.user_id)) : [];
  const shownCards = mode === 'feed' ? visible : shown;
  const photos = useProfilePhotos(
    api.profile,
    focused && blocks.ids
      ? shownCards
          .filter((card) => card.search_status === 'searching' && !blocks.ids?.has(card.user_id))
          .map((card) => card.user_id)
      : [],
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
              scenario: scenarioFilter,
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
    [api, scenarioFilter, sort],
  );

  useFocusEffect(
    useCallback(() => {
      void load(null);
      return () => request.current?.abort();
    }, [load]),
  );

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      void api.profile
        .GET('/v1/me/profile', { signal: controller.signal })
        .then(({ data }) => {
          if (!controller.signal.aborted) setProfile(data ?? null);
        })
        .catch(() => {
          if (!controller.signal.aborted) setProfile(null);
        });
      return () => controller.abort();
    }, [api]),
  );

  if (mode === 'feed' && problem?.code === 'profile_not_ready') {
    return (
      <Screen>
        <Note kind="empty">
          <T bold size={18}>
            Сначала заполните анкету
          </T>
          <T muted>
            Выдача строится по вашим условиям: городу, бюджету и срокам. Если анкета только что сохранена,
            подождите несколько секунд.
          </T>
        </Note>
        <Button primary title="Заполнить анкету" onPress={() => router.navigate('/profile')} />
        <Button title="Обновить" onPress={() => void load(null)} />
      </Screen>
    );
  }

  const modeSwitch = (
    <Choice
      options={[
        ['feed', 'Подходящие'],
        ['favorites', `Избранное${favorites.ids?.size ? ` (${favorites.ids.size})` : ''}`],
      ]}
      value={mode}
      onChange={setMode}
    />
  );

  if (mode === 'favorites') {
    return (
      <Screen>
        <PageTitle title="Избранное" />
        {modeSwitch}
        {shown.length === 0 ? (
          <Note kind="empty">
            <T muted>Сохраняйте интересных людей кнопкой «В избранное» на их карточке.</T>
          </Note>
        ) : (
          shown.map((card) => (
            <CandidateTile
              key={card.user_id}
              card={card}
              cities={cities.data}
              photo={photos[card.user_id]}
              onPress={() =>
                router.push({ pathname: '/candidate/[userId]', params: { userId: card.user_id } })
              }
            />
          ))
        )}
      </Screen>
    );
  }

  return (
    <Screen>
      <PageTitle title="Подходящие соседи" />
      {modeSwitch}
      {profile && (
        <Panel title="Ваши условия">
          <T muted>
            {profile.scenario === 'room_offer' ? 'Аренда за место' : 'Бюджет'}{' '}
            {formatBudget(profile.budget_min_rub, profile.budget_max_rub)} в месяц
          </T>
          <T muted>
            Заселение {shortDay(profile.move_in_from)} — {shortDay(profile.move_in_to)}
          </T>
          <Button title="Изменить условия" onPress={() => router.navigate('/profile')} />
        </Panel>
      )}
      <Choice<Sort>
        label="Сортировка"
        options={[
          ['recent', 'Сначала новые'],
          ['recommended', 'По совпадениям'],
        ]}
        value={sort}
        onChange={setSort}
      />
      {canChooseScenario && (
        <Choice<Scenario | ''>
          label="Тип предложения"
          options={[
            ['', 'Все варианты'],
            ['pair', 'Ищет соседа'],
            ['room_offer', 'Есть свободное место'],
          ]}
          value={scenario}
          onChange={setScenario}
        />
      )}
      {problem ? (
        <ErrorBox problem={problem}>
          <Button title="Повторить" onPress={() => void load(null)} />
        </ErrorBox>
      ) : loading && items.length === 0 ? (
        <Loading />
      ) : visible.length === 0 && !next ? (
        <Note kind="empty">
          <T bold size={18}>
            {scenarioFilter ? 'Нет анкет этого типа' : 'Пока нет подходящих анкет'}
          </T>
          {scenarioFilter ? (
            <Button title="Показать все варианты" onPress={() => setScenario('')} />
          ) : (
            <T muted>Загляните позже или попробуйте расширить бюджет и сроки в своей анкете.</T>
          )}
        </Note>
      ) : null}
      {visible.map((card) => (
        <CandidateTile
          key={card.user_id}
          card={card}
          cities={cities.data}
          photo={photos[card.user_id]}
          onPress={() => router.push({ pathname: '/candidate/[userId]', params: { userId: card.user_id } })}
        />
      ))}
      {next && (
        <Button
          title={loading ? 'Загрузка…' : 'Показать ещё'}
          disabled={loading}
          onPress={() => void load(next)}
        />
      )}
    </Screen>
  );
}
