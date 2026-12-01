import { Redirect } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Brand, Button, Chip, Loading, PageTitle, Panel, Screen, T, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';

const steps = [
  ['Расскажите о себе', 'Укажите условия поиска и бытовые привычки.'],
  ['Сравните ожидания', 'Посмотрите совпадения и темы для обсуждения.'],
  ['Договоритесь об общении', 'Контакты и чат откроются после взаимного согласия.'],
];

export default function WelcomeScreen() {
  const auth = useAuth();
  const t = useTheme();
  const [destination, setDestination] = useState<'/candidates' | '/profile'>('/candidates');
  const [signingIn, setSigningIn] = useState(false);

  async function start(href: typeof destination) {
    setDestination(href);
    setSigningIn(true);
    await auth.signIn();
    setSigningIn(false);
  }

  if (auth.status === 'authenticated') return <Redirect href={destination} />;
  if (auth.status === 'loading') return <Loading />;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.background }]}>
      <Screen>
        <Brand />
        <View style={styles.hero}>
          <PageTitle
            title={'Делите аренду.\nСовпадайте в быту.'}
            description="Найдите соседа, с которым можно заранее обсудить привычки, расходы и правила дома."
          />
          <Button
            primary
            title={signingIn ? 'Открываем вход…' : 'Посмотреть анкеты →'}
            disabled={signingIn}
            onPress={() => void start('/candidates')}
          />
          {auth.signInError && <T color={t.bad}>Не удалось войти. {auth.signInError}</T>}
        </View>

        <View style={styles.exampleHeading}>
          <T bold size={19}>
            Знакомьтесь до переезда
          </T>
          <Chip tone="good">Пример</Chip>
        </View>
        <Panel>
          <View style={styles.person}>
            <Avatar id="landing-example" name="Алексей" size={48} />
            <View style={styles.personInfo}>
              <T bold size={17}>
                Алексей, 24
              </T>
              <T muted size={13}>
                Дизайнер · Центральный район
              </T>
            </View>
          </View>
          <View>
            <T bold size={21}>
              до 18 000 ₽
            </T>
            <T muted size={13}>
              в месяц на человека
            </T>
          </View>
          <View style={styles.chips}>
            <Chip tone="good">Ищет соседа</Chip>
            <Chip tone="good">Не курит</Chip>
            <Chip tone="info">Тихие вечера</Chip>
          </View>
        </Panel>

        <View style={[styles.section, { backgroundColor: t.greenSoft }]}>
          <T bold size={22}>
            На каком вы этапе?
          </T>
          <Panel>
            <T bold size={17}>
              Ищете квартиру вместе
            </T>
            <T muted>Сравните бюджет, районы и привычки, чтобы снять жильё вдвоём.</T>
          </Panel>
          <Panel>
            <T bold size={17}>
              Есть свободное место
            </T>
            <T muted>Опишите квартиру, расходы и правила дома будущему соседу.</T>
          </Panel>
        </View>

        <View style={styles.steps}>
          <T bold size={22}>
            От анкеты до знакомства
          </T>
          {steps.map(([title, description], index) => (
            <View key={title} style={styles.step}>
              <View style={[styles.stepNumber, { backgroundColor: t.greenSoft }]}>
                <T size={14} bold color={t.accent}>
                  {index + 1}
                </T>
              </View>
              <View style={styles.personInfo}>
                <T bold>{title}</T>
                <T muted size={14}>
                  {description}
                </T>
              </View>
            </View>
          ))}
        </View>

        <View style={[styles.section, { backgroundColor: t.accent }]}>
          <T bold size={23} color={t.accentText}>
            Важные вещи — до заселения.
          </T>
          <T color={t.accentText}>Начните с короткой анкеты о том, как вы живёте и кого ищете.</T>
          <Button title="Создать анкету →" disabled={signingIn} onPress={() => void start('/profile')} />
        </View>
      </Screen>
      <View style={[styles.bottom, { backgroundColor: t.surface, borderColor: t.line }]}>
        <Button
          primary
          title="Найти соседа →"
          disabled={signingIn}
          onPress={() => void start('/candidates')}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  hero: { gap: 15, marginTop: 14, marginBottom: 8 },
  exampleHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  personInfo: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  section: { borderRadius: 20, padding: 16, gap: 12 },
  steps: { gap: 14, paddingVertical: 4 },
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNumber: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  bottom: { paddingHorizontal: 20, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
});
