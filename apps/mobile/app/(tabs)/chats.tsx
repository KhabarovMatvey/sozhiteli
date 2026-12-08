import { formatActivityDate, useActivityNames, useChatInbox } from '@sozhiteli/api-client/activity';
import { useProfilePhotos } from '@sozhiteli/api-client/profile-photo';
import { router, useIsFocused } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  Avatar,
  Button,
  Chip,
  ErrorBox,
  Loading,
  Note,
  PageTitle,
  Panel,
  Screen,
  T,
  useTheme,
} from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAppActive } from '@/lib/app-active';

export default function ChatsScreen() {
  const [archived, setArchived] = useState(false);
  return (
    <Screen>
      <PageTitle title="Чаты" />
      <View style={styles.tabs}>
        <Button title="Активные" primary={!archived} onPress={() => setArchived(false)} />
        <Button title="Архив" primary={archived} onPress={() => setArchived(true)} />
      </View>
      <ChatList key={String(archived)} archived={archived} />
    </Screen>
  );
}

function ChatList({ archived }: { archived: boolean }) {
  const api = useApi();
  const theme = useTheme();
  const focused = useIsFocused();
  const active = useAppActive();
  const inbox = useChatInbox(api.interaction, focused && active, archived);
  const ids = inbox.items.map((item) => item.counterpart_id);
  const names = useActivityNames(api.matching, ids);
  const photos = useProfilePhotos(api.profile, focused ? ids : []);
  return (
    <>
      {inbox.problem && (
        <ErrorBox problem={inbox.problem}>
          <Button title="Повторить" disabled={inbox.loading} onPress={() => inbox.reload()} />
        </ErrorBox>
      )}
      {inbox.loading && inbox.items.length === 0 && <Loading />}
      {!inbox.loading && !inbox.problem && inbox.items.length === 0 && (
        <Note kind="empty">
          <T bold>{archived ? 'Архив пуст' : 'Пока нет диалогов'}</T>
          {!archived && (
            <>
              <T muted>Диалог появится, когда один из вас примет запрос на знакомство.</T>
              <Button title="К запросам" onPress={() => router.navigate('/requests')} />
            </>
          )}
        </Note>
      )}
      {inbox.items.length > 0 && (
        <Panel>
          {inbox.items.map((item) => {
            const name = names[item.counterpart_id] ?? 'Собеседник';
            return (
              <Pressable
                key={item.request_id}
                style={styles.item}
                accessibilityRole="link"
                accessibilityLabel={item.unread_count ? `${name}, непрочитанных ${item.unread_count}` : name}
                onPress={() =>
                  router.push({ pathname: '/chat/[requestId]', params: { requestId: item.request_id } })
                }
              >
                <Avatar id={item.counterpart_id} name={name} size={46} photo={photos[item.counterpart_id]} />
                <View style={styles.message}>
                  <T bold>{name}</T>
                  <Text numberOfLines={1} style={{ color: theme.muted }}>
                    {item.last_message?.sent_by_me ? 'Вы: ' : ''}
                    {item.last_message?.text ?? 'Начните разговор'}
                  </Text>
                </View>
                <View style={styles.meta}>
                  <T size={11} muted>
                    {formatActivityDate(item.activity_at)}
                  </T>
                  {item.unread_count > 0 && <Chip tone="info">{item.unread_count}</Chip>}
                </View>
              </Pressable>
            );
          })}
        </Panel>
      )}
      {inbox.cursor && (
        <Button title="Ещё диалоги" disabled={inbox.loading} onPress={() => inbox.reload(inbox.cursor)} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 8 },
  item: { flexDirection: 'row', minHeight: 52, alignItems: 'center', gap: 10 },
  message: { flex: 1 },
  meta: { alignItems: 'flex-end', gap: 2 },
});
