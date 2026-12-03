import { Redirect } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Brand, Button, Loading, PageTitle, Panel, Screen, T, useTheme } from '@/components/ui';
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
    try {
      await auth.signIn();
    } finally {
      setSigningIn(false);
    }
  }

  if (auth.status === 'authenticated') return <Redirect href={destination} />;
  if (auth.status === 'loading') return <Loading />;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.background }]}>
      <Screen>
        <Brand />
        <View style={styles.hero}>
          <PageTitle
            title="Найдите соседа для совместной аренды"
            description="Укажите бюджет и сроки переезда. По анкетам вы увидите, какие бытовые привычки совпадают и что стоит обсудить."
          />
          <Button
            primary
            title={signingIn ? 'Открываем вход…' : 'Посмотреть анкеты'}
            disabled={signingIn}
            onPress={() => void start('/candidates')}
          />
          {auth.signInError && (
            <Text accessibilityRole="alert" style={{ color: t.bad }}>
              Не удалось войти. {auth.signInError}
            </Text>
          )}
        </View>

        <Panel title="Пример анкеты">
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
          <T>Ищет соседа, не курит, предпочитает тихие вечера.</T>
        </Panel>

        <View style={[styles.section, { borderColor: t.line }]}>
          <T bold size={22}>
            На каком вы этапе?
          </T>
          <View>
            <T bold size={17}>
              Ищете квартиру вместе
            </T>
            <T muted>Сравните бюджет, районы и привычки, чтобы снять жильё вдвоём.</T>
          </View>
          <View>
            <T bold size={17}>
              Есть свободное место
            </T>
            <T muted>Опишите квартиру, расходы и правила дома будущему соседу.</T>
          </View>
        </View>

        <View style={[styles.section, { borderColor: t.line }]}>
          <T bold size={22}>
            От анкеты до знакомства
          </T>
          {steps.map(([title, description]) => (
            <View key={title}>
              <T bold>{title}</T>
              <T muted>{description}</T>
            </View>
          ))}
        </View>

        <View style={[styles.section, { borderColor: t.line }]}>
          <Button title="Создать анкету" disabled={signingIn} onPress={() => void start('/profile')} />
        </View>
      </Screen>
      <View style={[styles.bottom, { backgroundColor: t.surface, borderColor: t.line }]}>
        <Button
          primary
          title="Найти соседа"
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
  person: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  personInfo: { flex: 1 },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16, gap: 12 },
  bottom: { paddingHorizontal: 20, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
});
