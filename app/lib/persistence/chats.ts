/**
 * Functions for managing chat data in IndexedDB
 */

import type { UIMessage } from 'ai';
import type { IChatMetadata } from './db'; // Import IChatMetadata
import { serverDeleteChat, serverGetAllChats, serverGetChatWithSnapshot, serverSetMessages } from './serverPersistence';
import type { SnapshotRecord } from './types';
import { ensureAuthSessionLoaded, isServerPersistenceActive } from '~/lib/stores/auth';

export interface Chat {
  id: string;
  description?: string;
  messages: UIMessage[];
  timestamp: string;
  urlId?: string;
  metadata?: IChatMetadata;
}

/**
 * Get all chats from the database
 * @param db The IndexedDB database instance
 * @returns A promise that resolves to an array of chats
 */
export async function getAllChats(db: IDBDatabase): Promise<Chat[]> {
  await ensureAuthSessionLoaded();

  if (isServerPersistenceActive()) {
    return (await serverGetAllChats()) as Chat[];
  }

  console.log(`getAllChats: Using database '${db.name}', version ${db.version}`);

  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction(['chats'], 'readonly');
      const store = transaction.objectStore('chats');
      const request = store.getAll();

      request.onsuccess = () => {
        const result = request.result || [];
        console.log(`getAllChats: Found ${result.length} chats in database '${db.name}'`);
        resolve(result);
      };

      request.onerror = () => {
        console.error(`getAllChats: Error querying database '${db.name}':`, request.error);
        reject(request.error);
      };
    } catch (err) {
      console.error(`getAllChats: Error creating transaction on database '${db.name}':`, err);
      reject(err);
    }
  });
}

/**
 * Get a chat by ID
 * @param db The IndexedDB database instance
 * @param id The ID of the chat to get
 * @returns A promise that resolves to the chat or null if not found
 */
export async function getChatById(db: IDBDatabase, id: string): Promise<Chat | null> {
  await ensureAuthSessionLoaded();

  if (isServerPersistenceActive()) {
    return (await serverGetChatWithSnapshot(id)) as Chat | null;
  }

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['chats'], 'readonly');
    const store = transaction.objectStore('chats');
    const request = store.get(id);

    request.onsuccess = () => {
      resolve(request.result || null);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/**
 * Save a chat to the database
 * @param db The IndexedDB database instance
 * @param chat The chat to save
 * @returns A promise that resolves when the chat is saved
 */
export async function saveChat(db: IDBDatabase, chat: Chat): Promise<void> {
  await ensureAuthSessionLoaded();

  if (isServerPersistenceActive()) {
    await serverSetMessages(chat.id, chat.messages, chat.urlId, chat.description, chat.timestamp, chat.metadata);
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(['chats'], 'readwrite');
    const store = transaction.objectStore('chats');
    const request = store.put(chat);

    request.onsuccess = () => {
      resolve();
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/**
 * Delete a chat by ID
 * @param db The IndexedDB database instance
 * @param id The ID of the chat to delete
 * @returns A promise that resolves when the chat is deleted
 */
export async function deleteChat(db: IDBDatabase, id: string): Promise<void> {
  await ensureAuthSessionLoaded();

  if (isServerPersistenceActive()) {
    await serverDeleteChat(id);
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(['chats'], 'readwrite');
    const store = transaction.objectStore('chats');
    const request = store.delete(id);

    request.onsuccess = () => {
      resolve();
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/**
 * Delete all chats
 * @param db The IndexedDB database instance
 * @returns A promise that resolves when all chats are deleted
 */
export async function deleteAllChats(db: IDBDatabase): Promise<{ chats: Chat[]; snapshots: SnapshotRecord[] }> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['chats', 'snapshots'], 'readwrite');
    const chats = transaction.objectStore('chats');
    const snapshots = transaction.objectStore('snapshots');
    const previousChats = chats.getAll();
    const previousSnapshots = snapshots.getAll();

    chats.clear();
    snapshots.clear();

    transaction.oncomplete = () => resolve({ chats: previousChats.result, snapshots: previousSnapshots.result });
    transaction.onabort = () => reject(transaction.error ?? new Error('Chat deletion was aborted'));
  });
}
