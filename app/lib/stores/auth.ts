import { atom } from 'nanostores';
import { desktopStore, isDesktopClient } from '~/lib/desktop/codex-client';

export interface ClientUser {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  creditBalance: number;
  isActive: boolean;
  createdAt: string;
}

export interface ClientSubscription {
  id: string;
  planSlug: string;
  planNameFa: string;
  status: string;
  expiresAt: string;
}

export interface ClientPlatformPolicy {
  databaseConfigured: boolean;
  billingMode: 'credits' | 'open';
  billingEnforced: boolean;
  authenticated: boolean;
  isAdmin: boolean;
  clientType: 'web' | 'desktop';
  canUsePersonalApiKeys: boolean;
  creditsExempt: boolean;
}

export interface AuthClientState {
  initialized: boolean;
  loading: boolean;
  authenticated: boolean;
  user: ClientUser | null;
  subscription: ClientSubscription | null;
  policy: ClientPlatformPolicy;
}

const DEFAULT_POLICY: ClientPlatformPolicy = {
  databaseConfigured: false,
  billingMode: 'open',
  billingEnforced: false,
  authenticated: false,
  isAdmin: false,
  clientType: 'web',
  canUsePersonalApiKeys: true,
  creditsExempt: true,
};

export const authStore = atom<AuthClientState>({
  initialized: false,
  loading: false,
  authenticated: false,
  user: null,
  subscription: null,
  policy: DEFAULT_POLICY,
});

let inFlightAuthPromise: Promise<AuthClientState> | null = null;

function isTestRuntime(): boolean {
  return Boolean(import.meta.env?.VITEST || import.meta.env?.MODE === 'test');
}

export function getClientHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const desktop = desktopStore.get();

  if (isDesktopClient()) {
    headers['X-CodeArt-Client'] = 'electron';
  }

  if (desktop.desktopToken) {
    headers.Authorization = `Bearer ${desktop.desktopToken}`;
  }

  return headers;
}

export function getApiBaseUrl(): string {
  const desktop = desktopStore.get();

  if (desktop.isDesktop && desktop.serverUrl) {
    return desktop.serverUrl.replace(/\/+$/, '');
  }

  return '';
}

export async function refreshAuthSession(force = false): Promise<AuthClientState> {
  if (typeof window === 'undefined' || typeof fetch !== 'function' || isTestRuntime()) {
    const current = authStore.get();

    if (!current.initialized) {
      const next = { ...current, initialized: true, loading: false };
      authStore.set(next);

      return next;
    }

    return current;
  }

  const current = authStore.get();

  if (current.initialized && !force) {
    return current;
  }

  if (inFlightAuthPromise && !force) {
    return inFlightAuthPromise;
  }

  authStore.set({ ...current, loading: true });

  inFlightAuthPromise = (async () => {
    try {
      const baseUrl = getApiBaseUrl();

      const response = await fetch(`${baseUrl}/api/auth/me`, {
        credentials: 'same-origin',
        headers: getClientHeaders(),
      });

      if (!response.ok) {
        const next: AuthClientState = {
          initialized: true,
          loading: false,
          authenticated: false,
          user: null,
          subscription: null,
          policy: DEFAULT_POLICY,
        };
        authStore.set(next);

        return next;
      }

      const data = (await response.json()) as {
        authenticated: boolean;
        user: ClientUser | null;
        subscription: ClientSubscription | null;
        policy?: ClientPlatformPolicy;
      };

      const next: AuthClientState = {
        initialized: true,
        loading: false,
        authenticated: Boolean(data.authenticated && data.user),
        user: data.user ?? null,
        subscription: data.subscription ?? null,
        policy: data.policy ?? DEFAULT_POLICY,
      };
      authStore.set(next);

      return next;
    } catch {
      const next: AuthClientState = {
        initialized: true,
        loading: false,
        authenticated: false,
        user: null,
        subscription: null,
        policy: DEFAULT_POLICY,
      };
      authStore.set(next);

      return next;
    } finally {
      inFlightAuthPromise = null;
    }
  })();

  return inFlightAuthPromise;
}

export async function ensureAuthSessionLoaded(): Promise<AuthClientState> {
  return refreshAuthSession(false);
}

export function isServerPersistenceActive(): boolean {
  const state = authStore.get();

  return Boolean(
    typeof window !== 'undefined' &&
    !isTestRuntime() &&
    state.initialized &&
    state.authenticated &&
    state.policy.databaseConfigured,
  );
}

export function clearClientAuthSession(): void {
  const prev = authStore.get();
  authStore.set({
    initialized: true,
    loading: false,
    authenticated: false,
    user: null,
    subscription: null,
    policy: {
      ...prev.policy,
      authenticated: false,
      isAdmin: false,
      canUsePersonalApiKeys: !prev.policy.billingEnforced,
      creditsExempt: !prev.policy.billingEnforced,
    },
  });
}
