import type { InteractionSchemas, MatchingSchemas, Problem } from '@sozhiteli/api-client';
import {
  contactLabel,
  contactUrl,
  fieldErrors,
  networkProblem,
  optionLabel,
  questionTitle,
} from '@sozhiteli/api-client';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { Stack, router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SafetyActions } from '@/components/safety-actions';
import { RoomGallery } from '@/components/room-gallery';
import {
  Avatar,
  Button,
  CandidateFacts,
  Chip,
  ErrorBox,
  Field,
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

const resultOrder: Record<Habit['result'], number> = { difference: 0, match: 1, not_comparable: 2 };

function Mark({ result }: { result: Habit['result'] | 'yes' | 'no' }) {
  const t = useTheme();
  const [symbol, backgroundColor, color] = {
    match: ['✓', t.greenSoft, t.ok],
    yes: ['✓', t.greenSoft, t.ok],
    difference: ['≠', t.warnSoft, t.warnText],
    no: ['✗', t.badSoft, t.bad],
    not_comparable: ['–', t.soft, t.muted],
  }[result];
  return (
    <View style={[styles.mark, { backgroundColor }]}>
      <Text style={{ color, fontWeight: '800' }}>{symbol}</Text>
    </View>
  );
}

function ContactExchange({ detail, blocked, photo }: { detail: Detail; blocked: boolean; photo?: string }) {
  const api = useApi();
  const t = useTheme();
  const userId = detail.card.user_id;
  const [request, setRequest] = useState<ContactRequest | null | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sending, setSending] = useState(false);
  const [stage, setStage] = useState<'details' | 'compose' | 'sent'>('details');
  const [introduction, setIntroduction] = useState('');

  useFocusEffect(
    useCallback(() => {
      if (blocked) return;
      const controller = new AbortController();
      Promise.all(
        (['outgoing', 'incoming'] as const).map((direction) =>
          api.interaction.GET('/v1/contact-requests', {
            params: { query: { direction, counterpart_id: userId, limit: 1 } },
            signal: controller.signal,
          }),
        ),
      )
        .then((results) => {
          if (controller.signal.aborted) return;
          const failed = results.find((result) => !result.data);
          if (failed) setProblem(failed.error ?? networkProblem);
          else {
            setProblem(null);
            setRequest(
              results
                .flatMap((result) => result.data?.items ?? [])
                .find((item) => item.status !== 'cancelled') ?? null,
            );
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setProblem(networkProblem);
        });
      return () => controller.abort();
    }, [api, userId, blocked]),
  );

  async function send() {
    setSending(true);
    setProblem(null);
    try {
      const { data, error } = await api.interaction.POST('/v1/contact-requests', {
        body: { recipient_id: userId, introduction: introduction.trim() || undefined },
      });
      if (data) {
        setRequest(data);
        setStage('sent');
      } else {
        setProblem(error ?? networkProblem);
      }
    } catch {
      setProblem(networkProblem);
    } finally {
      setSending(false);
    }
  }

  function viewRequest(direction: ContactRequest['direction']) {
    setStage('details');
    router.navigate({ pathname: '/requests', params: { direction, counterpart_id: userId } });
  }

  if (blocked) return <Note>Вы заблокировали этого человека. Запросы и контакты недоступны.</Note>;

  const contact = request?.status === 'accepted' ? request.counterpart_contact : undefined;
  const requestProblem = problem && (
    <ErrorBox problem={problem}>
      {problem.code === 'contact_required' && (
        <Button
          title="Указать контакт"
          onPress={() => {
            setStage('details');
            router.navigate('/contact');
          }}
        />
      )}
    </ErrorBox>
  );

  return (
    <Panel>
      {request === undefined && !problem && <Loading />}
      {contact && (
        <Note kind="ok">
          <T bold size={17}>
            Можно знакомиться
          </T>
          <Text
            accessibilityRole="link"
            style={{ color: t.accent, fontSize: 16, fontWeight: '700' }}
            onPress={() => void Linking.openURL(contactUrl(contact))}
          >
            {contactLabel(contact)}
          </Text>
        </Note>
      )}
      {contact && request && (
        <Button
          primary
          title="Открыть чат"
          onPress={() => router.push({ pathname: '/chat/[requestId]', params: { requestId: request.id } })}
        />
      )}
      {request?.status === 'pending' && (
        <>
          <Note>
            {request.direction === 'outgoing'
              ? 'Запрос отправлен и ждёт ответа.'
              : 'Этот человек предложил познакомиться.'}
          </Note>
          <Button title="Перейти к запросу" onPress={() => viewRequest(request.direction)} />
        </>
      )}
      {request?.status === 'declined' && <T muted>Запрос отклонён.</T>}
      {request === null && (
        <>
          <Button
            primary
            title="Предложить знакомство →"
            onPress={() => {
              setProblem(null);
              setStage('compose');
            }}
          />
          <T muted size={13}>
            Контакты и чат откроются, когда кандидат примет запрос.
          </T>
        </>
      )}
      {stage === 'details' && requestProblem}
      {stage !== 'details' && (
        <Modal
          visible
          animationType="slide"
          onRequestClose={() => {
            if (!sending) setStage('details');
          }}
        >
          <SafeAreaView style={[styles.modal, { backgroundColor: t.background }]}>
            <Screen>
              {stage === 'compose' ? (
                <>
                  <PageTitle title={'Начните\nс простого «привет»'} />
                  <Panel>
                    <View style={styles.line}>
                      <Avatar id={userId} name={detail.card.display_name} size={44} photo={photo} />
                      <View style={styles.personInfo}>
                        <T bold>{candidateTitle(detail.card)}</T>
                        <T muted size={13}>
                          {detail.card.occupation}
                        </T>
                      </View>
                    </View>
                  </Panel>
                  <Field
                    label="Сообщение к запросу"
                    hint="Необязательно. Контакты откроются после согласия."
                    placeholder="Привет! У нас похожие условия поиска."
                    multiline
                    maxLength={500}
                    editable={!sending}
                    value={introduction}
                    onChangeText={setIntroduction}
                    error={
                      problem?.errors?.some(
                        ({ field, code }) => field === 'introduction' && code === 'contact_not_allowed',
                      )
                        ? 'Уберите ссылки и контактные данные.'
                        : fieldErrors(problem).introduction
                    }
                  />
                  {requestProblem}
                  <Button
                    primary
                    title={sending ? 'Отправляем…' : 'Отправить запрос →'}
                    disabled={sending}
                    onPress={() => void send()}
                  />
                  <Button title="Назад к анкете" disabled={sending} onPress={() => setStage('details')} />
                </>
              ) : (
                <>
                  <View style={[styles.sent, { backgroundColor: t.greenSoft }]}>
                    <T color={t.accent} bold size={28}>
                      ✓
                    </T>
                  </View>
                  <PageTitle
                    title="Запрос отправлен"
                    description="Когда собеседник ответит, статус обновится в разделе «Запросы»."
                  />
                  <Button primary title="Посмотреть запрос" onPress={() => viewRequest('outgoing')} />
                  <Button
                    title="Продолжить поиск"
                    onPress={() => {
                      setStage('details');
                      router.navigate('/candidates');
                    }}
                  />
                </>
              )}
            </Screen>
          </SafeAreaView>
        </Modal>
      )}
    </Panel>
  );
}

function Comparison({ detail, back }: { detail: Detail; back: () => void }) {
  const { data: questionnaire } = useQuestionnaire();
  const t = useTheme();
  const habits = [...detail.habits].sort((a, b) => resultOrder[a.result] - resultOrder[b.result]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => listener.remove();
  }, [back]);

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: 'Сравнение привычек',
          headerBackVisible: false,
          gestureEnabled: false,
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Назад к анкете"
              onPress={back}
              style={styles.back}
            >
              <T bold size={23} color={t.accent}>
                ‹
              </T>
            </Pressable>
          ),
        }}
      />
      <PageTitle
        title="Как мы живём"
        description="Посмотрите, где ваши привычки совпадают и что стоит обсудить."
      />
      <Panel>
        {habits.map((habit) => (
          <View key={habit.question_code} style={[styles.habit, { borderBottomColor: t.line }]}>
            <View style={styles.line}>
              <Mark result={habit.result} />
              <View style={styles.personInfo}>
                <T bold>{questionTitle(questionnaire, habit.question_code)}</T>
                {(habit.required_by_me || habit.required_by_them) && (
                  <T muted size={12}>
                    {habit.required_by_me && habit.required_by_them
                      ? 'Обязательно для обоих'
                      : habit.required_by_me
                        ? 'Обязательно для вас'
                        : 'Обязательно для кандидата'}
                  </T>
                )}
              </View>
            </View>
            <View style={styles.answers}>
              <View style={styles.personInfo}>
                <T muted size={12}>
                  Вы
                </T>
                <T size={14}>{optionLabel(questionnaire, habit.question_code, habit.my_option)}</T>
              </View>
              <View style={styles.personInfo}>
                <T muted size={12}>
                  {detail.card.display_name}
                </T>
                <T size={14}>{optionLabel(questionnaire, habit.question_code, habit.their_option)}</T>
              </View>
            </View>
          </View>
        ))}
      </Panel>
      <Panel title="Обязательные условия">
        {conditionLabels.map(([key, label]) => (
          <View key={key} style={styles.line}>
            <Mark result={detail.conditions[key] ? 'yes' : 'no'} />
            <View style={styles.personInfo}>
              <T>{label}</T>
            </View>
          </View>
        ))}
      </Panel>
      <Button title="Назад к анкете" onPress={back} />
    </Screen>
  );
}

function CandidateScreen({ userId }: { userId: string }) {
  const api = useApi();
  const cities = useCities();
  const t = useTheme();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const blocks = useBlocks();
  const favorites = useFavorites();
  const [blockedOverride, setBlockedOverride] = useState<boolean | null>(null);
  const [comparing, setComparing] = useState(false);
  const saved = favorites.ids?.has(userId) ?? false;
  const blocked = blockedOverride ?? blocks.ids?.has(userId) ?? false;
  const focused = useIsFocused();
  const photos = useProfilePhotos(
    api.profile,
    focused && blocks.ids && !blocked && detail?.card.search_status === 'searching' ? [userId] : [],
  );

  async function toggleFavorite() {
    setProblem(null);
    try {
      const params = { params: { path: { user_id: userId } } };
      const { error } = saved
        ? await api.interaction.DELETE('/v1/favorites/{user_id}', params)
        : await api.interaction.PUT('/v1/favorites/{user_id}', params);
      if (error) setProblem(error);
      else await favorites.reload();
    } catch {
      setProblem(networkProblem);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    api.matching
      .GET('/v1/candidates/{user_id}', {
        params: { path: { user_id: userId } },
        signal: controller.signal,
      })
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (data) setDetail(data);
        else setProblem(error ?? networkProblem);
      })
      .catch(() => {
        if (!controller.signal.aborted) setProblem(networkProblem);
      });
    return () => controller.abort();
  }, [api, userId]);

  if (!detail)
    return problem ? (
      <Screen>
        <ErrorBox problem={problem} />
      </Screen>
    ) : (
      <Loading />
    );
  if (comparing) return <Comparison detail={detail} back={() => setComparing(false)} />;

  const city = cities.data?.find(({ id }) => id === detail.card.city_id)?.name;
  const offer = detail.card.scenario === 'room_offer';
  return (
    <Screen>
      <Stack.Screen
        options={{ title: 'Анкета', headerBackVisible: true, gestureEnabled: true, headerLeft: undefined }}
      />
      <View style={[styles.person, { backgroundColor: t.greenSoft }]}>
        <Avatar id={userId} name={detail.card.display_name} size={70} photo={photos[userId]} />
        <T bold size={26}>
          {candidateTitle(detail.card)}
        </T>
        <T muted size={14}>
          {[detail.card.occupation, city].filter(Boolean).join(' · ')}
        </T>
        <View style={styles.chips}>
          <Chip tone={offer ? 'mid' : 'good'}>{offer ? 'Есть свободное место' : 'Ищет соседа'}</Chip>
          <MatchChip card={detail.card} />
        </View>
      </View>
      {problem && <ErrorBox problem={problem} />}
      {favorites.ids && !blocked && (
        <Button
          title={saved ? '★ В избранном — убрать' : '☆ В избранное'}
          onPress={() => void toggleFavorite()}
        />
      )}
      {offer && blocks.ids && !blocked && <RoomGallery owner={userId} />}
      <Panel title={offer ? 'Условия квартиры' : 'Условия поиска'}>
        <CandidateFacts card={detail.card} cities={cities.data} />
      </Panel>
      <Panel title="Быт и привычки">
        <MatchChip card={detail.card} />
        <Button title="Сравнить с моими привычками →" onPress={() => setComparing(true)} />
      </Panel>
      <ContactExchange detail={detail} blocked={blocked} photo={photos[userId]} />
      {blocks.ids && <SafetyActions userId={userId} blocked={blocked} onBlockedChange={setBlockedOverride} />}
    </Screen>
  );
}

export default function CandidateRoute() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  return <CandidateScreen key={userId} userId={userId} />;
}

const styles = StyleSheet.create({
  back: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  modal: { flex: 1 },
  person: { alignItems: 'center', padding: 22, gap: 8, borderRadius: 20 },
  personInfo: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  mark: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  habit: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 12, gap: 8 },
  answers: { flexDirection: 'row', gap: 12, paddingLeft: 36 },
  sent: { width: 62, height: 62, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
