import type { Problem, ProfileSchemas } from '@sozhiteli/api-client';
import {
  fieldErrors,
  formatBudget,
  networkProblem,
  normalizeForSearch,
  optionLabel,
} from '@sozhiteli/api-client';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  Avatar,
  Button,
  Choice,
  ErrorBox,
  Field,
  Chip,
  Loading,
  Note,
  PageTitle,
  Panel,
  Screen,
  T,
  Toggle,
  useTheme,
} from '@/components/ui';
import { useApi } from '@/lib/api';
import { ProfilePhotoEditor } from '@/components/profile-photo-editor';
import { RoomGallery } from '@/components/room-gallery';
import { useCities, useQuestionnaire, type City, type Questionnaire } from '@/lib/reference';

type Profile = ProfileSchemas['Profile'];
type ProfileInput = ProfileSchemas['ProfileInput'];
type Section = 'person' | 'scenario' | 'conditions' | 'habits' | 'preview' | 'status';
const steps: Section[] = ['person', 'scenario', 'conditions', 'habits', 'preview'];
const statusLabels = { searching: 'Вы в поиске', paused: 'Поиск на паузе', found: 'Сосед найден' };
const sectionFields: Record<Section, string[]> = {
  person: ['display_name', 'birth_year', 'gender', 'occupation'],
  scenario: ['scenario', 'accepts_room'],
  conditions: [
    'city_id',
    'districts',
    'budget_min_rub',
    'budget_max_rub',
    'move_in_from',
    'move_in_to',
    'roommate_gender',
    'utilities_rub',
    'deposit_rub',
    'place_note',
  ],
  habits: ['habits', 'required_habits', 'questionnaire_version'],
  preview: [],
  status: ['search_status'],
};

function sectionWithErrors(errors: Record<string, string>) {
  const fields = Object.keys(errors).map((field) => field.split('.')[0]);
  return [...steps, 'status' as const].find((section) =>
    sectionFields[section].some((field) => fields.includes(field)),
  );
}

/** Даты вводятся как ДД.ММ.ГГГГ: без отдельной библиотеки выбора даты. */
function toIso(ru: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(ru.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

function fromIso(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

interface Draft {
  display_name: string;
  birth_year: string;
  gender: ProfileInput['gender'] | '';
  occupation: string;
  city_id: number | null;
  districts: string;
  budget_min_rub: string;
  budget_max_rub: string;
  move_in_from: string;
  move_in_to: string;
  roommate_gender: ProfileInput['roommate_gender'];
  habits: Record<string, string>;
  search_status: ProfileInput['search_status'];
  scenario: NonNullable<ProfileInput['scenario']>;
  accepts_room: boolean;
  utilities_rub: string;
  deposit_rub: string;
  place_note: string;
  required_habits: string[];
}

function draftFrom(p: Profile | null): Draft {
  if (!p) {
    return {
      display_name: '',
      birth_year: '',
      gender: '',
      occupation: '',
      city_id: null,
      districts: '',
      budget_min_rub: '',
      budget_max_rub: '',
      move_in_from: '',
      move_in_to: '',
      roommate_gender: 'any',
      habits: {},
      search_status: 'searching',
      scenario: 'pair',
      accepts_room: false,
      utilities_rub: '',
      deposit_rub: '',
      place_note: '',
      required_habits: [],
    };
  }
  return {
    display_name: p.display_name,
    birth_year: String(p.birth_year),
    gender: p.gender,
    occupation: p.occupation,
    city_id: p.city_id,
    districts: p.districts,
    budget_min_rub: String(p.budget_min_rub),
    budget_max_rub: String(p.budget_max_rub),
    move_in_from: fromIso(p.move_in_from),
    move_in_to: fromIso(p.move_in_to),
    roommate_gender: p.roommate_gender,
    habits: p.habits,
    search_status: p.search_status,
    scenario: p.scenario,
    accepts_room: p.accepts_room,
    utilities_rub: p.utilities_rub === undefined ? '' : String(p.utilities_rub),
    deposit_rub: p.deposit_rub === undefined ? '' : String(p.deposit_rub),
    place_note: p.place_note,
    required_habits: p.required_habits,
  };
}

function CityPicker({
  cities,
  value,
  onChange,
  error,
}: {
  cities: City[];
  value: number | null;
  onChange: (id: number) => void;
  error?: string;
}) {
  const t = useTheme();
  const selected = cities.find((c) => c.id === value);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(!selected);

  const suggestions = useMemo(() => {
    const q = normalizeForSearch(query);
    if (!q) return [];
    const starts = cities.filter((c) => normalizeForSearch(c.name).startsWith(q));
    const contains = cities.filter(
      (c) => !normalizeForSearch(c.name).startsWith(q) && normalizeForSearch(c.name).includes(q),
    );
    return [...starts, ...contains].slice(0, 8);
  }, [cities, query]);

  const label = (c: City) => (c.region === c.name ? c.name : `${c.name}, ${c.region}`);

  if (selected && !editing) {
    return (
      <View style={{ gap: 8 }}>
        <T bold>Город</T>
        <Chip tone="info">📍 {label(selected)}</Chip>
        <Button title="Изменить город" onPress={() => setEditing(true)} />
      </View>
    );
  }
  return (
    <View style={{ gap: 6 }}>
      <Field
        label="Город"
        placeholder="Начните вводить название"
        value={query}
        onChangeText={setQuery}
        error={error}
      />
      {suggestions.map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="button"
          onPress={() => {
            onChange(c.id);
            setQuery('');
            setEditing(false);
          }}
          style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: t.line }}
        >
          <T>{label(c)}</T>
        </Pressable>
      ))}
      {query.length > 0 && suggestions.length === 0 && <T muted>Такого города нет в списке.</T>}
    </View>
  );
}

function ProfileForm({
  initial,
  questionnaire,
  cities,
  startSection,
  onSave,
  onCancel,
}: {
  initial: Profile | null;
  questionnaire: Questionnaire;
  cities: City[];
  startSection: Section;
  onSave: (profile: Profile) => void;
  onCancel: () => void;
}) {
  const api = useApi();
  const t = useTheme();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(initial));
  const [section, setSection] = useState(startSection);
  const [singleSection, setSingleSection] = useState(Boolean(initial && startSection !== 'person'));
  const [problem, setProblem] = useState<Problem | null>(null);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const errors = { ...fieldErrors(problem), ...localErrors };
  const offer = draft.scenario === 'room_offer';
  const step = steps.indexOf(section);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  function validate() {
    const from = toIso(draft.move_in_from);
    const to = toIso(draft.move_in_to);
    const local: Record<string, string> = {};
    if (draft.display_name.trim().length < 2) local.display_name = 'Введите имя.';
    if (draft.occupation.trim().length < 2) local.occupation = 'Укажите, чем вы занимаетесь.';
    const age = new Date().getFullYear() - Number(draft.birth_year);
    if (draft.birth_year.length !== 4 || age < 18 || age > 100)
      local.birth_year = 'Укажите год рождения для возраста от 18 до 100 лет.';
    if (!from) local.move_in_from = 'Дата в формате ДД.ММ.ГГГГ.';
    if (!to) local.move_in_to = 'Дата в формате ДД.ММ.ГГГГ.';
    else if (from && to < from) local.move_in_to = 'Дата окончания должна быть не раньше начала.';
    if (draft.gender === '') local.gender = 'Выберите пол.';
    if (draft.city_id === null) local.city_id = 'Выберите город из списка.';
    if (offer && draft.budget_min_rub === '') local.budget_min_rub = 'Укажите стоимость аренды.';
    if (!offer && Number(draft.budget_max_rub) < Number(draft.budget_min_rub)) {
      local.budget_max_rub = 'Максимум должен быть не меньше минимума.';
    }
    for (const q of questionnaire.questions) {
      if (!draft.habits[q.code]) local[`habits.${q.code}`] = 'Ответьте на вопрос.';
    }
    return { from, to, local };
  }

  function next() {
    const { local } = validate();
    const current = Object.fromEntries(
      Object.entries(local).filter(([field]) => sectionFields[section].includes(field.split('.')[0]!)),
    );
    setLocalErrors(current);
    if (Object.keys(current).length === 0 && steps[step + 1]) setSection(steps[step + 1]!);
  }

  async function save() {
    const { from, to, local } = validate();
    setLocalErrors(local);
    setProblem(null);
    const invalidSection = sectionWithErrors(local);
    if (invalidSection || !from || !to || draft.gender === '' || draft.city_id === null) {
      if (invalidSection) {
        setSingleSection(singleSection && invalidSection === section);
        setSection(invalidSection);
      }
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await api.profile.PUT('/v1/me/profile', {
        body: {
          display_name: draft.display_name.trim(),
          birth_year: Number(draft.birth_year),
          gender: draft.gender,
          occupation: draft.occupation.trim(),
          city_id: draft.city_id,
          districts: draft.districts.trim(),
          budget_min_rub: Number(draft.budget_min_rub),
          budget_max_rub: Number(offer ? draft.budget_min_rub : draft.budget_max_rub),
          move_in_from: from,
          move_in_to: to,
          roommate_gender: draft.roommate_gender,
          questionnaire_version: questionnaire.version,
          habits: Object.fromEntries(questionnaire.questions.map(({ code }) => [code, draft.habits[code]!])),
          search_status: draft.search_status,
          scenario: draft.scenario,
          accepts_room: !offer && draft.accepts_room,
          required_habits: draft.required_habits.filter((code) =>
            questionnaire.questions.some((q) => q.code === code),
          ),
          ...(offer
            ? {
                utilities_rub: Number(draft.utilities_rub),
                deposit_rub: Number(draft.deposit_rub),
                place_note: draft.place_note.trim(),
              }
            : {}),
        },
      });
      if (data) onSave(data);
      else {
        setProblem(error ?? networkProblem);
        const target = sectionWithErrors(fieldErrors(error));
        if (target) {
          setSingleSection(singleSection && target === section);
          setSection(target);
        }
      }
    } catch {
      setProblem(networkProblem);
    } finally {
      setSaving(false);
    }
  }

  const answered = questionnaire.questions.filter((q) => draft.habits[q.code]).length;
  const toggleRequired = (code: string) =>
    set(
      'required_habits',
      draft.required_habits.includes(code)
        ? draft.required_habits.filter((c) => c !== code)
        : [...draft.required_habits, code],
    );

  const title = {
    person: 'Ваша анкета — первый шаг.',
    scenario: 'Кого вы ищете?',
    conditions: offer ? 'Расскажите о квартире' : 'Определим общие условия',
    habits: 'Как вам комфортно дома?',
    preview: 'Всё верно?',
    status: 'Как идёт поиск?',
  }[section];

  return (
    <Screen key={section}>
      {!singleSection && step >= 0 && (
        <View style={styles.progress}>
          <T muted size={13}>
            Шаг {step + 1} из {steps.length}
          </T>
          <View style={styles.progressTrack} accessible={false}>
            {steps.map((key, index) => (
              <View
                key={key}
                style={[styles.progressBar, { backgroundColor: index <= step ? t.accent : t.line }]}
              />
            ))}
          </View>
        </View>
      )}
      <PageTitle title={title} />
      {section === 'scenario' && (
        <>
          {(
            [
              ['pair', 'Соседа для совместного поиска', 'Хотим найти и снять квартиру вместе.'],
              ['room_offer', 'Соседа в свою квартиру', 'Уже снимаю жильё, есть свободное место.'],
            ] as const
          ).map(([value, label, description]) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: draft.scenario === value }}
              onPress={() => set('scenario', value)}
              style={[
                styles.option,
                {
                  backgroundColor: draft.scenario === value ? t.greenSoft : t.surface,
                  borderColor: draft.scenario === value ? t.accent : t.line,
                },
              ]}
            >
              <T bold size={17}>
                {label}
              </T>
              <T muted size={14}>
                {description}
              </T>
            </Pressable>
          ))}
        </>
      )}

      {section === 'person' && (
        <Panel>
          <Field
            label="Имя"
            value={draft.display_name}
            onChangeText={(v) => set('display_name', v)}
            maxLength={40}
            error={errors.display_name}
          />
          <Field
            label="Год рождения"
            value={draft.birth_year}
            onChangeText={(v) => set('birth_year', v.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={4}
            error={errors.birth_year}
          />
          <Choice
            label="Пол"
            options={[
              ['female', 'Женский'],
              ['male', 'Мужской'],
            ]}
            value={draft.gender}
            onChange={(v) => set('gender', v)}
            error={errors.gender}
          />
          <Field
            label="Учёба или работа"
            placeholder="Например: ЮУрГУ, 2 курс"
            value={draft.occupation}
            onChangeText={(v) => set('occupation', v)}
            maxLength={80}
            error={errors.occupation}
          />
        </Panel>
      )}

      {section === 'conditions' && (
        <Panel>
          <CityPicker
            cities={cities}
            value={draft.city_id}
            onChange={(id) => set('city_id', id)}
            error={errors.city_id}
          />
          <Field
            label={offer ? 'Район (необязательно)' : 'Подходящие районы (необязательно)'}
            value={draft.districts}
            onChangeText={(v) => set('districts', v)}
            maxLength={200}
            error={errors.districts}
          />
          {offer ? (
            <>
              <Field
                label="Аренда за место, ₽ в месяц"
                value={draft.budget_min_rub}
                onChangeText={(v) => set('budget_min_rub', v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                error={errors.budget_max_rub ?? errors.budget_min_rub}
              />
              <Field
                label="Коммунальные на человека, ₽ в месяц (примерно)"
                value={draft.utilities_rub}
                onChangeText={(v) => set('utilities_rub', v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                error={errors.utilities_rub}
              />
              <Field
                label="Залог при заселении, ₽"
                value={draft.deposit_rub}
                onChangeText={(v) => set('deposit_rub', v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                error={errors.deposit_rub}
              />
              <Field
                label="О квартире и месте (необязательно)"
                placeholder="Например: комната 12 м², две соседки, 7 минут до метро"
                value={draft.place_note}
                onChangeText={(v) => set('place_note', v)}
                maxLength={500}
                multiline
                error={errors.place_note}
              />
            </>
          ) : (
            <>
              <T muted size={13}>
                Бюджет — ваша доля аренды в месяц, без коммунальных платежей, ₽
              </T>
              <Field
                label="Бюджет от"
                value={draft.budget_min_rub}
                onChangeText={(v) => set('budget_min_rub', v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                error={errors.budget_min_rub}
              />
              <Field
                label="Бюджет до"
                value={draft.budget_max_rub}
                onChangeText={(v) => set('budget_max_rub', v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                error={errors.budget_max_rub ?? errors.budget_min_rub}
              />
            </>
          )}
          <Field
            label={offer ? 'Место свободно с' : 'Готов(а) заселиться с'}
            placeholder="ДД.ММ.ГГГГ"
            value={draft.move_in_from}
            onChangeText={(v) => set('move_in_from', v)}
            keyboardType="numbers-and-punctuation"
            error={errors.move_in_from}
          />
          <Field
            label="по"
            placeholder="ДД.ММ.ГГГГ"
            value={draft.move_in_to}
            onChangeText={(v) => set('move_in_to', v)}
            keyboardType="numbers-and-punctuation"
            error={errors.move_in_to}
          />
          <Choice
            label="Сосед"
            options={[
              ['any', 'Пол не важен'],
              ['same', 'Только того же пола'],
            ]}
            value={draft.roommate_gender}
            onChange={(v) => set('roommate_gender', v)}
          />
          {!offer && (
            <Toggle
              label="Готов(а) заехать на свободное место в уже снятой квартире"
              value={draft.accepts_room}
              onChange={(v) => set('accepts_room', v)}
            />
          )}
        </Panel>
      )}

      {section === 'habits' && (
        <Panel
          title="Бытовые привычки"
          right={
            <Chip tone={answered === questionnaire.questions.length ? 'good' : 'info'}>
              {answered} из {questionnaire.questions.length}
            </Chip>
          }
        >
          <T muted size={13}>
            Ответы увидят другие участники рядом со своими: так проще заранее понять, где вы совпадаете.
            «Обязательно» — не готовы жить с тем, кто ответил иначе: такие люди не попадут в выдачу.
          </T>
          {questionnaire.questions.map((q) => (
            <Choice
              key={q.code}
              label={q.title}
              options={q.options.map((o) => [o.code, o.label] as const)}
              value={draft.habits[q.code]}
              onChange={(v) => set('habits', { ...draft.habits, [q.code]: v })}
              error={errors[`habits.${q.code}`]}
            />
          ))}
          <T bold>Обязательно для меня</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {questionnaire.questions.map((q) => (
              <Toggle
                key={q.code}
                label={q.title}
                value={draft.required_habits.includes(q.code)}
                onChange={() => toggleRequired(q.code)}
              />
            ))}
          </View>
          {errors.required_habits && <T size={13}>{errors.required_habits}</T>}
        </Panel>
      )}

      {section === 'status' && (
        <Panel>
          <Choice
            options={[
              ['searching', offer ? 'Да, ищу жильца' : 'Да, ищу соседа'],
              ['paused', 'Нет, поиск на паузе'],
              ['found', 'Сосед найден'],
            ]}
            value={draft.search_status}
            onChange={(v) => set('search_status', v)}
          />
          <T muted size={13}>
            На паузе вашу анкету никто не видит, но вы по-прежнему можете смотреть кандидатов. Когда
            договоритесь о заселении, отметьте «Сосед найден»: анкета скроется, а поиск можно будет
            возобновить.
          </T>
        </Panel>
      )}

      {section === 'preview' && (
        <>
          <T muted>Так вас увидят другие участники.</T>
          <ProfileSummary draft={draft} cities={cities} questionnaire={questionnaire} preview />
          <Note>Контакты и чат открываются после взаимного согласия.</Note>
        </>
      )}

      {problem && <ErrorBox problem={problem} />}
      {Object.keys(localErrors).length > 0 && <Note>Проверьте отмеченные поля.</Note>}
      {singleSection || section === 'preview' || section === 'status' ? (
        <Button
          primary
          title={saving ? 'Сохраняем…' : initial ? 'Сохранить изменения' : 'Опубликовать анкету'}
          disabled={saving}
          onPress={() => void save()}
        />
      ) : (
        <Button primary title={section === 'habits' ? 'Предпросмотр →' : 'Продолжить →'} onPress={next} />
      )}
      {step > 0 && !singleSection && (
        <Button
          title="Назад"
          disabled={saving}
          onPress={() => {
            setLocalErrors({});
            setSection(steps[step - 1]!);
          }}
        />
      )}
      {initial && <Button title="К моей анкете" disabled={saving} onPress={onCancel} />}
    </Screen>
  );
}

function ProfileSummary({
  draft,
  cities,
  questionnaire,
  preview,
}: {
  draft: Draft;
  cities: City[];
  questionnaire: Questionnaire;
  preview?: boolean;
}) {
  const age = new Date().getFullYear() - Number(draft.birth_year);
  const city = cities.find(({ id }) => id === draft.city_id)?.name;
  const offer = draft.scenario === 'room_offer';
  return (
    <Panel>
      <View style={styles.person}>
        {preview && <Avatar id={draft.display_name} name={draft.display_name} size={54} />}
        <View style={styles.personDetails}>
          <T bold size={19}>
            {draft.display_name}, {age}
          </T>
          <T muted size={13}>
            {[draft.occupation, city, draft.districts].filter(Boolean).join(' · ')}
          </T>
        </View>
      </View>
      <Chip tone={offer ? 'mid' : 'good'}>{offer ? 'Есть свободное место' : 'Ищу соседа'}</Chip>
      <View>
        <T bold size={22}>
          {formatBudget(
            Number(draft.budget_min_rub),
            Number(offer ? draft.budget_min_rub : draft.budget_max_rub),
          )}
        </T>
        <T muted size={13}>
          в месяц на человека · с {draft.move_in_from}
        </T>
      </View>
      <View style={styles.profileChips}>
        {questionnaire.questions
          .filter(({ code }) => draft.habits[code])
          .slice(0, 3)
          .map(({ code }) => (
            <Chip key={code} tone="good">
              {optionLabel(questionnaire, code, draft.habits[code])}
            </Chip>
          ))}
      </View>
    </Panel>
  );
}

export default function ProfileScreen() {
  const api = useApi();
  const t = useTheme();
  const questionnaire = useQuestionnaire();
  const cities = useCities();
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [editing, setEditing] = useState<Section | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.profile
      .GET('/v1/me/profile')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (data) setProfile(data);
        else if (error?.code === 'profile_not_found') setProfile(null);
        else setProblem(error ?? networkProblem);
      })
      .catch(() => {
        if (!cancelled) setProblem(networkProblem);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const loadError = problem ?? questionnaire.error ?? cities.error;
  if (loadError !== undefined && loadError !== null) {
    return (
      <Screen>
        <ErrorBox problem={loadError} />
      </Screen>
    );
  }
  if (profile === undefined || !questionnaire.data || !cities.data) return <Loading />;

  if (!profile || editing) {
    return (
      <ProfileForm
        initial={profile}
        questionnaire={questionnaire.data}
        cities={cities.data}
        startSection={editing ?? 'person'}
        onSave={(value) => {
          setProfile(value);
          setSaved(true);
          setEditing(null);
        }}
        onCancel={() => setEditing(null)}
      />
    );
  }

  function edit(section: Section) {
    setSaved(false);
    setEditing(section);
  }

  const actions: [string, () => void][] = [
    ['Настройки и уведомления', () => router.push('/settings')],
    ['Изменить анкету', () => edit('person')],
    ['Условия и расходы', () => edit('conditions')],
    ['Привычки и личное пространство', () => edit('habits')],
    ['Контакт для знакомства', () => router.navigate('/contact')],
    ['Управлять поиском', () => edit('status')],
  ];
  return (
    <Screen>
      <PageTitle title="Моя анкета" />
      {saved && <Note kind="ok">Анкета сохранена. Изменения появятся в поиске через несколько секунд.</Note>}
      <Note kind={profile.search_status === 'searching' ? 'ok' : undefined}>
        <T bold>{statusLabels[profile.search_status]}</T>
        <T muted size={13}>
          {profile.search_status === 'searching' ? 'Анкета видна в поиске' : 'Анкета скрыта из поиска'}
        </T>
      </Note>
      <ProfilePhotoEditor key={profile.user_id} id={profile.user_id} name={profile.display_name} />
      {profile.scenario === 'room_offer' && <RoomGallery owner="me" />}
      <ProfileSummary draft={draftFrom(profile)} cities={cities.data} questionnaire={questionnaire.data} />
      <Panel>
        {actions.map(([label, action]) => (
          <Pressable key={label} accessibilityRole="button" onPress={action} style={styles.action}>
            <View style={styles.personDetails}>
              <T bold>{label}</T>
            </View>
            <T color={t.accent} size={21}>
              ›
            </T>
          </Pressable>
        ))}
      </Panel>
    </Screen>
  );
}

const styles = StyleSheet.create({
  progress: { gap: 8 },
  progressTrack: { flexDirection: 'row', gap: 5 },
  progressBar: { flex: 1, height: 4, borderRadius: 2 },
  option: { padding: 16, gap: 4, borderWidth: 1, borderRadius: 16 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  personDetails: { flex: 1, gap: 2 },
  profileChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
