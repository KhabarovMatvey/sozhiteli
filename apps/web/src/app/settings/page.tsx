'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { RequireAuth } from '@/components/require-auth';
import { useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { disableWebPush, enableWebPush, supportsWebPush, webPushEnabled } from '@/lib/web-push';

function AccountSettings() {
  const { email, emailVerified, emailVerificationAvailable, verifyEmail } = useAuth();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const verified = emailVerified === true;

  async function confirmEmail() {
    setPending(true);
    setFailed(false);
    try {
      await verifyEmail();
    } catch {
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="account-settings-title">
      <div className="row">
        <h2 id="account-settings-title">Аккаунт</h2>
        <span className={`chip ${verified ? 'chip-good' : 'chip-mid'}`} role="status">
          {verified
            ? 'Почта подтверждена'
            : emailVerified === false
              ? 'Почта не подтверждена'
              : 'Статус почты недоступен'}
        </span>
      </div>
      {email && <p className="muted account-email">{email}</p>}
      {!verified && emailVerificationAvailable && (
        <div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending}
            onClick={() => void confirmEmail()}
          >
            {pending ? 'Открываем подтверждение…' : 'Подтвердить почту'}
          </button>
        </div>
      )}
      {!verified && !emailVerificationAvailable && (
        <p className="muted">Отправка писем для подтверждения пока недоступна.</p>
      )}
      {failed && (
        <p className="alert" role="alert">
          Не удалось открыть подтверждение почты. Попробуйте ещё раз.
        </p>
      )}
    </section>
  );
}

function PushSettings() {
  const api = useApi();
  const [key, setKey] = useState<string>();
  const [available, setAvailable] = useState<boolean>();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const supported = supportsWebPush();
      if (!supported) {
        setAvailable(false);
        return;
      }
      try {
        const [{ data }, current] = await Promise.all([
          api.interaction.GET('/v1/push/settings'),
          webPushEnabled(),
        ]);
        if (!cancelled) {
          setKey(data?.web_public_key);
          setEnabled(current);
          setAvailable(Boolean(data?.web_public_key));
        }
      } catch {
        if (!cancelled) setAvailable(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function toggle() {
    if (!key) return;
    setBusy(true);
    setError(undefined);
    try {
      if (enabled) await disableWebPush(api.interaction);
      else await enableWebPush(api.interaction, key);
      setEnabled(!enabled);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось изменить подписку.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack">
      <h2>Пуш-уведомления</h2>
      <p className="muted">Сообщения и запросы на знакомство, когда сайт закрыт.</p>
      {available === false && <p className="muted">Браузер или текущий адрес не позволяет включить пуши.</p>}
      {available && (
        <div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void toggle()}>
            {busy ? 'Подождите…' : enabled ? 'Отключить уведомления' : 'Включить уведомления'}
          </button>
        </div>
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export default function Settings() {
  return (
    <main className="page page-narrow">
      <RequireAuth>
        <div className="page-head">
          <h1>Настройки</h1>
        </div>
        <AccountSettings />
        <PushSettings />
        <div className="row mt-16">
          <Link className="btn" href="/contact">
            Внешний контакт
          </Link>
          <a className="btn" href="/downloads/sozhiteli-android.apk" download="uzhivemsya-android.apk">
            Скачать для Android
          </a>
        </div>
      </RequireAuth>
    </main>
  );
}
