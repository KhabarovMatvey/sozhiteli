'use client';

import { useCallback } from 'react';
import { useAuth } from './auth';
import { recordWebAnalytics, type AnalyticsAction } from './web-analytics';

export function useWebAnalytics() {
  const { isAdmin } = useAuth();
  return useCallback(
    (action: AnalyticsAction) => {
      if (!isAdmin) recordWebAnalytics(action);
    },
    [isAdmin],
  );
}
