'use client';

import { ADMIN_ROLE, hasRealmRole } from '@sozhiteli/api-client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { completeSignIn, VERIFY_EMAIL_ACTION } from '@/lib/auth';
import { recordWebAnalytics } from '@/lib/web-analytics';

/** Точка возврата от OIDC-провайдера. */
export default function AuthCallbackPage() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  // В режиме разработки React вызывает эффекты дважды, а код авторизации одноразовый.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    void completeSignIn().then(
      (user) => {
        if (user.state !== VERIFY_EMAIL_ACTION && !hasRealmRole(user.access_token, ADMIN_ROLE)) {
          recordWebAnalytics({ name: 'sign_in_success', page: 'home' });
        }
        router.replace(user.state === VERIFY_EMAIL_ACTION ? '/settings' : '/');
      },
      () => setFailed(true),
    );
  }, [router]);

  return (
    <main>
      {failed ? (
        <p>
          Не удалось завершить вход. <Link href="/">Вернуться на главную</Link> и попробовать снова.
        </p>
      ) : (
        <p>Завершаем вход…</p>
      )}
    </main>
  );
}
