'use client';

import { useUnreadNotifications } from '@sozhiteli/api-client/activity';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/api';
import { useIncomingCount } from '@/lib/incoming';
import { usePageVisible } from '@/lib/visibility';
import { disableWebPush } from '@/lib/web-push';
import { DesignSwitch } from './design-switch';

export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="Сожители — на главную">
      <span className="logo-mark" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M3 11.5 12 4l9 7.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="9" cy="15" r="2.6" fill="currentColor" />
          <circle cx="15" cy="15" r="2.6" fill="currentColor" />
        </svg>
      </span>
      сожители
    </Link>
  );
}

export function Header({ design }: { design: 'classic' | 'modern' }) {
  const auth = useAuth();
  const pathname = usePathname();
  const incoming = useIncomingCount();
  const api = useApi();
  const visible = usePageVisible();
  const unread = useUnreadNotifications(api.interaction, visible && auth.status === 'authenticated');

  const sections = [
    { href: '/candidates', label: 'Кандидаты' },
    { href: '/requests', label: 'Запросы', count: incoming },
    { href: '/chats', label: 'Чаты' },
    { href: '/notifications', label: 'Уведомления', count: unread },
    { href: '/profile', label: 'Моя анкета' },
    { href: '/contact', label: 'Контакт' },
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
                void disableWebPush(api.interaction)
                  .catch(() => {})
                  .then(auth.signOut);
              }}
            >
              Выйти
            </button>
          </>
        ) : (
          <>
            <span className="spacer" />
            {auth.status === 'anonymous' && (
              <button type="button" className="btn btn-primary" onClick={() => void auth.signIn()}>
                Войти
              </button>
            )}
          </>
        )}
        <DesignSwitch initial={design} />
      </div>
    </header>
  );
}
