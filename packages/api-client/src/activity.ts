import { useCallback, useEffect, useRef, useState } from 'react';

import { newRequestId, type ApiClients, type InteractionSchemas, type Problem } from './index';
import { networkProblem } from './presentation';

type Interaction = ApiClients['interaction'];
type Notification = InteractionSchemas['Notification'];
type Message = InteractionSchemas['ChatMessage'];
type ChatSummary = InteractionSchemas['ChatSummary'];

type ChatOutcome = InteractionSchemas['ChatOutcome'];
type ChatOutcomeResult = InteractionSchemas['ChatOutcomeResult'];

export function chatOutcomeLabel(result: ChatOutcomeResult): string | undefined {
  switch (result.status) {
    case 'agreed':
      return 'Договорились';
    case 'ended':
      return 'Не договорились';
    case 'pending':
      return result.my_decision === 'agreed'
        ? 'Ждём подтверждения собеседника'
        : 'Собеседник подтвердил. Подтвердите со своей стороны.';
  }
}

export function useChatOutcome(api: Interaction, requestId: string, active: boolean) {
  const [result, setResult] = useState<ChatOutcomeResult>();
  const [problem, setProblem] = useState<Problem>();
  const [saving, setSaving] = useState(false);
  const [searchClosed, setSearchClosed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const revision = useRef(0);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const params = { path: { request_id: requestId } };
    let loading = false;

    async function load() {
      if (loading || savingRef.current) return;
      loading = true;
      const started = revision.current;
      try {
        const { data, error } = await api.GET('/v1/chats/{request_id}/outcome', {
          params,
          signal: controller.signal,
        });
        if (controller.signal.aborted || started !== revision.current) return;
        if (data) setResult(data);
        setProblem(data ? undefined : (error ?? networkProblem));
      } catch {
        if (!controller.signal.aborted && started === revision.current) setProblem(networkProblem);
      } finally {
        loading = false;
      }
    }

    void load();
    const timer = setInterval(() => void load(), 5_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [api, requestId, active, attempt]);

  async function save(change: { decision?: ChatOutcome; archived?: boolean; close_search?: boolean }) {
    if (savingRef.current) return false;
    savingRef.current = true;
    revision.current++;
    setSaving(true);
    setProblem(undefined);
    try {
      const { data, error } = await api.PUT('/v1/chats/{request_id}/outcome', {
        params: { path: { request_id: requestId } },
        body: change,
      });
      if (!data) {
        setProblem(error ?? networkProblem);
        return false;
      }
      setResult(data);
      if (change.close_search) setSearchClosed(true);
      return true;
    } catch {
      setProblem(networkProblem);
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return { result, problem, saving, searchClosed, save, retry: () => setAttempt((value) => value + 1) };
}

export function useChatInbox(api: Interaction, active: boolean, archived = false) {
  const [items, setItems] = useState<ChatSummary[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [problem, setProblem] = useState<Problem>();
  const [loading, setLoading] = useState(true);
  const extended = useRef(false);
  const pending = useRef(false);
  const load = useCallback(
    async (next?: string, signal?: AbortSignal) => {
      if (pending.current) return;
      pending.current = true;
      try {
        const { data, error } = await api.GET('/v1/chats', {
          params: { query: { cursor: next, archived } },
          signal,
        });
        if (signal?.aborted) return;
        if (!data) {
          setProblem(error ?? networkProblem);
          return;
        }
        const ids = new Set(data.items.map((item) => item.request_id));
        setItems((current) =>
          next ? [...current.filter((item) => !ids.has(item.request_id)), ...data.items] : data.items,
        );
        setCursor(data.next_cursor);
        setProblem(undefined);
        extended.current = Boolean(next);
      } catch {
        if (!signal?.aborted) setProblem(networkProblem);
      } finally {
        pending.current = false;
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api, archived],
  );

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void load(undefined, controller.signal);
    const timer = setInterval(() => {
      if (!extended.current) void load(undefined, controller.signal);
    }, 10_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [active, load]);

  function reload(next?: string) {
    if (pending.current) return;
    setLoading(true);
    void load(next);
  }

  return { items, cursor, loading, problem, reload };
}

export const notificationLabels: Record<Notification['kind'], string> = {
  request_received: 'Новый запрос на знакомство',
  request_accepted: 'Ваш запрос приняли',
  request_declined: 'Ваш запрос отклонили',
  agreement_updated: 'Обновились договорённости',
  chat_message: 'Новое сообщение',
};

export function useActivityNames(api: ApiClients['matching'], ids: string[]) {
  const key = [...new Set(ids)].slice(-50).join(',');
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    api
      .POST('/v1/candidates/lookup', {
        body: { user_ids: key.split(',') },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted && data) {
          setNames((names) => ({
            ...names,
            ...Object.fromEntries(data.items.map((card) => [card.user_id, card.display_name])),
          }));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [api, key]);
  return names;
}

const unreadListeners = new Set<() => void>();
const activityDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
const messageTime = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short' });
const messageDayLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

export function formatActivityDate(iso: string) {
  return activityDate.format(new Date(iso));
}

function localDay(date: Date) {
  return [date.getFullYear(), date.getMonth(), date.getDate()].join('-');
}

export function presentChatMessages(items: readonly Message[]) {
  const now = new Date();
  const today = localDay(now);
  now.setDate(now.getDate() - 1);
  const yesterday = localDay(now);
  let previousDay: string | undefined;
  return items.map((message, index) => {
    const date = new Date(message.created_at);
    const day = localDay(date);
    const dayLabel =
      day === previousDay
        ? undefined
        : day === today
          ? 'Сегодня'
          : day === yesterday
            ? 'Вчера'
            : messageDayLabel.format(date);
    const grouped = day === previousDay && items[index - 1]?.sent_by_me === message.sent_by_me;
    previousDay = day;
    return { message, dayLabel, grouped, time: messageTime.format(date) };
  });
}

export function refreshUnreadNotifications() {
  unreadListeners.forEach((load) => load());
}

export function useUnreadNotifications(api: Interaction, active: boolean) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let loading = false;
    let queued = false;
    const load = async () => {
      if (loading) {
        queued = true;
        return;
      }
      loading = true;
      try {
        const { data } = await api.GET('/v1/notifications', {
          params: { query: { limit: 1 } },
          signal: controller.signal,
        });
        if (data && !controller.signal.aborted) setUnread(data.unread_count);
      } catch {
        // A temporary connection failure leaves the latest count visible.
      } finally {
        loading = false;
        if (queued && !controller.signal.aborted) {
          queued = false;
          void load();
        }
      }
    };
    void load();
    const timer = setInterval(load, 20_000);
    unreadListeners.add(load);
    return () => {
      controller.abort();
      clearInterval(timer);
      unreadListeners.delete(load);
    };
  }, [active, api]);
  return unread;
}

export function useNotifications(
  api: Interaction,
  active: boolean,
  dismissPush: (id: string) => Promise<void>,
) {
  const [items, setItems] = useState<Notification[]>([]);
  const [next, setNext] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<Problem>();
  const readIds = useRef(new Set<string>());

  const load = useCallback(
    async (before?: string, signal?: AbortSignal) => {
      try {
        const { data, error } = await api.GET('/v1/notifications', {
          params: { query: { before } },
          signal,
        });
        if (signal?.aborted) return;
        if (!data) {
          setProblem(error ?? networkProblem);
          return;
        }
        setItems((items) => {
          const page = data.items.filter((item) => !item.read && !readIds.current.has(item.id));
          return before ? [...items, ...page] : page;
        });
        setNext(data.next_cursor);
        setProblem(undefined);
      } catch {
        if (!signal?.aborted) setProblem(networkProblem);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [active, load]);

  function reload(before?: string) {
    if (loading) return;
    setLoading(true);
    void load(before);
  }

  async function markRead(id: string) {
    try {
      const { response, error } = await api.PUT('/v1/notifications/{notification_id}/read', {
        params: { path: { notification_id: id } },
      });
      if (!response.ok) {
        setProblem(error ?? networkProblem);
        return;
      }
      readIds.current.add(id);
      setItems((items) => items.filter((item) => item.id !== id));
      setProblem(undefined);
      refreshUnreadNotifications();
      void dismissPush(id).catch(() => {});
    } catch {
      setProblem(networkProblem);
    }
  }

  return { items, next, loading, problem, reload, markRead };
}

function mergeMessages(current: Message[], incoming: Message[]) {
  const byId = new Map(current.map((message) => [message.id, message]));
  incoming.forEach((message) => byId.set(message.id, message));
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function messageClientId() {
  const id = newRequestId();
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-a${id.slice(17, 20)}-${id.slice(20)}`;
}

function accessDenied(problem?: Problem) {
  return (
    problem?.status === 401 ||
    problem?.status === 404 ||
    problem?.code === 'blocked' ||
    problem?.code === 'not_accepted'
  );
}

export function useConversation(
  api: Interaction,
  requestId: string,
  active: boolean,
  dismissChatPush: (requestId: string, through: string) => Promise<void>,
) {
  const [items, setItems] = useState<Message[]>([]);
  const [counterpart, setCounterpart] = useState<string>();
  const [older, setOlder] = useState<string>();
  const [problem, setProblem] = useState<Problem>();
  const [sendProblem, setSendProblem] = useState<Problem>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const latest = useRef<string>(undefined);
  const pendingRead = useRef<string>(undefined);
  const reading = useRef<{ signal?: AbortSignal }>(undefined);
  const pending = useRef<{ text: string; id: string }>(undefined);
  const posting = useRef(false);

  const read = useCallback(
    async ({ before, signal }: { before?: string; signal?: AbortSignal } = {}) => {
      if (reading.current && !reading.current.signal?.aborted) return;
      const currentRead = { signal };
      reading.current = currentRead;
      try {
        const after = before ? undefined : latest.current;
        const { data, error } = await api.GET('/v1/contact-requests/{request_id}/messages', {
          params: { path: { request_id: requestId }, query: { before, after, limit: 50 } },
          signal,
        });
        if (signal?.aborted) return;
        if (!data) {
          setProblem(error ?? networkProblem);
          return;
        }
        if (!after) setOlder(data.next_cursor);
        if (!before && data.items.length > 0) {
          latest.current = (after ? data.items.at(-1) : data.items[0])?.id;
        }
        setCounterpart(data.counterpart_id);
        if (data.items.length > 0) setItems((current) => mergeMessages(current, data.items));
        setProblem(undefined);
        setSendProblem((current) => (accessDenied(current) ? undefined : current));
        if (!before && active) {
          pendingRead.current = data.read_through ?? pendingRead.current;
          const through = pendingRead.current;
          if (through) {
            const result = await api
              .PUT('/v1/chats/{request_id}/read', {
                params: { path: { request_id: requestId } },
                body: { through },
                signal,
              })
              .catch(() => undefined);
            if (result?.response.ok) {
              if (pendingRead.current === through) pendingRead.current = undefined;
              refreshUnreadNotifications();
              void dismissChatPush(requestId, through).catch(() => {});
            }
          }
        }
      } catch {
        if (!signal?.aborted) setProblem(networkProblem);
      } finally {
        if (reading.current === currentRead) reading.current = undefined;
      }
    },
    [active, api, dismissChatPush, requestId],
  );

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const poll = () => void read({ signal: controller.signal });
    poll();
    const timer = setInterval(poll, 5_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [active, read]);

  async function loadOlder() {
    if (!older) return;
    setLoadingOlder(true);
    await read({ before: older });
    setLoadingOlder(false);
  }

  async function send(draft: string) {
    const text = draft.trim();
    if (!text || posting.current) return false;
    if (pending.current?.text !== text) pending.current = { text, id: messageClientId() };
    posting.current = true;
    setSending(true);
    setSendProblem(undefined);
    try {
      const { data, error } = await api.POST('/v1/contact-requests/{request_id}/messages', {
        params: { path: { request_id: requestId } },
        body: { text, client_id: pending.current.id },
      });
      if (!data) {
        setSendProblem(error ?? networkProblem);
        return false;
      }
      pending.current = undefined;
      setItems((current) => mergeMessages(current, [data]));
      void read();
      return true;
    } catch {
      setSendProblem(networkProblem);
      return false;
    } finally {
      posting.current = false;
      setSending(false);
    }
  }

  const unavailable = accessDenied(problem) || accessDenied(sendProblem);
  return {
    items: unavailable ? [] : items,
    counterpart,
    problem,
    sendProblem,
    loadingOlder,
    older,
    unavailable,
    sending,
    retry: read,
    loadOlder,
    send,
  };
}
