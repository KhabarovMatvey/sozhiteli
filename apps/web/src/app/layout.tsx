import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

import { Header } from '@/components/header';
import { AuthProvider } from '@/lib/auth';

import './globals.css';
import './modern.css';

// Шрифт собирается в само приложение при сборке: внешних запросов из браузера нет.
const manrope = Manrope({ subsets: ['latin', 'cyrillic'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  title: 'Уживемся — соседи для совместной аренды',
  description: 'Найдите соседа для совместной аренды и заранее узнайте, совпадают ли ваши бытовые привычки',
  icons: { icon: { url: '/uzhivemsya-mark.svg', type: 'image/svg+xml', sizes: 'any' } },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Каждая страница рендерится по запросу: так Next.js может проставить
  // скриптам одноразовый nonce из Content-Security-Policy (src/proxy.ts).
  await connection();
  const design = (await cookies()).get('sozhiteli-design')?.value === 'classic' ? 'classic' : 'modern';

  return (
    <html lang="ru" className={manrope.variable} data-design={design} suppressHydrationWarning>
      <body>
        <AuthProvider>
          <Header design={design} />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
