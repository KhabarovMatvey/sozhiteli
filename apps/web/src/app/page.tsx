'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Loading } from '@/components/states';
import { useAuth } from '@/lib/auth';

const features = [
  {
    title: 'Условия аренды',
    text: 'В поиске учитываются город, бюджет, сроки заселения и пол соседа.',
  },
  {
    title: 'Привычки дома',
    text: 'Сравните ответы про уборку, гостей, шум, режим сна и курение.',
  },
  {
    title: 'Чат после согласия',
    text: 'Предложите знакомство. Как только кандидат примет запрос, вы сможете общаться в чате сервиса.',
  },
];

export default function HomePage() {
  const auth = useAuth();
  const router = useRouter();
  const [signIn, setSignIn] = useState<'idle' | 'pending' | 'error'>('idle');

  useEffect(() => {
    if (auth.status === 'authenticated') router.replace('/candidates');
  }, [auth.status, router]);

  async function startSignIn() {
    setSignIn('pending');
    try {
      await auth.signIn();
      setSignIn('idle');
    } catch {
      setSignIn('error');
    }
  }

  if (auth.status !== 'anonymous') {
    return (
      <main className="page">
        <Loading />
      </main>
    );
  }

  return (
    <main className="page">
      <section className="hero">
        <div className="stack">
          <h1>Найдите соседа для совместной аренды</h1>
          <p className="muted lead">
            Укажите бюджет и сроки переезда. По анкетам вы увидите, какие бытовые привычки совпадают и что
            стоит обсудить.
          </p>
          <div className="row">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={signIn === 'pending'}
              onClick={() => void startSignIn()}
            >
              {signIn === 'pending' ? 'Открываем вход…' : 'Найти соседа'}
            </button>
            <a
              className="btn btn-lg"
              href="/downloads/sozhiteli-android.apk"
              download="uzhivemsya-android.apk"
            >
              Скачать для Android
            </a>
          </div>
          {signIn === 'error' && (
            <p className="alert" role="alert">
              Не удалось открыть страницу входа. Попробуйте ещё раз.
            </p>
          )}
        </div>
        <aside className="profile-preview" aria-labelledby="sample-profile">
          <h2 id="sample-profile" className="small muted">
            Пример анкеты
          </h2>
          <p className="profile-preview-name">Алина, 24 года</p>
          <dl className="profile-preview-facts">
            <div>
              <dt>Район</dt>
              <dd>Центральный</dd>
            </div>
            <div>
              <dt>Бюджет на человека</dt>
              <dd>12 000–15 000 ₽ в месяц</dd>
            </div>
          </dl>
          <div className="profile-preview-match">
            <p>
              <strong>7 из 8</strong> ответов о привычках совпали
            </p>
            <p className="small muted">Стоит обсудить, как часто звать гостей.</p>
          </div>
        </aside>
      </section>

      <ul className="features" role="list">
        {features.map((f) => (
          <li key={f.title} className="feature">
            <h2>{f.title}</h2>
            <p className="muted">{f.text}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
