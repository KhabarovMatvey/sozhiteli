import { NextResponse, type NextRequest } from 'next/server';

import { config } from '@/lib/config';

const oidcEndpoint = `${process.env.OIDC_BACKCHANNEL_AUTHORITY ?? config.oidcAuthority}/protocol/openid-connect`;
const cookiePath = '/auth/session';
const maxAge = 30 * 24 * 60 * 60;
const noCache = { 'Cache-Control': 'no-store' };

function sessionCookie(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin || !URL.canParse(origin)) return;
  const url = new URL(origin);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  const fetchSite = request.headers.get('sec-fetch-site');
  if (url.host !== request.headers.get('host') || (fetchSite && fetchSite !== 'same-origin')) return;
  const secure = url.protocol === 'https:';
  return {
    name: secure ? '__Secure-sozhiteli-session' : 'sozhiteli-session',
    httpOnly: true,
    sameSite: 'strict' as const,
    secure,
    path: cookiePath,
  };
}

function oidcRequest(endpoint: 'token' | 'revoke', body: URLSearchParams) {
  body.set('client_id', config.oidcClientId);
  // eslint-disable-next-line no-restricted-globals -- Сервер обменивает токены напрямую с провайдером OIDC.
  return fetch(`${oidcEndpoint}/${endpoint}`, {
    method: 'POST',
    body,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
}

function tokenError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noCache });
}

export async function POST(request: NextRequest) {
  const cookie = sessionCookie(request);
  if (!cookie) return tokenError('invalid_request', 403);
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) {
    return tokenError('invalid_request', 415);
  }
  const form = await request.formData();
  const grant = form.get('grant_type');
  const body = new URLSearchParams();
  let refreshToken: string | undefined;
  if (grant === 'authorization_code') {
    const code = form.get('code');
    const verifier = form.get('code_verifier');
    const redirect = `${request.headers.get('origin')}/auth/callback`;
    if (typeof code !== 'string' || typeof verifier !== 'string' || form.get('redirect_uri') !== redirect) {
      return tokenError('invalid_request', 400);
    }
    body.set('code', code);
    body.set('code_verifier', verifier);
    body.set('redirect_uri', redirect);
  } else if (grant === 'refresh_token') {
    refreshToken = request.cookies.get(cookie.name)?.value;
    if (!refreshToken) return tokenError('invalid_grant', 401);
    body.set('refresh_token', refreshToken);
  } else {
    return tokenError('unsupported_grant_type', 400);
  }
  body.set('grant_type', grant);

  try {
    const upstream = await oidcRequest('token', body);
    if (!upstream.ok) {
      if (upstream.status !== 400) return tokenError('temporarily_unavailable', 503);
      const { error } = await upstream.json();
      if (error !== 'invalid_grant') return tokenError('temporarily_unavailable', 503);
      const response = tokenError('invalid_grant', refreshToken ? 401 : 400);
      if (refreshToken) response.cookies.set({ ...cookie, value: '', maxAge: 0 });
      return response;
    }
    const { refresh_token, access_token, id_token, expires_in, token_type, scope, session_state } =
      await upstream.json();
    const nextRefreshToken = refresh_token ?? refreshToken;
    if (!nextRefreshToken || !access_token || !id_token || typeof expires_in !== 'number') {
      return tokenError('temporarily_unavailable', 503);
    }
    const response = NextResponse.json(
      { access_token, id_token, expires_in, token_type, scope, session_state },
      { headers: noCache },
    );
    response.cookies.set({ ...cookie, value: nextRefreshToken, maxAge });
    return response;
  } catch {
    return tokenError('temporarily_unavailable', 503);
  }
}

export async function DELETE(request: NextRequest) {
  const cookie = sessionCookie(request);
  if (!cookie) return tokenError('invalid_request', 403);
  const token = request.cookies.get(cookie.name)?.value;
  if (token) {
    await oidcRequest('revoke', new URLSearchParams({ token, token_type_hint: 'refresh_token' })).catch(
      () => undefined,
    );
  }
  const response = new NextResponse(null, { status: 204, headers: noCache });
  response.cookies.set({ ...cookie, value: '', maxAge: 0 });
  return response;
}
