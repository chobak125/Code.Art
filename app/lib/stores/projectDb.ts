import { atom } from 'nanostores';

export interface ProjectDbClientSummary {
  id: string;
  workspaceId: string;
  dbName: string;
  dbUser: string;
  apiKey: string;
  status: 'active' | 'disabled';
  maskedDsn: string;
  containerDsn?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDbStoreState {
  workspaceId: string;
  configured: boolean;
  loading: boolean;
  database: ProjectDbClientSummary | null;
}

export const projectDbStore = atom<ProjectDbStoreState>({
  workspaceId: 'default',
  configured: true,
  loading: false,
  database: null,
});

export async function refreshProjectDbStatus(workspaceId?: string, reveal = false): Promise<ProjectDbStoreState> {
  const wsId = workspaceId || projectDbStore.get().workspaceId || 'default';
  projectDbStore.set({ ...projectDbStore.get(), workspaceId: wsId, loading: true });

  try {
    const res = await fetch(`/api/project-db?workspaceId=${encodeURIComponent(wsId)}${reveal ? '&reveal=1' : ''}`, {
      credentials: 'same-origin',
    });

    if (!res.ok) {
      const next: ProjectDbStoreState = {
        workspaceId: wsId,
        configured: res.status !== 503,
        loading: false,
        database: null,
      };
      projectDbStore.set(next);

      return next;
    }

    const data = (await res.json()) as {
      configured?: boolean;
      database?: ProjectDbClientSummary | null;
    };

    const next: ProjectDbStoreState = {
      workspaceId: wsId,
      configured: data.configured !== false,
      loading: false,
      database: data.database ?? null,
    };
    projectDbStore.set(next);

    return next;
  } catch {
    const next: ProjectDbStoreState = {
      ...projectDbStore.get(),
      workspaceId: wsId,
      loading: false,
    };
    projectDbStore.set(next);

    return next;
  }
}

export async function provisionProjectDb(workspaceId?: string): Promise<ProjectDbClientSummary> {
  const wsId = workspaceId || projectDbStore.get().workspaceId || 'default';

  const res = await fetch('/api/project-db', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId: wsId, action: 'provision' }),
  });

  const data = (await res.json()) as { ok?: boolean; database?: ProjectDbClientSummary; message?: string };

  if (!res.ok || !data.database) {
    throw new Error(data.message || 'راه‌اندازی دیتابیس داخلی ناموفق بود.');
  }

  projectDbStore.set({
    workspaceId: wsId,
    configured: true,
    loading: false,
    database: data.database,
  });

  return data.database;
}

export async function syncProjectDbEnv(workspaceId?: string): Promise<ProjectDbClientSummary> {
  const wsId = workspaceId || projectDbStore.get().workspaceId || 'default';

  const res = await fetch('/api/project-db', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId: wsId, action: 'sync-env' }),
  });

  const data = (await res.json()) as { ok?: boolean; database?: ProjectDbClientSummary; message?: string };

  if (!res.ok || !data.database) {
    throw new Error(data.message || 'همگام‌سازی فایل .env ناموفق بود.');
  }

  projectDbStore.set({
    workspaceId: wsId,
    configured: true,
    loading: false,
    database: data.database,
  });

  return data.database;
}

export async function deprovisionProjectDb(workspaceId?: string): Promise<void> {
  const wsId = workspaceId || projectDbStore.get().workspaceId || 'default';

  const res = await fetch('/api/project-db', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceId: wsId, action: 'deprovision' }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(data.message || 'حذف دیتابیس داخلی ناموفق بود.');
  }

  projectDbStore.set({
    workspaceId: wsId,
    configured: true,
    loading: false,
    database: null,
  });
}
