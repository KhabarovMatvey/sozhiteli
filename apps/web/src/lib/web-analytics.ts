'use client';

import { createApiClients, type InteractionSchemas } from '@sozhiteli/api-client';
import { config } from './config';

type Event = InteractionSchemas['WebAnalyticsEvent'];
type Source = Event['source'];
type Page = Event['page'];

export type AnalyticsAction =
  | { name: Exclude<Event['name'], 'search'>; page: Page }
  | {
      name: 'search';
      page: 'search';
      search_status: NonNullable<Event['search_status']>;
      search_filtered: boolean;
    };

type Campaign = { source: Source; campaign?: string };
type Browser = { id: string; createdAt: number };
type Session = Campaign & { id: string; browserId: string; activeAt: number };
const browserKey = 'uzhivemsya.analytics.browser';
const sessionKey = 'uzhivemsya.analytics.session';
const browserLifetime = 180 * 24 * 60 * 60 * 1000;
const sessionTimeout = 30 * 60 * 1000;
const client = createApiClients({ baseUrl: config.apiBaseUrl, getAccessToken: () => null }).interaction;

const staticPages: ReadonlyMap<string, Page> = new Map([
  ['/', 'home'],
  ['/candidates', 'search'],
  ['/profile', 'profile'],
  ['/requests', 'requests'],
  ['/chats', 'chats'],
  ['/notifications', 'notifications'],
  ['/settings', 'settings'],
]);

export function analyticsPage(path: string): Page | undefined {
  if (/^\/candidates\/[^/]+\/?$/.test(path)) return 'candidate';
  if (/^\/requests\/[^/]+\/chat\/?$/.test(path)) return 'chat';
  return staticPages.get(path.replace(/\/$/, '') || '/');
}

function sourceGroup(input: string): Source {
  const name = input.toLowerCase();
  const host = (domain: string) => name === domain || name.endsWith('.' + domain);
  if (name === 'telegram' || name === 'tg' || host('t.me') || host('telegram.org')) return 'telegram';
  if (name === 'vk' || name === 'vkontakte' || host('vk.com') || host('vk.ru')) return 'vk';
  if (name === 'avito' || host('avito.ru')) return 'avito';
  if (name === 'email' || name === 'qr') return name;
  if (
    ['search', 'yandex', 'google', 'bing'].includes(name) ||
    host('ya.ru') ||
    host('yandex.ru') ||
    host('google.com') ||
    host('google.ru') ||
    host('bing.com') ||
    host('duckduckgo.com')
  )
    return 'search';
  return 'other_source';
}

function attribution(previous: Session | null): Campaign {
  const query = new URLSearchParams(location.search);
  const source = query.get('utm_source');
  const campaign = query.get('utm_campaign')?.trim().toLowerCase();
  if (source || campaign) {
    return {
      source: sourceGroup(source?.trim() || 'other_source'),
      campaign: campaign && /^[a-z][a-z0-9_-]{0,39}$/.test(campaign) ? campaign : undefined,
    };
  }
  if (!previous && document.referrer) {
    const referrer = new URL(document.referrer);
    if (referrer.origin !== location.origin) {
      const group = sourceGroup(referrer.hostname);
      return { source: group === 'other_source' ? 'referral' : group };
    }
  }
  return { source: 'direct' };
}

export function recordWebAnalytics(action: AnalyticsAction) {
  try {
    const privacy = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (privacy.globalPrivacyControl || privacy.doNotTrack === '1') return;
    const now = Date.now();
    let browser: Browser | null = JSON.parse(localStorage.getItem(browserKey) ?? 'null');
    if (!browser || now - browser.createdAt >= browserLifetime) {
      browser = { id: crypto.randomUUID(), createdAt: now };
      localStorage.setItem(browserKey, JSON.stringify(browser));
    }

    let session: Session | null = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
    const entry = attribution(session);
    const changedCampaign =
      entry.source !== 'direct' && (entry.source !== session?.source || entry.campaign !== session?.campaign);
    if (
      !session ||
      session.browserId !== browser.id ||
      now - session.activeAt >= sessionTimeout ||
      changedCampaign
    ) {
      session = { ...entry, id: crypto.randomUUID(), browserId: browser.id, activeAt: now };
    }
    session.activeAt = now;
    localStorage.setItem(sessionKey, JSON.stringify(session));

    void client
      .POST('/v1/web-analytics/events', {
        keepalive: true,
        credentials: 'omit',
        body: {
          ...action,
          event_id: crypto.randomUUID(),
          browser_id: browser.id,
          session_id: session.id,
          source: session.source,
          campaign: session.campaign,
        },
      })
      .catch(() => undefined);
  } catch {
    // Аналитика не прерывает работу сайта, если хранилище недоступно.
  }
}
