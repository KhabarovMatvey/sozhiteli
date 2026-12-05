import { contactUrl, networkProblem, type Problem } from '@sozhiteli/api-client';
import { presentChatMessages, useActivityNames, useConversation } from '@sozhiteli/api-client/activity';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { Redirect, Stack, router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AgreementEditor } from '@/components/agreement-editor';
import { SafetyActions } from '@/components/safety-actions';
import { Avatar, Button, ErrorBox, Loading, Screen, T, useTheme } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAppActive } from '@/lib/app-active';
import { useAuth } from '@/lib/auth';

type Row = ReturnType<typeof presentChatMessages>[number];
const maintainPosition = { minIndexForVisible: 0, autoscrollToTopThreshold: 64 };

function Chat({ requestId }: { requestId: string }) {
  const api = useApi();
  const foreground = useAppActive();
  const focused = useIsFocused();
  const chat = useConversation(api.interaction, requestId, foreground && focused);
  const counterpart = chat.unavailable ? undefined : chat.counterpart;
  const photos = useProfilePhotos(api.profile, counterpart && focused && foreground ? [counterpart] : []);
  const names = useActivityNames(api.matching, counterpart ? [counterpart] : []);
  const name = (counterpart && names[counterpart]) || 'Собеседник';
  const [draft, setDraft] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactProblem, setContactProblem] = useState<Problem | null>(null);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const list = useRef<FlatList<Row>>(null);
  const theme = useTheme();
  const headerHeight = useHeaderHeight();
  const { bottom } = useSafeAreaInsets();
  const rows = useMemo(() => presentChatMessages(chat.items).reverse(), [chat.items]);

  const scrollToLatest = () => list.current?.scrollToOffset({ offset: 0, animated: true });

  async function send() {
    if (await chat.send(draft)) {
      setDraft('');
      scrollToLatest();
    }
  }

  async function prepareContact() {
    setContactLoading(true);
    setContactProblem(null);
    try {
      const { data, error } = await api.interaction.GET('/v1/me/contact');
      if (data) {
        setDraft(contactUrl(data));
        setToolsOpen(false);
      } else setContactProblem(error ?? networkProblem);
    } catch {
      setContactProblem(networkProblem);
    } finally {
      setContactLoading(false);
    }
  }

  if (!counterpart) {
    const problem = chat.sendProblem ?? chat.problem;
    return (
      <Screen>
        {problem ? <ErrorBox problem={problem} /> : <Loading />}
        {problem && !chat.unavailable && <Button title="Повторить" onPress={() => void chat.retry()} />}
      </Screen>
    );
  }

  const disabled = chat.sending || !draft.trim();
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <Stack.Screen
        options={{
          headerBackVisible: false,
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Назад"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/requests'))}
              style={styles.back}
            >
              <T color={theme.accent} size={25}>
                ‹
              </T>
            </Pressable>
          ),
          headerTitle: () => (
            <View style={styles.header}>
              <Avatar id={counterpart} name={name} size={38} photo={photos[counterpart]} />
              <Text accessibilityRole="header" numberOfLines={1} style={[styles.name, { color: theme.text }]}>
                {name}
              </Text>
            </View>
          ),
          headerRight: () => <Button title="Действия" onPress={() => setToolsOpen(true)} />,
        }}
      />
      <Modal visible={toolsOpen} animationType="slide" onRequestClose={() => setToolsOpen(false)}>
        <SafeAreaView style={[styles.screen, { backgroundColor: theme.surface }]}>
          <Screen>
            <Button title="Вернуться в чат" onPress={() => setToolsOpen(false)} />
            <Button
              title="Анкета"
              onPress={() => {
                setToolsOpen(false);
                router.push({ pathname: '/candidate/[userId]', params: { userId: counterpart } });
              }}
            />
            <Button
              title={agreementOpen ? 'Скрыть договорённости' : 'Договорённости'}
              onPress={() => setAgreementOpen(!agreementOpen)}
            />
            {agreementOpen && <AgreementEditor requestId={requestId} />}
            <Button
              title="Добавить контакт в сообщение"
              disabled={contactLoading || chat.sending || Boolean(draft.trim())}
              onPress={() => void prepareContact()}
            />
            {contactProblem?.code === 'contact_not_found' ? (
              <Button
                title="Сохранить внешний контакт"
                onPress={() => {
                  setToolsOpen(false);
                  router.push('/contact');
                }}
              />
            ) : (
              contactProblem && <ErrorBox problem={contactProblem} />
            )}
            <SafetyActions
              userId={counterpart}
              blocked={false}
              onBlockedChange={() => {
                setToolsOpen(false);
                router.replace('/chats');
              }}
            />
          </Screen>
        </SafeAreaView>
      </Modal>
      <View style={[styles.screen, { backgroundColor: theme.chatBackground }]}>
        <FlatList
          ref={list}
          inverted
          data={rows}
          maintainVisibleContentPosition={maintainPosition}
          keyExtractor={({ message }) => message.id}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={32}
          onScroll={({ nativeEvent }) => setAwayFromLatest(nativeEvent.contentOffset.y > 90)}
          contentContainerStyle={[styles.log, rows.length === 0 && styles.emptyLog]}
          ListEmptyComponent={
            <View style={[styles.empty, { backgroundColor: theme.surface }]}>
              <T bold>Начните разговор</T>
              <T muted size={13}>
                Сообщений пока нет
              </T>
            </View>
          }
          ListFooterComponent={
            chat.older ? (
              <Pressable
                accessibilityRole="button"
                disabled={chat.loadingOlder}
                onPress={() => void chat.loadOlder()}
                style={[styles.date, { backgroundColor: theme.surface }]}
              >
                <T size={13} bold color={theme.accent}>
                  {chat.loadingOlder ? 'Загружаем…' : 'Предыдущие сообщения'}
                </T>
              </Pressable>
            ) : null
          }
          renderItem={({ item: { message, dayLabel, grouped, time } }) => (
            <View style={{ paddingTop: grouped ? 3 : 9 }}>
              {dayLabel && (
                <View style={[styles.date, { backgroundColor: theme.soft }]}>
                  <T bold size={12}>
                    {dayLabel}
                  </T>
                </View>
              )}
              <View
                style={[
                  styles.bubble,
                  message.sent_by_me ? styles.mine : styles.theirs,
                  { backgroundColor: message.sent_by_me ? theme.accentSoft : theme.surface },
                ]}
              >
                <Text selectable style={[styles.message, { color: theme.text }]}>
                  {message.text}
                </Text>
                <View style={styles.meta}>
                  <T muted size={11}>
                    {time}
                  </T>
                  {message.sent_by_me && (
                    <Text accessibilityLabel="Отправлено" style={{ color: theme.accent, fontSize: 13 }}>
                      ✓
                    </Text>
                  )}
                </View>
              </View>
            </View>
          )}
        />
        {awayFromLatest && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="К последним сообщениям"
            onPress={scrollToLatest}
            style={[styles.latest, { backgroundColor: theme.surface, borderColor: theme.line }]}
          >
            <T bold size={20} color={theme.accent}>
              ↓
            </T>
          </Pressable>
        )}
      </View>
      <View
        style={[
          styles.composer,
          { backgroundColor: theme.surface, borderTopColor: theme.line, paddingBottom: Math.max(bottom, 8) },
        ]}
      >
        {chat.problem && <ErrorBox problem={chat.problem} />}
        {chat.sendProblem && <ErrorBox problem={chat.sendProblem} />}
        <View style={styles.composerRow}>
          <TextInput
            accessibilityLabel="Сообщение"
            placeholder="Сообщение"
            placeholderTextColor={theme.muted}
            multiline
            maxLength={2000}
            editable={!chat.sending && !contactLoading}
            onChangeText={setDraft}
            value={draft}
            style={[styles.input, { backgroundColor: theme.soft, color: theme.text }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={chat.sending ? 'Отправляем сообщение' : 'Отправить сообщение'}
            accessibilityState={{ disabled, busy: chat.sending }}
            disabled={disabled}
            onPress={() => void send()}
            style={[styles.send, { backgroundColor: disabled && !chat.sending ? theme.soft : theme.accent }]}
          >
            {chat.sending ? (
              <ActivityIndicator color={theme.accentText} size="small" />
            ) : (
              <Text style={{ color: disabled ? theme.muted : theme.accentText, fontSize: 23 }}>↑</Text>
            )}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

export default function ChatRoute() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'anonymous') return <Redirect href="/" />;
  return <Chat key={requestId} requestId={requestId} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  back: { minHeight: 44, minWidth: 40, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flexShrink: 1, fontSize: 17, fontWeight: '700' },
  log: { paddingHorizontal: 14, paddingVertical: 10 },
  emptyLog: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignSelf: 'center', alignItems: 'center', gap: 2, borderRadius: 18, padding: 16 },
  date: { alignSelf: 'center', marginBottom: 9, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 20 },
  bubble: { maxWidth: '84%', borderRadius: 17, paddingHorizontal: 12, paddingVertical: 7, gap: 1 },
  mine: { alignSelf: 'flex-end', borderBottomRightRadius: 5 },
  theirs: { alignSelf: 'flex-start', borderBottomLeftRadius: 5 },
  message: { fontSize: 16, lineHeight: 22 },
  meta: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4 },
  latest: {
    position: 'absolute',
    right: 14,
    bottom: 10,
    borderWidth: 1,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, padding: 8, gap: 8 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 132,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 16,
    lineHeight: 22,
  },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
