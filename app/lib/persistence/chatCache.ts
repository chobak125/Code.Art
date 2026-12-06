import { getMessages, getSnapshot } from './db';
import type { Snapshot } from './types';
import { isServerPersistenceActive } from '~/lib/stores/auth';

type ChatHistoryItem = Awaited<ReturnType<typeof getMessages>>;

const SERVER_CACHE_KEY = {};
const messageCache = new Map<string, WeakMap<object, Promise<ChatHistoryItem>>>();
const snapshotCache = new Map<string, WeakMap<object, Promise<Snapshot | undefined>>>();

/**
 * Prefetch chat messages and snapshot from IndexedDB (or active server persistence) on hover.
 * This primes the in-memory cache before the user clicks to switch chats.
 */
export function prefetchChat(database: IDBDatabase | undefined, id: string, recordId?: string) {
  if ((!database && !isServerPersistenceActive()) || !id) {
    return;
  }

  const dbKey = (database ?? SERVER_CACHE_KEY) as IDBDatabase;
  const messages = getCachedMessages(dbKey, id);

  if (recordId) {
    void getCachedSnapshot(dbKey, recordId).catch(() => undefined);
    void messages.catch(() => undefined);

    return;
  }

  void messages
    .then((chat) => {
      return chat && getCachedSnapshot(dbKey, chat.id);
    })
    .catch(() => undefined);
}

/**
 * Get messages, using the cached promise if available from prefetch.
 */
export async function getCachedMessages(database: IDBDatabase, id: string): Promise<ChatHistoryItem> {
  return readCached(messageCache, database ?? (SERVER_CACHE_KEY as unknown as IDBDatabase), id, getMessages);
}

/**
 * Get snapshot, using the cached promise if available from prefetch.
 */
export async function getCachedSnapshot(database: IDBDatabase, id: string): Promise<Snapshot | undefined> {
  return readCached(snapshotCache, database ?? (SERVER_CACHE_KEY as unknown as IDBDatabase), id, getSnapshot);
}

function readCached<T>(
  cache: Map<string, WeakMap<object, Promise<T>>>,
  database: IDBDatabase,
  id: string,
  read: (database: IDBDatabase, id: string) => Promise<T>,
): Promise<T> {
  const scopeKey = (database ?? SERVER_CACHE_KEY) as unknown as object;

  let byDatabase = cache.get(id);

  if (!byDatabase) {
    byDatabase = new WeakMap();
    cache.set(id, byDatabase);
  }

  const cached = byDatabase.get(scopeKey);

  if (cached) {
    return cached;
  }

  const promise = read(database, id);
  const entries = byDatabase;
  entries.set(scopeKey, promise);
  void promise.catch(() => entries.delete(scopeKey));

  return promise;
}

/**
 * Invalidate cache entry when chat or snapshot is saved/updated.
 */
export function invalidateChatCache(id?: string) {
  if (id) {
    messageCache.delete(id);
    snapshotCache.delete(id);
  } else {
    messageCache.clear();
    snapshotCache.clear();
  }
}
