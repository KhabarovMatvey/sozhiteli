'use client';

/**
 * Аутентификация web-приложения: OIDC Authorization Code + PKCE, публичный
 * клиент (ADR-0002 в README.md). Логин, пароль и регистрацию обрабатывает страница
 * OIDC-провайдера; приложение пароль не видит.
 *
 * Токены хранятся в sessionStorage вкладки. Компоненты получают состояние
 * через useAuth(); access token наружу отдаёт только getAccessToken().
 */
import { User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { ADMIN_ROLE, hasRealmRole } from '@sozhiteli/api-client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { config } from './config';

export const CALLBACK_PATH = '/auth/callback';
export const VERIFY_EMAIL_ACTION = 'VERIFY_EMAIL';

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
    scope: 'openid email',
    automaticSilentRenew: true,
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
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

function activeUser(user: User | null): User | null {
  return user && !user.expired ? user : null;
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
    const apply = (user: User | null) => setUser(activeUser(user));

    userManager.getUser().then(apply, () => apply(null));

    const onLoaded = (user: User) => apply(user);
    const onUnloaded = () => apply(null);
    userManager.events.addUserLoaded(onLoaded);
    userManager.events.addUserUnloaded(onUnloaded);
    userManager.events.addAccessTokenExpired(onUnloaded);
    return () => {
      userManager.events.removeUserLoaded(onLoaded);
      userManager.events.removeUserUnloaded(onUnloaded);
      userManager.events.removeAccessTokenExpired(onUnloaded);
    };
  }, []);

  const signIn = useCallback(() => getUserManager().signinRedirect(), []);
  const verifyEmail = useCallback(
    () =>
      getUserManager().signinRedirect({
        extraQueryParams: { kc_action: VERIFY_EMAIL_ACTION },
        state: VERIFY_EMAIL_ACTION,
      }),
    [],
  );
  const signOut = useCallback(() => getUserManager().signoutRedirect(), []);
  const getAccessToken = useCallback(async () => {
    const user = activeUser(await getUserManager().getUser());
    return user?.access_token ?? null;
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
