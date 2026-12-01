import {
  candidateFilters,
  emptyCandidateFilters,
  networkProblem,
  type CandidateFilters,
  type MatchingSchemas,
  type Problem,
} from '@sozhiteli/api-client';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Button,
  CandidateTile,
  Choice,
  ErrorBox,
  Field,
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

function Filters({
  filters,
  sort,
  apply,
  close,
}: {
  filters: CandidateFilters;
  sort: Sort;
  apply: (filters: CandidateFilters, sort: Sort) => void;
  close: () => void;
}) {
  const [draft, setDraft] = useState(filters);
  const [sortDraft, setSortDraft] = useState(sort);
  const { error } = candidateFilters(draft);
  return (
    <Screen>
      <PageTitle title="Фильтры" description="Уточните условия поиска и порядок анкет." />
      <Panel>
        <Field
          label="Район"
          placeholder="Любой район"
          value={draft.district}
          maxLength={50}
          onChangeText={(district) => setDraft({ ...draft, district })}
        />
        <Field
          label="Бюджет от, ₽"
          keyboardType="number-pad"
          maxLength={7}
          value={draft.budget_min}
          onChangeText={(budget_min) => setDraft({ ...draft, budget_min })}
        />
        <Field
          label="Бюджет до, ₽"
          keyboardType="number-pad"
          maxLength={7}
          value={draft.budget_max}
          onChangeText={(budget_max) => setDraft({ ...draft, budget_max })}
        />
        <Field
          label="Дата заселения"
          placeholder="ДД.ММ.ГГГГ"
          maxLength={10}
          value={draft.move_in}
          onChangeText={(move_in) => setDraft({ ...draft, move_in })}
        />
        <Choice
          label="Тип предложения"
          options={
            [
              ['', 'Все варианты'],
              ['pair', 'Ищет соседа'],
              ['room_offer', 'Есть свободное место'],
            ] as const
          }
          value={draft.scenario}
          onChange={(scenario) => setDraft({ ...draft, scenario })}
        />
        <Choice<Sort>
          label="Сортировка"
          options={[
            ['recent', 'Сначала новые'],
            ['recommended', 'По совпадениям'],
          ]}
          value={sortDraft}
          onChange={setSortDraft}
        />
      </Panel>
      {error && <Note>{error}</Note>}
      <Button
        primary
        title="Показать анкеты →"
        disabled={Boolean(error)}
        onPress={() => apply(draft, sortDraft)}
      />
      <Button title="Сбросить фильтры" onPress={() => apply(emptyCandidateFilters, 'recent')} />
      <Button title="Назад к анкетам" onPress={close} />
    </Screen>
  );
}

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
  const [filters, setFilters] = useState(emptyCandidateFilters);
  const district = filters.district.trim();
  const filterCount = Object.values(filters).filter((value) => value.trim()).length;
  const [sort, setSort] = useState<Sort>('recent');
  const [filterOpen, setFilterOpen] = useState(false);
  const request = useRef<AbortController>(null);
  const focused = useIsFocused();
  const visible = items.filter((card) => !blocks.ids?.has(card.user_id));
  const shown = favoritesKey ? saved.filter((card) => favorites.ids?.has(card.user_id)) : [];
  const shownCards = mode === 'feed' ? visible : shown;
  const photos = useProfilePhotos(
    api.profile,
    focused && blocks.ids && !filterOpen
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

  useFocusEffect(
    useCallback(() => {
      void load(null);
      return () => request.current?.abort();
    }, [load]),
  );

  if (filterOpen) {
    return (
      <Filters
        filters={filters}
        sort={sort}
        apply={(value, currentSort) => {
          setFilters(value);
          setSort(currentSort);
          setFilterOpen(false);
        }}
        close={() => setFilterOpen(false)}
      />
    );
  }

  if (mode === 'feed' && problem?.code === 'profile_not_ready') {
    return (
      <Screen>
        <Note kind="empty" icon="📝">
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
          <Note kind="empty" icon="☆">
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
      <PageTitle
        title={'Найдите\nсвоего человека.'}
        description="Начните с условий, затем сравните привычки."
      />
      {modeSwitch}
      <View style={styles.filterRow}>
        <Button
          title={filterCount ? `Фильтры · ${filterCount}` : 'Фильтры'}
          onPress={() => setFilterOpen(true)}
        />
        {district && (
          <View style={styles.filterLabel}>
            <T muted size={13}>
              {district}
            </T>
          </View>
        )}
      </View>
      {problem ? (
        <ErrorBox problem={problem}>
          <Button title="Повторить" onPress={() => void load(null)} />
        </ErrorBox>
      ) : loading && items.length === 0 ? (
        <Loading />
      ) : visible.length === 0 && !next ? (
        <Note kind="empty" icon="⌕">
          <T bold size={18}>
            Пока нет совпадений
          </T>
          <T muted>
            {district
              ? 'Попробуйте изменить район.'
              : 'Попробуйте уточнить бюджет и сроки переезда в анкете.'}
          </T>
          <Button
            primary
            title={filterCount ? 'Изменить фильтры' : 'Перейти к анкете'}
            onPress={() => (filterCount ? setFilterOpen(true) : router.navigate('/profile'))}
          />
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

const styles = StyleSheet.create({
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  filterLabel: { flex: 1 },
});
