import { useEffect } from 'react';

interface BackgroundRefreshOptions {
  /** Minimum time between two background refreshes. */
  minIntervalMs?: number;

  /** Refresh only when the document becomes visible again. */
  refreshOnVisibilityChange?: boolean;

  /** Refresh when the browser window receives focus. */
  refreshOnFocus?: boolean;
}

/**
 * Runs lightweight synchronization without navigating or reloading the page.
 *
 * Browsers may suspend a background tab, so this is intentionally best-effort:
 * it refreshes application data after the tab becomes active again while
 * preserving the current React/URL state.
 */
export function useBackgroundRefresh(
  refresh: () => void | Promise<unknown>,
  { minIntervalMs = 30_000, refreshOnVisibilityChange = true, refreshOnFocus = true }: BackgroundRefreshOptions = {},
) {
  useEffect(() => {
    let lastRefreshAt = 0;

    const runRefresh = () => {
      const now = Date.now();

      if (now - lastRefreshAt < minIntervalMs) {
        return;
      }

      lastRefreshAt = now;
      void refresh();
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        runRefresh();
      }
    };

    if (refreshOnVisibilityChange) {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    if (refreshOnFocus) {
      window.addEventListener('focus', runRefresh);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', runRefresh);
    };
  }, [minIntervalMs, refresh, refreshOnFocus, refreshOnVisibilityChange]);
}
