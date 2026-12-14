'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { useWebAnalytics } from '@/lib/use-web-analytics';
import { analyticsPage } from '@/lib/web-analytics';

export function WebAnalyticsPage() {
  const path = usePathname();
  const { status, isAdmin } = useAuth();
  const previous = useRef<string>(null);
  const record = useWebAnalytics();

  useEffect(() => {
    if (status === 'loading' || isAdmin || path === previous.current) return;
    previous.current = path;
    const page = analyticsPage(path);
    if (page) record({ name: 'page_view', page });
  }, [path, status, isAdmin, record]);

  return null;
}
