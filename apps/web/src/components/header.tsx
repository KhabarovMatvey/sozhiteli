'use client';

import { useUnreadNotifications } from '@sozhiteli/api-client/activity';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/api';
import { useIncomingCount } from '@/lib/incoming';
import { usePageVisible } from '@/lib/visibility';
import { disableWebPush } from '@/lib/web-push';

export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="Уживемся — на главную">
      <span className="logo-mark" aria-hidden="true" />
      Уживемся
    </Link>
  );
}

export function Header() {
  const auth = useAuth();
  const pathname = usePathname();
  const incoming = useIncomingCount();
  const api = useApi();
  const visible = usePageVisible();
  const [signOutError, setSignOutError] = useState(false);
  const unread = useUnreadNotifications(api.interaction, visible && auth.status === 'authenticated');

  const sections = [
    { href: '/candidates', label: 'Кандидаты' },
    { href: '/requests', label: 'Запросы', count: incoming },
    { href: '/chats', label: 'Чаты' },
    { href: '/notifications', label: 'Уведомления', count: unread },
    { href: '/profile', label: 'Моя анкета' },
    { href: '/settings', label: 'Настройки' },
    ...(auth.isAdmin ? [{ href: '/admin', label: 'Администрирование' }] : []),
  ];

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Logo />
        {auth.status === 'authenticated' ? (
          <>
            <nav className="site-nav" aria-label="Разделы">
              {sections.map((s) => (
                <Link
                  key={s.href}
                  href={s.href}
                  aria-current={pathname.startsWith(s.href) ? 'page' : undefined}
                >
                  {s.label}
                  {s.count ? (
                    <span className="counter" aria-label={`новых: ${s.count}`}>
                      {s.count}
                    </span>
                  ) : null}
                </Link>
              ))}
            </nav>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setSignOutError(false);
                void disableWebPush(api.interaction)
                  .catch(() => {})
                  .then(auth.signOut)
                  .catch(() => setSignOutError(true));
              }}
            >
              Выйти
            </button>
            {signOutError && <span role="alert">Не удалось выйти. Попробуйте ещё раз.</span>}
          </>
        ) : (
          <>
            <span className="spacer" />
            {auth.status === 'anonymous' && (
              <button type="button" className="btn btn-ghost" onClick={() => void auth.signIn()}>
                Войти
              </button>
            )}
          </>
        )}
      </div>
    </header>
  );
}
