'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { getUserManager, VERIFY_EMAIL_ACTION } from '@/lib/auth';

/** Точка возврата от OIDC-провайдера. */
export default function AuthCallbackPage() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  // В режиме разработки React вызывает эффекты дважды, а код авторизации одноразовый.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    getUserManager()
      .signinRedirectCallback()
      .then(
        (user) => router.replace(user.state === VERIFY_EMAIL_ACTION ? '/settings' : '/'),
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
