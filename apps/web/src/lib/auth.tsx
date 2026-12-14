'use client';

/**
 * Аутентификация web-приложения: OIDC Authorization Code + PKCE, публичный
 * клиент (ADR-0002 в README.md). Логин, пароль и регистрацию обрабатывает страница
 * OIDC-провайдера; приложение пароль не видит.
 *
 * Refresh token хранится в HttpOnly cookie. Access token живёт в памяти вкладки.
 */
import {
  InMemoryWebStorage,
  User,
  UserManager,
  WebStorageStateStore,
  type UserProfile,
} from 'oidc-client-ts';
import { ADMIN_ROLE, hasRealmRole } from '@sozhiteli/api-client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { config } from './config';
import { analyticsPage, recordWebAnalytics } from './web-analytics';

export const CALLBACK_PATH = '/auth/callback';
export const VERIFY_EMAIL_ACTION = 'VERIFY_EMAIL';
const sessionPath = '/auth/session';
const sessionChanged = 'sozhiteli-session-changed';

let manager: UserManager | null = null;

/** Единственный экземпляр UserManager. Только в браузере. */
export function getUserManager(): UserManager {
  if (typeof window === 'undefined') {
    throw new Error('UserManager доступен только в браузере');
  }
  manager ??= new UserManager({
    authority: config.oidcAuthority,
    client_id: config.oidcClientId,
    redirect_uri: `${window.location.origin}${CALLBACK_PATH}`,
    post_logout_redirect_uri: `${window.location.origin}/`,
    response_type: 'code',
    scope: 'openid email offline_access',
    metadataSeed: { token_endpoint: `${window.location.origin}${sessionPath}` },
    automaticSilentRenew: false,
    userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
  });
  return manager;
}

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated';

export interface AuthState {
  status: AuthStatus;
  /** Идентификатор пользователя (claim sub) или null. */
  userId: string | null;
  email: string | null;
  emailVerified: boolean | null;
  emailVerificationAvailable: boolean;
  /** Только подсказка для навигации; backend отдельно проверяет роль. */
  isAdmin: boolean;
  signIn: () => Promise<void>;
  verifyEmail: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Действующий access token или null. Используется клиентом API. */
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthState | null>(null);

/** Keycloak ротирует токен. Запрос и сохранение cookie должны закончиться до обновления из другой вкладки. */
function withSessionLock<T>(callback: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(sessionPath, callback) : callback();
}

let tokenRequest: Promise<User | null> | undefined;

async function sessionUser(): Promise<User | null> {
  const userManager = getUserManager();
  const user = await userManager.getUser();
  if (user && (user.expires_in ?? 0) > 30) return user;
  tokenRequest ??= withSessionLock(async () => {
    // eslint-disable-next-line no-restricted-globals -- Сессия OIDC нужна до вызовов useApi().
    const response = await fetch(sessionPath, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'refresh_token' }),
    }).catch(() => undefined);
    if (response?.status === 401) {
      await userManager.removeUser();
      return null;
    }
    if (!response?.ok) {
      if (user && !user.expired) return user;
      throw new Error('Сервер входа временно недоступен.');
    }
    const { id_token, expires_in, ...tokens } = await response.json();
    const claims = id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const profile: UserProfile = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(atob(claims), (c) => c.charCodeAt(0))),
    );
    const renewed = new User({ ...tokens, id_token, profile });
    renewed.expires_in = expires_in;
    await userManager.storeUser(renewed);
    return renewed;
  }).finally(() => {
    tokenRequest = undefined;
  });
  return tokenRequest;
}

function notifySessionChanged() {
  try {
    localStorage.setItem(sessionChanged, crypto.randomUUID());
  } catch {
    // Вкладка продолжает работать, если браузер заблокировал localStorage.
  }
}

export async function completeSignIn() {
  const user = await withSessionLock(() => getUserManager().signinRedirectCallback());
  notifySessionChanged();
  return user;
}

export function AuthProvider({
  children,
  emailVerificationAvailable,
}: {
  children: ReactNode;
  emailVerificationAvailable: boolean;
}) {
  const [user, setUser] = useState<User | null>();

  useEffect(() => {
    const userManager = getUserManager();
    const onLoaded = (user: User) => setUser(user);
    const onUnloaded = () => setUser(null);
    userManager.events.addUserLoaded(onLoaded);
    userManager.events.addUserUnloaded(onUnloaded);
    let active = true;
    let retry: ReturnType<typeof setTimeout>;
    const restore = () => {
      if (!active) return;
      clearTimeout(retry);
      if (window.location.pathname === CALLBACK_PATH || document.visibilityState === 'hidden') return;
      void sessionUser().then(
        (current) => {
          if (active) setUser(current);
        },
        () => {
          if (active) retry = setTimeout(restore, 5_000);
        },
      );
    };
    const sync = (event: StorageEvent) => {
      if (event.key !== sessionChanged) return;
      void withSessionLock(async () => {
        await userManager.storeUser(null);
        if (active) setUser(undefined);
      }).then(restore);
    };
    restore();
    document.addEventListener('visibilitychange', restore);
    window.addEventListener('online', restore);
    window.addEventListener('storage', sync);
    return () => {
      active = false;
      clearTimeout(retry);
      userManager.events.removeUserLoaded(onLoaded);
      userManager.events.removeUserUnloaded(onUnloaded);
      document.removeEventListener('visibilitychange', restore);
      window.removeEventListener('online', restore);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const signIn = useCallback(() => {
    const page = analyticsPage(location.pathname);
    if (page) recordWebAnalytics({ name: 'sign_in_start', page });
    return getUserManager().signinRedirect();
  }, []);
  const verifyEmail = useCallback(
    () =>
      getUserManager().signinRedirect({
        extraQueryParams: { kc_action: VERIFY_EMAIL_ACTION },
        state: VERIFY_EMAIL_ACTION,
      }),
    [],
  );
  const signOut = useCallback(async () => {
    const userManager = getUserManager();
    await withSessionLock(async () => {
      // eslint-disable-next-line no-restricted-globals -- Это сессия сайта, отдельная от API сервисов.
      const response = await fetch(sessionPath, { method: 'DELETE' });
      if (!response.ok) throw new Error('Не удалось завершить сеанс. Попробуйте ещё раз.');
      notifySessionChanged();
    });
    await userManager.signoutRedirect().catch(() => userManager.removeUser());
  }, []);
  const getAccessToken = useCallback(async () => {
    const current = await sessionUser();
    setUser((previous) =>
      previous && current && previous.access_token === current.access_token ? previous : current,
    );
    return current?.access_token ?? null;
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      status: user === undefined ? 'loading' : user ? 'authenticated' : 'anonymous',
      userId: user?.profile.sub ?? null,
      email: user?.profile.email ?? null,
      emailVerified: user?.profile.email_verified ?? null,
      emailVerificationAvailable,
      isAdmin: hasRealmRole(user?.access_token, ADMIN_ROLE),
      signIn,
      verifyEmail,
      signOut,
      getAccessToken,
    }),
    [user, emailVerificationAvailable, signIn, verifyEmail, signOut, getAccessToken],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth вызван вне AuthProvider');
  }
  return value;
}
