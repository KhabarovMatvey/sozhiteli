/**
 * Аутентификация мобильного приложения: OIDC Authorization Code + PKCE,
 * публичный клиент (ADR-0002 в README.md). На Android и iOS страница входа
 * провайдера открывается во встроенном окне приложения (LoginWebView), которое
 * само перехватывает возврат с кодом: возврат из внешнего браузера по ссылке
 * sozhiteli:// на части телефонов не срабатывал. В веб-режиме - всплывающее
 * окно браузера. Приложение пароль не видит: его вводят на странице провайдера.
 *
 * Refresh token хранится в защищённом хранилище устройства (Keychain /
 * Keystore; см. token-store.ts), access token - только в памяти. Компоненты получают состояние
 * через useAuth(); access token наружу отдаёт только getAccessToken().
 */
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { LoginWebView } from '@/components/login-webview';

import { useAppActive } from './app-active';
import { config } from './config';
import { readRefreshToken, saveRefreshToken } from './token-store';

WebBrowser.maybeCompleteAuthSession();

const redirectUri = AuthSession.makeRedirectUri({ scheme: config.scheme, path: 'auth/callback' });
const scopes = ['openid', 'offline_access'];
const oidcEndpoint = `${config.oidcIssuer}/protocol/openid-connect`;
const discovery = {
  authorizationEndpoint: `${oidcEndpoint}/auth`,
  tokenEndpoint: `${oidcEndpoint}/token`,
  revocationEndpoint: `${oidcEndpoint}/revoke`,
};

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated';

export interface AuthState {
  status: AuthStatus;
  /** Почему не удался последний вход; null - ошибки не было. */
  signInError: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Действующий access token или null. Используется клиентом API. */
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const active = useAppActive();
  const [request, , promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: config.oidcClientId,
      redirectUri,
      scopes,
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
    },
    discovery,
  );

  const [status, setStatus] = useState<AuthStatus>('loading');
  const [signInError, setSignInError] = useState<string | null>(null);
  // Открытое окно входа: запрос (state и code_verifier) и адрес страницы.
  const [login, setLogin] = useState<{ request: AuthSession.AuthRequest; url: string } | null>(null);
  const finishLogin = useRef<((url: string | null) => void) | null>(null);
  // Токены живут в ref: их смена не должна перерисовывать дерево компонентов.
  const tokens = useRef<AuthSession.TokenResponse | null>(null);
  const refreshing = useRef<Promise<string | null> | null>(null);
  const signingOut = useRef(false);

  const store = useCallback(async (next: AuthSession.TokenResponse | null) => {
    tokens.current = next;
    setStatus(next ? 'authenticated' : 'anonymous');
    try {
      await saveRefreshToken(next?.refreshToken ?? null);
    } catch {
      // Сессия продолжает работать; после перезапуска потребуется вход.
    }
  }, []);

  // Одно обновление для всех запросов и восстановления после запуска.
  const refreshSession = useCallback(
    (current: AuthSession.TokenResponse | null) => {
      refreshing.current ??= (async () => {
        const refreshToken = current ? current.refreshToken : await readRefreshToken();
        if (!refreshToken) {
          await store(null);
          return null;
        }
        try {
          const renewed = await AuthSession.refreshAsync(
            { clientId: config.oidcClientId, refreshToken },
            discovery,
          );
          renewed.refreshToken ??= refreshToken;
          await store(renewed);
          return renewed.accessToken;
        } catch (error) {
          if (error instanceof AuthSession.TokenError && error.params.error === 'invalid_grant') {
            await store(null);
            return null;
          }
          if (current && AuthSession.TokenResponse.isTokenFresh(current, 0)) return current.accessToken;
          throw error;
        }
      })().finally(() => {
        refreshing.current = null;
      });
      return refreshing.current;
    },
    [store],
  );

  useEffect(() => {
    if (!active || status !== 'loading') return;
    const restore = () => void refreshSession(null).catch(() => {});
    restore();
    const retry = setInterval(restore, 5_000);
    return () => clearInterval(retry);
  }, [active, refreshSession, status]);

  const exchange = useCallback(
    async (code: string, codeVerifier: string) => {
      const exchanged = await AuthSession.exchangeCodeAsync(
        {
          clientId: config.oidcClientId,
          code,
          redirectUri,
          extraParams: { code_verifier: codeVerifier },
        },
        discovery,
      );
      await store(exchanged);
    },
    [store],
  );

  const runSignIn = useCallback(async () => {
    if (Platform.OS === 'web') {
      // В браузере встроенного окна нет: обычное всплывающее окно.
      if (!request) return;
      const result = await promptAsync();
      if (result.type === 'success' && result.params.code) {
        await exchange(result.params.code, request.codeVerifier ?? '');
      }
      return;
    }
    // Новый запрос на каждый вход: свежие state и code_verifier.
    const fresh = new AuthSession.AuthRequest({
      clientId: config.oidcClientId,
      redirectUri,
      scopes,
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
    });
    const url = await fresh.makeAuthUrlAsync(discovery);
    const returned = await new Promise<string | null>((resolve) => {
      finishLogin.current = resolve;
      setLogin({ request: fresh, url });
    });
    finishLogin.current = null;
    setLogin(null);
    if (!returned) return;
    // parseReturnUrl сверяет state и разбирает ошибку провайдера.
    const result = fresh.parseReturnUrl(returned);
    if (result.type === 'success' && result.params.code) {
      await exchange(result.params.code, fresh.codeVerifier ?? '');
      return;
    }
    if (result.type === 'error') {
      throw new Error(result.error?.description ?? 'Провайдер входа вернул ошибку.');
    }
    throw new Error(`Вход не завершён (${result.type}).`);
  }, [request, promptAsync, exchange]);

  const signIn = useCallback(async () => {
    setSignInError(null);
    try {
      await runSignIn();
    } catch (e) {
      // Без этого сбой обмена кода на токены выглядел как «вход начался заново».
      setSignInError(e instanceof Error ? e.message : String(e));
    }
  }, [runSignIn]);

  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    try {
      await refreshing.current?.catch(() => undefined);
      const refreshToken = tokens.current?.refreshToken;
      await store(null);
      if (refreshToken) {
        await AuthSession.revokeAsync(
          {
            clientId: config.oidcClientId,
            token: refreshToken,
            tokenTypeHint: AuthSession.TokenTypeHint.RefreshToken,
          },
          discovery,
        ).catch(() => undefined);
      }
    } finally {
      signingOut.current = false;
    }
  }, [store]);

  const getAccessToken = useCallback(async () => {
    const current = tokens.current;
    if (!current || signingOut.current) return null;
    // Свой запас вместо стандартных 10 минут expo-auth-session: access token
    // живёт 5 минут, и со стандартным запасом он «устаревал» сразу при выдаче.
    if (AuthSession.TokenResponse.isTokenFresh(current, -30)) {
      return current.accessToken;
    }
    return refreshSession(current);
  }, [refreshSession]);

  const value = useMemo<AuthState>(
    () => ({ status, signInError, signIn, signOut, getAccessToken }),
    [status, signInError, signIn, signOut, getAccessToken],
  );
  return (
    <AuthContext.Provider value={value}>
      {children}
      {login && (
        <LoginWebView
          url={login.url}
          redirectUri={redirectUri}
          onRedirect={(url) => finishLogin.current?.(url)}
          onCancel={() => finishLogin.current?.(null)}
        />
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth вызван вне AuthProvider');
  }
  return value;
}
