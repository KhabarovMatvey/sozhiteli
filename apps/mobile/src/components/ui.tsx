import type { MatchingSchemas, Problem } from '@sozhiteli/api-client';
import {
  avatarTone,
  formatAge,
  formatBudget,
  formatDate,
  formatRublesInput,
  initials,
  matchLabel,
  matchTone,
  problemMessage,
  profilePhotoUri,
  readRublesInput,
  rublesCaret,
  shortDay,
  formatRub,
  placeCosts,
} from '@sozhiteli/api-client';
import { useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
  type TextInputProps,
} from 'react-native';

import type { City } from '@/lib/reference';

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return dark
    ? {
        background: '#141c17',
        surface: '#202c24',
        text: '#edf3e9',
        muted: '#aab9ac',
        line: '#36473b',
        soft: '#29372d',
        accent: '#a3ddb7',
        accentSoft: '#284532',
        accentText: '#142b1c',
        green: '#a3ddb7',
        greenSoft: '#284532',
        chatBackground: '#18251c',
        warnSoft: '#3a2c10',
        warnText: '#f2c46d',
        ok: '#6fd391',
        bad: '#ff8a80',
        badSoft: '#3b1a18',
      }
    : {
        background: '#f5f6ef',
        surface: '#ffffff',
        text: '#1c3026',
        muted: '#526458',
        line: '#dce5d8',
        soft: '#edf1e8',
        accent: '#24664e',
        accentSoft: '#dfeeda',
        accentText: '#ffffff',
        green: '#24664e',
        greenSoft: '#e8f1e1',
        chatBackground: '#e6ede1',
        warnSoft: '#fff5e0',
        warnText: '#8a5a00',
        ok: '#00873f',
        bad: '#b5271c',
        badSoft: '#fdecea',
      };
}

/** Цвета фона аватаров; номер цвета - avatarTone() из общего пакета. */
const toneColors = ['#345bb0', '#157762', '#9e4b22', '#7047a8', '#a23c56', '#23698f', '#527529', '#805c1a'];

export function Screen({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: t.background }}
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function Brand() {
  const t = useTheme();
  return (
    <View style={styles.brand}>
      <Image source={require('../../assets/brand-mark.png')} style={styles.brandMark} accessible={false} />
      <Text style={{ color: t.text, fontSize: 20, fontWeight: '900', letterSpacing: -0.5 }}>Уживемся</Text>
    </View>
  );
}

export function PageTitle({ title, description }: { title: string; description?: string }) {
  const t = useTheme();
  return (
    <View style={styles.pageTitle}>
      <Text accessibilityRole="header" style={[styles.titleText, { color: t.text }]}>
        {title}
      </Text>
      {description && <T muted>{description}</T>}
    </View>
  );
}

export function T({
  children,
  muted,
  bold,
  size,
  color,
}: {
  children: ReactNode;
  muted?: boolean;
  bold?: boolean;
  size?: number;
  color?: string;
}) {
  const t = useTheme();
  return (
    <Text
      style={{
        color: color ?? (muted ? t.muted : t.text),
        fontWeight: bold ? '700' : '400',
        fontSize: size ?? 15,
        lineHeight: (size ?? 15) * 1.4,
      }}
    >
      {children}
    </Text>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <View style={styles.heading}>
      <T bold size={20}>
        {children}
      </T>
    </View>
  );
}

/** Белая карточка-раздел с заголовком. */
export function Panel({
  title,
  right,
  children,
}: {
  title?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={[styles.panel, { backgroundColor: t.surface, borderColor: t.line }]}>
      {(title || right) && (
        <View style={styles.panelHead}>
          {title && (
            <T bold size={18}>
              {title}
            </T>
          )}
          {right}
        </View>
      )}
      {children}
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator />
    </View>
  );
}

export function ErrorBox({
  problem,
  children,
}: {
  problem: Problem | null | undefined;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: t.badSoft }]} accessibilityRole="alert">
      <T>{problemMessage(problem)}</T>
      {children}
    </View>
  );
}

/** Пояснение (info), подтверждение (ok) или пустое состояние (empty). */
export function Note({
  children,
  kind,
  icon,
}: {
  children: ReactNode;
  kind?: 'ok' | 'empty';
  icon?: string;
}) {
  const t = useTheme();
  const content = typeof children === 'string' ? <T>{children}</T> : children;
  if (kind === 'empty') {
    return (
      <View style={[styles.panel, styles.empty, { backgroundColor: t.surface, borderColor: t.line }]}>
        {icon && <Text style={styles.emptyIcon}>{icon}</Text>}
        {content}
      </View>
    );
  }
  return (
    <View style={[styles.box, { backgroundColor: kind === 'ok' ? t.greenSoft : t.accentSoft }]}>
      {content}
    </View>
  );
}

export function Button({
  title,
  onPress,
  primary,
  success,
  disabled,
}: {
  title: string;
  onPress: () => void;
  primary?: boolean;
  success?: boolean;
  disabled?: boolean;
}) {
  const t = useTheme();
  const filled = primary || success;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: success ? t.green : primary ? t.accent : t.soft,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <Text
        style={{
          color: filled ? t.accentText : t.text,
          fontSize: 16,
          fontWeight: '700',
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function Field({
  label,
  error,
  hint,
  inputRef,
  ...input
}: TextInputProps & { label: string; error?: string; hint?: string; inputRef?: Ref<TextInput> }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <T bold>{label}</T>
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        placeholderTextColor={t.muted}
        {...input}
        style={[
          styles.input,
          { color: t.text, backgroundColor: t.surface, borderColor: error ? t.bad : t.line },
          input.multiline && styles.multiline,
          input.style,
        ]}
      />
      {hint && (
        <T muted size={13}>
          {hint}
        </T>
      )}
      {error && <Text style={{ color: t.bad }}>{error}</Text>}
    </View>
  );
}

export function RublesField({
  value,
  onChangeText,
  ...props
}: Pick<Parameters<typeof Field>[0], 'label' | 'error'> & {
  value: string;
  onChangeText: (digits: string) => void;
}) {
  const inputRef = useRef<TextInput>(null);
  const selection = useRef({ start: 0, end: 0 });
  const nextCaret = useRef<number | null>(null);
  const formatted = formatRublesInput(value);

  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    inputRef.current?.setSelection(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [value]);

  return (
    <Field
      {...props}
      inputRef={inputRef}
      value={formatted}
      keyboardType="number-pad"
      onSelectionChange={(event) => {
        selection.current = event.nativeEvent.selection;
      }}
      onChangeText={(text) => {
        let digits = readRublesInput(text);
        if (digits === undefined) return;
        const { start, end } = selection.current;
        const suffix = formatted.slice(end);
        let position = text.endsWith(suffix) ? text.length - suffix.length : text.length;
        if (digits === value && text.length === formatted.length - 1 && start === end) {
          // Backspace can land on a separator inserted by formatting.
          const digit = text.slice(0, position).replace(/\D/g, '').length - 1;
          if (digit >= 0) {
            digits = value.slice(0, digit) + value.slice(digit + 1);
            position = Math.max(0, position - 1);
          }
        }
        if (digits === value) return;
        nextCaret.current = rublesCaret(
          formatRublesInput(digits),
          text.slice(0, position).replace(/\D/g, '').length,
        );
        onChangeText(digits);
      }}
    />
  );
}

/** Выбор одного варианта плашками, как на web. */
export function Choice<V extends string>({
  label,
  options,
  value,
  onChange,
  error,
}: {
  label?: string;
  options: readonly (readonly [V, string])[];
  value: V | '' | undefined;
  onChange: (v: V) => void;
  error?: string;
}) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      {label && <T bold>{label}</T>}
      <View style={styles.chips} accessibilityRole="radiogroup">
        {options.map(([v, text]) => {
          const selected = value === v;
          return (
            <Pressable
              key={v}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(v)}
              style={[
                styles.choice,
                {
                  backgroundColor: selected ? t.accentSoft : t.soft,
                  borderColor: selected ? t.accent : 'transparent',
                },
              ]}
            >
              <Text style={{ color: selected ? t.accent : t.text, fontSize: 15, fontWeight: '600' }}>
                {text}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error && <Text style={{ color: t.bad }}>{error}</Text>}
    </View>
  );
}

/** Флажок «да/нет» плашкой, как на web. */
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[
        styles.choice,
        {
          alignSelf: 'flex-start',
          backgroundColor: value ? t.accentSoft : t.soft,
          borderColor: value ? t.accent : 'transparent',
        },
      ]}
    >
      <Text style={{ color: value ? t.accent : t.text, fontSize: 14, fontWeight: '600' }}>
        {value ? '☑ ' : '☐ '}
        {label}
      </Text>
    </Pressable>
  );
}

export type ChipTone = 'good' | 'mid' | 'low' | 'info' | 'none';

export function Chip({ tone = 'none', children }: { tone?: ChipTone; children: ReactNode }) {
  const t = useTheme();
  const colors: Record<ChipTone, [string, string]> = {
    good: [t.greenSoft, t.ok],
    mid: [t.warnSoft, t.warnText],
    low: [t.badSoft, t.bad],
    info: [t.accentSoft, t.accent],
    none: [t.soft, t.muted],
  };
  const [background, color] = colors[tone];
  return (
    <View style={[styles.chip, { backgroundColor: background }]}>
      <Text style={{ color, fontSize: 13, fontWeight: '700' }}>{children}</Text>
    </View>
  );
}

type Card = MatchingSchemas['CandidateCard'];

export function MatchChip({ card }: { card: Card }) {
  const { matched_count: matched, compared_count: compared } = card.compatibility;
  return <Chip tone={matchTone(matched, compared)}>{matchLabel(matched, compared)}</Chip>;
}

/** Аватар без фотографии: инициалы на цветном фоне (цвет как в web). */
export function Avatar({
  id,
  name,
  size = 56,
  photo,
}: {
  id: string;
  name: string;
  size?: number;
  photo?: string;
}) {
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: toneColors[avatarTone(id)] },
      ]}
      accessible={false}
    >
      {photo ? (
        <Image source={{ uri: profilePhotoUri(photo) }} style={styles.avatarImage} resizeMode="cover" />
      ) : (
        <Text style={{ color: '#fff', fontSize: size * 0.38, fontWeight: '800' }}>{initials(name)}</Text>
      )}
    </View>
  );
}

function cityName(cities: City[] | undefined, id: number): string | undefined {
  return cities?.find((c) => c.id === id)?.name;
}

export function CandidateTile({
  card,
  cities,
  photo,
  onPress,
}: {
  card: Card;
  cities?: City[];
  photo?: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const where = [cityName(cities, card.city_id), card.districts].filter(Boolean).join(', ');
  const costs = placeCosts(card);
  const offer = card.scenario === 'room_offer';
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${candidateTitle(card)}, ${formatBudget(card.budget_min_rub, card.budget_max_rub)}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: t.surface, borderColor: t.line, opacity: pressed ? 0.84 : 1 },
      ]}
    >
      <View style={styles.tileHead}>
        <Avatar id={card.user_id} name={card.display_name} size={48} photo={photo} />
        <View style={styles.tilePerson}>
          <T bold size={17}>
            {candidateTitle(card)}
          </T>
          <T muted size={13}>
            {[card.occupation, where].filter(Boolean).join(' · ')}
          </T>
        </View>
        <T size={23} color={t.accent}>
          ›
        </T>
      </View>
      <View style={styles.tileBudget}>
        <Text style={[styles.price, { color: t.text }]}>
          {formatBudget(card.budget_min_rub, card.budget_max_rub)}
        </Text>
        <T muted size={13}>
          {costs ? `+ коммунальные ${formatRub(costs.utilities)}` : 'в месяц на человека'}
        </T>
        <T muted size={13}>
          {offer ? 'Свободно' : 'Заселение'} {shortDay(card.move_in_from)} — {shortDay(card.move_in_to)}
        </T>
      </View>
      <View style={styles.row}>
        <Chip tone={offer ? 'mid' : 'good'}>{offer ? 'Есть свободное место' : 'Ищет соседа'}</Chip>
        <MatchChip card={card} />
      </View>
    </Pressable>
  );
}

export function CandidateFacts({ card, cities }: { card: Card; cities?: City[] }) {
  const city = cityName(cities, card.city_id);
  const rows: [string, string][] = [
    ['Возраст', formatAge(card.age)],
    ['Учёба или работа', card.occupation],
    ...(city ? ([['Город', city]] as [string, string][]) : []),
    ...(card.districts ? ([['Районы', card.districts]] as [string, string][]) : []),
    ...placeRows(card),
    [
      card.scenario === 'room_offer' ? 'Место свободно' : 'Заселение',
      `${formatDate(card.move_in_from)} — ${formatDate(card.move_in_to)}`,
    ],
  ];
  return (
    <View style={styles.facts}>
      {rows.map(([k, v]) => (
        <View key={k} style={styles.factRow}>
          <View style={styles.factKey}>
            <T muted>{k}</T>
          </View>
          <View style={{ flex: 1 }}>
            <T bold>{v}</T>
          </View>
        </View>
      ))}
    </View>
  );
}

/** Строки расходов: свободное место (гипотеза H2) или бюджет на человека. */
function placeRows(card: Card): [string, string][] {
  const costs = placeCosts(card);
  if (!costs) {
    const rows: [string, string][] = [
      ['Бюджет', `${formatBudget(card.budget_min_rub, card.budget_max_rub)} в месяц`],
    ];
    if (card.accepts_room) rows.push(['Свободное место', 'готов(а) заехать в уже снятую квартиру']);
    return rows;
  }
  const rows: [string, string][] = [
    ['Аренда за место', `${formatRub(costs.rent)} в месяц`],
    ['Коммунальные', `около ${formatRub(costs.utilities)} в месяц`],
    ['Залог', formatRub(costs.deposit)],
    ['При заселении', `${formatRub(costs.moveIn)}, дальше около ${formatRub(costs.monthly)} в месяц`],
  ];
  if (card.place_note) rows.push(['О квартире', card.place_note]);
  return rows;
}

export function candidateTitle(card: Card): string {
  return `${card.display_name}, ${formatAge(card.age)}${card.search_status === 'paused' ? ' · поиск на паузе' : card.search_status === 'found' ? ' · сосед найден' : ''}`;
}

export function matchText(card: Card): string {
  const { matched_count: matched, compared_count: compared } = card.compatibility;
  return compared === 0
    ? 'нет общих вопросов для сравнения'
    : `Совпадает привычек: ${matched} из ${compared}`;
}

export const styles = StyleSheet.create({
  screen: { padding: 20, paddingBottom: 28, gap: 16, width: '100%', maxWidth: 640, alignSelf: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 32, height: 32 },
  pageTitle: { gap: 7 },
  titleText: { fontSize: 32, lineHeight: 36, fontWeight: '900', letterSpacing: -0.7 },
  heading: { marginTop: 8 },
  center: { padding: 32, alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  panel: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 16, gap: 14 },
  panelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  box: { borderRadius: 12, padding: 14, gap: 8 },
  empty: { alignItems: 'center', paddingVertical: 28 },
  emptyIcon: { fontSize: 40 },
  button: { borderRadius: 16, paddingVertical: 14, paddingHorizontal: 18 },
  field: { gap: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    minHeight: 48,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  chip: { borderRadius: 8, paddingVertical: 4, paddingHorizontal: 10, alignSelf: 'flex-start' },
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  tile: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 14, gap: 10 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tilePerson: { flex: 1, gap: 2 },
  tileBudget: { gap: 2 },
  price: { fontSize: 20, fontWeight: '800' },
  facts: { gap: 10 },
  factRow: { flexDirection: 'row', gap: 12 },
  factKey: { width: 130 },
});
