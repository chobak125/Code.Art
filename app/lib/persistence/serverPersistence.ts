import type { UIMessage } from 'ai';
import type { IChatMetadata } from './db';
import type { Snapshot } from './types';
import type { ChatHistoryItem } from './useChatHistory';
import { activeProjectId } from '~/lib/stores/project';

export interface ServerProject {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  active_chat_id: string | null;
  created_at: string;
  updated_at: string;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message || `خطا در ارتباط با سرور (${response.status})`);
  }

  return response.json() as Promise<T>;
}

export async function serverGetAllChats(): Promise<ChatHistoryItem[]> {
  const data = await fetchJson<{ chats: ChatHistoryItem[] }>('/api/chats');

  return data.chats || [];
}

export async function serverGetChatWithSnapshot(
  mixedId: string,
): Promise<(ChatHistoryItem & { snapshot?: Snapshot }) | null> {
  const response = await fetch(`/api/chats/${encodeURIComponent(mixedId)}`, {
    credentials: 'same-origin',
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message || `خطا در بارگذاری گفتگو (${response.status})`);
  }

  const data = (await response.json()) as { chat?: ChatHistoryItem & { snapshot?: Snapshot } };

  return data.chat ?? null;
}

export async function serverSetMessages(
  id: string,
  messages: UIMessage[],
  urlId?: string,
  description?: string,
  timestamp?: string,
  metadata?: IChatMetadata,
): Promise<void> {
  await fetchJson('/api/chats', {
    method: 'POST',
    body: JSON.stringify({
      mode: 'upsert',
      id,
      messages,
      urlId,
      description,
      timestamp,
      metadata,
    }),
  });
}

export async function serverCreateChatWithNextId(
  messages: UIMessage[],
  urlId?: string,
  description?: string,
  metadata?: IChatMetadata,
  ensureUrlId = false,
  projectId?: string | null,
): Promise<{ id: string; urlId?: string }> {
  const effectiveProjectId = projectId !== undefined ? projectId : activeProjectId.get();

  return fetchJson<{ id: string; urlId?: string }>('/api/chats', {
    method: 'POST',
    body: JSON.stringify({
      mode: 'create',
      messages,
      urlId,
      description,
      metadata,
      ensureUrlId,
      ...(effectiveProjectId ? { projectId: effectiveProjectId } : {}),
    }),
  });
}

export async function serverDeleteChat(id: string): Promise<void> {
  await fetchJson(`/api/chats/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function serverForkChat(chatId: string, messageId: string): Promise<string> {
  const result = await fetchJson<{ id: string; urlId?: string }>(`/api/chats/${encodeURIComponent(chatId)}`, {
    method: 'POST',
    body: JSON.stringify({
      action: 'fork',
      messageId,
    }),
  });

  return result.urlId || result.id;
}

export async function serverGetArchivedSnapshot(chatId: string, messageIds: string[]): Promise<Snapshot | undefined> {
  if (!messageIds.length) {
    return undefined;
  }

  try {
    const result = await fetchJson<{ snapshot?: Snapshot | null }>(`/api/chats/${encodeURIComponent(chatId)}`, {
      method: 'POST',
      body: JSON.stringify({
        action: 'archived-snapshot',
        messageIds,
      }),
    });

    return result.snapshot ?? undefined;
  } catch {
    return undefined;
  }
}

export async function serverDuplicateChat(id: string): Promise<string> {
  const result = await fetchJson<{ id: string; urlId?: string }>(`/api/chats/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: JSON.stringify({
      action: 'duplicate',
    }),
  });

  return result.urlId || result.id;
}

export async function serverUpdateChatDescription(id: string, description: string): Promise<void> {
  await fetchJson(`/api/chats/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ description }),
  });
}

export async function serverSetSnapshot(chatId: string, snapshot: Snapshot): Promise<void> {
  await fetchJson(`/api/chats/${encodeURIComponent(chatId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ snapshot }),
  });
}

export async function syncLocalIndexedDbChatsToServer(db: IDBDatabase): Promise<number> {
  const localChats = await new Promise<ChatHistoryItem[]>((resolve, reject) => {
    const tx = db.transaction('chats', 'readonly');
    const req = tx.objectStore('chats').getAll();
    req.onsuccess = () => resolve((req.result as ChatHistoryItem[]) || []);
    req.onerror = () => reject(req.error);
  });

  if (localChats.length === 0) {
    return 0;
  }

  let synced = 0;

  for (const chat of localChats) {
    if (!chat.messages || chat.messages.length === 0) {
      continue;
    }

    const created = await serverCreateChatWithNextId(chat.messages, chat.urlId, chat.description, chat.metadata, true);

    const localSnapshot = await new Promise<Snapshot | undefined>((resolve) => {
      try {
        const tx = db.transaction('snapshots', 'readonly');
        const req = tx.objectStore('snapshots').get(chat.id);
        req.onsuccess = () => resolve(req.result?.snapshot as Snapshot | undefined);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });

    if (localSnapshot) {
      await serverSetSnapshot(created.id, localSnapshot).catch(() => undefined);
    }

    synced++;
  }

  return synced;
}

export async function serverListProjects(): Promise<ServerProject[]> {
  const data = await fetchJson<{ projects: ServerProject[] }>('/api/projects');

  return data.projects || [];
}

export async function serverCreateProject(name: string, description?: string): Promise<ServerProject> {
  const data = await fetchJson<{ project: ServerProject }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ name, ...(description ? { description } : {}) }),
  });

  return data.project;
}

export async function serverDeleteProject(projectId: string): Promise<void> {
  await fetchJson(`/api/projects?id=${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
}

export async function serverAssignChatProject(chatId: string, projectId: string | null): Promise<void> {
  await fetchJson(`/api/chats/${encodeURIComponent(chatId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ projectId }),
  });
}
