import type { InteractionSchemas, MatchingSchemas, Problem } from '@sozhiteli/api-client';
import { contactLabel, contactUrl, formatDate, networkProblem } from '@sozhiteli/api-client';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  Avatar,
  Button,
  Chip,
  type ChipTone,
  ErrorBox,
  Loading,
  MatchChip,
  Note,
  PageTitle,
  Panel,
  Screen,
  T,
  candidateTitle,
  useTheme,
} from '@/components/ui';
import { useApi } from '@/lib/api';
import { AgreementEditor } from '@/components/agreement-editor';
import { useBlocks } from '@/lib/blocks';

type Direction = InteractionSchemas['Direction'];
type ContactRequest = InteractionSchemas['ContactRequest'];
type Card = MatchingSchemas['CandidateCard'];

const statusChips: Record<ContactRequest['status'], [string, ChipTone]> = {
  pending: ['ждёт ответа', 'mid'],
  accepted: ['контакты открыты', 'good'],
  declined: ['отклонён', 'low'],
  cancelled: ['отозван', 'none'],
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
  const blocks = useBlocks();
  const [openAgreement, setOpenAgreement] = useState<string | null>(agreement ?? null);
  const t = useTheme();
  const [items, setItems] = useState<ContactRequest[]>([]);
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [actionProblem, setActionProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef<AbortController>(null);
  const focused = useIsFocused();
  const visible = items.filter((r) => !blocks.ids?.has(r.counterpart_id));
  const photos = useProfilePhotos(
    api.profile,
    focused && blocks.ids ? visible.map((r) => r.counterpart_id) : [],
  );

  const load = useCallback(
    async (cursor: string | null) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      try {
        const { data, error } = await api.interaction.GET('/v1/contact-requests', {
          params: { query: { direction, cursor: cursor ?? undefined, counterpart_id: counterpart } },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!data) {
          setProblem(error ?? networkProblem);
          return;
        }
        const ids = [...new Set(data.items.map((r) => r.counterpart_id))];
        if (ids.length > 0) {
          const found = await api.matching
            .POST('/v1/candidates/lookup', {
              body: { user_ids: ids },
              signal: controller.signal,
            })
            .catch(() => undefined);
          if (controller.signal.aborted) return;
          const fetched = found?.data?.items ?? [];
          setCards((prev) => ({ ...prev, ...Object.fromEntries(fetched.map((c) => [c.user_id, c])) }));
        }
        setProblem(null);
        setItems((prev) =>
          cursor
            ? [...prev, ...data.items.filter((item) => !prev.some(({ id }) => id === item.id))]
            : data.items,
        );
        setNext(data.next_cursor);
      } catch {
        if (!controller.signal.aborted) setProblem(networkProblem);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [api, counterpart, direction],
  );

  useFocusEffect(
    useCallback(() => {
      void load(null);
      return () => request.current?.abort();
    }, [load]),
  );

  async function answer(id: string, action: 'accept' | 'decline' | 'cancel') {
    setActionProblem(null);
    setBusy(id);
    const path = `/v1/contact-requests/{request_id}/${action}` as const;
    try {
      const { data, error } = await api.interaction.POST(path, { params: { path: { request_id: id } } });
      if (data) setItems((prev) => prev.map((r) => (r.id === id ? data : r)));
      else setActionProblem(error ?? networkProblem);
    } catch {
      setActionProblem(networkProblem);
    } finally {
      setBusy(null);
    }
  }

  if (problem)
    return (
      <ErrorBox problem={problem}>
        <Button title="Повторить" onPress={() => void load(null)} />
      </ErrorBox>
    );
  if (loading && items.length === 0) return <Loading />;
  if (visible.length === 0 && !next) {
    if (counterpart) return <Note kind="empty">Запрос недоступен</Note>;
    return direction === 'incoming' ? (
      <Note kind="empty" icon="📭">
        <T bold size={18}>
          Входящих запросов пока нет
        </T>
        <T muted>Когда кто-то захочет обменяться с вами контактами, запрос появится здесь.</T>
      </Note>
    ) : (
      <>
        <Note kind="empty" icon="✉️">
          <T bold size={18}>
            Вы ещё никому не писали
          </T>
          <T muted>Найдите подходящего человека и запросите контакт на странице его анкеты.</T>
        </Note>
        <Button primary title="Смотреть кандидатов" onPress={() => router.navigate('/candidates')} />
      </>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      {actionProblem && (
        <ErrorBox problem={actionProblem}>
          {actionProblem.code === 'contact_required' && (
            <Button title="Указать контакт" onPress={() => router.navigate('/contact')} />
          )}
        </ErrorBox>
      )}
      {visible.map((r) => {
        const card = cards[r.counterpart_id];
        const contact = r.status === 'accepted' ? r.counterpart_contact : undefined;
        const [statusText, statusTone] = statusChips[r.status];
        return (
          <Panel key={r.id}>
            <Pressable
              accessibilityRole="link"
              disabled={!card}
              onPress={() =>
                router.push({ pathname: '/candidate/[userId]', params: { userId: r.counterpart_id } })
              }
              style={styles.person}
            >
              <Avatar
                id={r.counterpart_id}
                name={card?.display_name ?? '?'}
                size={52}
                photo={photos[r.counterpart_id]}
              />
              <View style={{ flex: 1, gap: 4 }}>
                {card ? (
                  <T bold size={17}>
                    {candidateTitle(card)}
                  </T>
                ) : (
                  <T muted>Анкета недоступна</T>
                )}
                {card && (
                  <T muted size={13}>
                    {[card.occupation, card.districts].filter(Boolean).join(' · ')}
                  </T>
                )}
                <View style={styles.chips}>
                  <Chip tone={statusTone}>{statusText}</Chip>
                  {card && <MatchChip card={card} />}
                </View>
                <T muted size={13}>
                  {direction === 'incoming' ? 'Получен' : 'Отправлен'} {formatDate(r.created_at)}
                </T>
              </View>
              {card && (
                <T color={t.accent} size={22}>
                  ›
                </T>
              )}
            </Pressable>
            {r.introduction && <Note>{r.introduction}</Note>}
            {r.status === 'pending' && direction === 'outgoing' && (
              <Button
                title="Отозвать запрос"
                disabled={busy !== null}
                onPress={() => void answer(r.id, 'cancel')}
              />
            )}
            {contact && (
              <Button
                primary
                title="Открыть чат"
                onPress={() => router.push({ pathname: '/chat/[requestId]', params: { requestId: r.id } })}
              />
            )}
            {contact && (
              <Note kind="ok">
                <Text
                  style={{ color: t.accent, fontSize: 16, fontWeight: '700' }}
                  onPress={() => void Linking.openURL(contactUrl(contact))}
                >
                  {contactLabel(contact)}
                </Text>
              </Note>
            )}
            {contact && (
              <Button
                title={openAgreement === r.id ? 'Скрыть договорённости' : 'Договорённости'}
                onPress={() => setOpenAgreement(openAgreement === r.id ? null : r.id)}
              />
            )}
            {contact && openAgreement === r.id && <AgreementEditor requestId={r.id} />}
            {r.status === 'pending' && direction === 'incoming' && (
              <View style={styles.actions}>
                <View style={styles.action}>
                  <Button
                    title="Отклонить"
                    disabled={busy !== null || loading}
                    onPress={() => void answer(r.id, 'decline')}
                  />
                </View>
                <View style={styles.action}>
                  <Button
                    success
                    title="Принять"
                    disabled={busy !== null || loading}
                    onPress={() => void answer(r.id, 'accept')}
                  />
                </View>
              </View>
            )}
          </Panel>
        );
      })}
      {next && (
        <Button
          title={loading ? 'Загрузка…' : 'Показать ещё'}
          disabled={loading}
          onPress={() => void load(next)}
        />
      )}
    </View>
  );
}

function Tabs({ value, onChange }: { value: Direction; onChange: (d: Direction) => void }) {
  const t = useTheme();
  const tabs: [Direction, string][] = [
    ['incoming', 'Входящие'],
    ['outgoing', 'Отправленные'],
  ];
  return (
    <View style={[styles.tabs, { backgroundColor: t.soft }]} accessibilityRole="tablist">
      {tabs.map(([d, title]) => {
        const selected = d === value;
        return (
          <Pressable
            key={d}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(d)}
            style={[styles.tab, selected && { backgroundColor: t.surface }]}
          >
            <Text style={{ color: selected ? t.text : t.muted, fontWeight: '700', fontSize: 15 }}>
              {title}
            </Text>
          </Pressable>
        );
      })}
    </View>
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
  const [direction, setDirection] = useState<Direction>(initialDirection);
  return (
    <Screen>
      <PageTitle title="Ваши запросы" description="Здесь решается, с кем продолжить общение." />
      {counterpart && <Button title="Все запросы" onPress={() => router.replace('/requests')} />}
      <Tabs value={direction} onChange={setDirection} />
      <RequestsList key={direction} direction={direction} counterpart={counterpart} agreement={agreement} />
    </Screen>
  );
}

export default function RequestsRoute() {
  const params = useLocalSearchParams<{ direction?: string; counterpart_id?: string; agreement?: string }>();
  const direction = params.direction === 'outgoing' ? 'outgoing' : 'incoming';
  return (
    <RequestsScreen
      key={`${direction}:${params.counterpart_id}:${params.agreement}`}
      initialDirection={direction}
      counterpart={params.counterpart_id}
      agreement={params.agreement}
    />
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: 'row', gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flex: 1, minWidth: 118 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tabs: { flexDirection: 'row', borderRadius: 12, padding: 4, gap: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10 },
});
