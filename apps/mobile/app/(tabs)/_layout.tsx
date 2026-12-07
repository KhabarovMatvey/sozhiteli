import { useUnreadNotifications } from '@sozhiteli/api-client/activity';
import { Redirect, Tabs, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand, Loading, useTheme } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useAppActive } from '@/lib/app-active';
import { useAuth } from '@/lib/auth';
import { disableNativePush } from '@/lib/native-push';

const icons = {
  candidates: '⌕',
  requests: '▤',
  chats: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
  profile: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' },
} as const;

/** Разделы приложения. Доступны только после входа. */
export default function TabsLayout() {
  const auth = useAuth();
  const t = useTheme();
  const api = useApi();
  const active = useAppActive();
  const unread = useUnreadNotifications(api.interaction, active && auth.status === 'authenticated');

  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'anonymous') return <Redirect href="/" />;

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: t.background },
        headerTitle: () => <Brand />,
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: t.background },
        tabBarStyle: { backgroundColor: t.surface, borderTopColor: t.line },
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.muted,
        tabBarIcon: ({ color, focused }) => {
          const icon = icons[route.name as keyof typeof icons];
          return (
            <View style={[styles.icon, focused && { backgroundColor: t.accentSoft }]}>
              {icon && typeof icon !== 'string' ? (
                <SymbolView name={icon} tintColor={color} size={22} />
              ) : (
                <Text style={{ color, fontSize: 20, fontWeight: '700' }}>{icon}</Text>
              )}
            </View>
          );
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
        headerRight: () => (
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={unread > 0 ? `Уведомления, непрочитанных ${unread}` : 'Уведомления'}
              onPress={() => router.push('/notifications')}
              style={styles.headerAction}
            >
              <Text style={{ color: t.accent, fontSize: 16, fontWeight: '700' }}>
                🔔{unread > 0 ? ` ${unread}` : ''}
              </Text>
            </Pressable>
            {route.name === 'profile' && (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void disableNativePush(api.interaction)
                    .catch(() => {})
                    .then(auth.signOut)
                }
                style={styles.headerAction}
              >
                <Text style={{ color: t.accent, fontWeight: '700' }}>Выйти</Text>
              </Pressable>
            )}
          </View>
        ),
      })}
    >
      <Tabs.Screen name="candidates" options={{ title: 'Поиск' }} />
      <Tabs.Screen name="requests" options={{ title: 'Запросы' }} />
      <Tabs.Screen name="chats" options={{ title: 'Чаты' }} />
      <Tabs.Screen name="profile" options={{ title: 'Моя анкета' }} />
      <Tabs.Screen name="contact" options={{ title: 'Контакт', href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  icon: { width: 38, height: 25, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  headerAction: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
