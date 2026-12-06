import type { FileSystemTree } from '@webcontainer/api';
import { generateId, type UIMessage } from 'ai';
import { atom } from 'nanostores';
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useLoaderData, useNavigate, useParams, useSearchParams, type NavigateFunction } from 'react-router';
import { toast } from 'react-toastify';
import { getCachedMessages, getCachedSnapshot, invalidateChatCache } from './chatCache';
import { createChatSaveQueue } from './chatSaveQueue';
import {
  getArchivedSnapshot,
  getMessagesByIdRaw,
  getMessagesByUrlIdRaw,
  openDatabase,
  setMessages,
  duplicateChat,
  createChatFromMessages,
  createChatWithNextId,
  setSnapshot,
  type IChatMetadata,
} from './db';
import { createMessage, getMessageAnnotations, getMessageText, hasMessageFlag, type AnyPart } from './messageMigration';
import type { Snapshot } from './types';
import { syncServerWorkspaceToEditor } from '~/lib/desktop/codex-client';
import { isServerPersistenceActive } from '~/lib/stores/auth';
import type { FileMap } from '~/lib/stores/files';
import { logStore } from '~/lib/stores/logs'; // Import logStore
import { workbenchStore } from '~/lib/stores/workbench';
import { webcontainer, webcontainerContext } from '~/lib/webcontainer';
import { markWorkspaceUsed } from '~/lib/webcontainer/workspace-usage';
import type { ContextAnnotation } from '~/types/context';
import { WORK_DIR } from '~/utils/constants';
import { detectProjectCommands, type ProjectCommands } from '~/utils/projectCommands';

async function syncWorkspaceRuntime(workspaceId: string): Promise<void> {
  const isVitest =
    (typeof process !== 'undefined' && Boolean(process.env?.VITEST)) ||
    (typeof globalThis !== 'undefined' && '__vitest_worker__' in globalThis);

  if (webcontainerContext?.mode !== 'docker' && isVitest) {
    return;
  }

  if (webcontainerContext?.mode === 'webcontainer') {
    return;
  }

  try {
    const wc = (await webcontainer) as unknown as {
      mode?: string;
      setWorkspaceId?: (id: string) => Promise<void>;
    };

    if (wc?.mode === 'docker' && typeof wc.setWorkspaceId === 'function') {
      await wc.setWorkspaceId(workspaceId);
    }
  } catch (error) {
    logStore.logError('Failed to sync runtime workspace', error);
  }
}

export interface ChatHistoryItem {
  id: string;
  urlId?: string;
  description?: string;
  messages: UIMessage[];
  timestamp: string;
  metadata?: IChatMetadata;
  projectId?: string | null;
}

export type ChatHistoryEntry = Pick<ChatHistoryItem, 'id' | 'timestamp' | 'projectId'> & {
  urlId: string;
  description: string;
};

export function getChatHistoryTitle({ description, messages }: Pick<ChatHistoryItem, 'description' | 'messages'>) {
  if (description?.trim()) {
    return description;
  }

  const firstTextPart = messages?.[0]?.parts?.find((part) => part.type === 'text') as { text?: string } | undefined;

  return firstTextPart?.text?.trim().slice(0, 120) || 'گفتگوی جدید';
}

const persistenceEnabled = !import.meta.env.VITE_DISABLE_PERSISTENCE;

export const db = persistenceEnabled ? await openDatabase() : undefined;

export const chatId = atom<string | undefined>(undefined);
export const description = atom<string | undefined>(undefined);
export const chatMetadata = atom<IChatMetadata | undefined>(undefined);
export { activeProjectId } from '~/lib/stores/project';

let filesystemTransitionQueue: Promise<void> = Promise.resolve();

function serializeFilesystemTransition<T>(operation: () => Promise<T>): Promise<T> {
  const transition = filesystemTransitionQueue.then(operation, operation);
  filesystemTransitionQueue = transition.then(
    () => undefined,
    () => undefined,
  );

  return transition;
}

export function extractFallbackChatDescription(messages: UIMessage[]): string | undefined {
  if (!Array.isArray(messages)) {
    return undefined;
  }

  const firstUser = messages.find((m) => m.role === 'user' && !hasMessageFlag(m, 'hidden'));

  if (!firstUser) {
    return undefined;
  }

  const raw = getMessageText(firstUser)
    .replace(/^\[Model:[^\]]*\]\s*/i, '')
    .replace(/^\[Provider:[^\]]*\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!raw) {
    return undefined;
  }

  return raw.length > 64 ? `${raw.slice(0, 61)}...` : raw;
}

export function useChatHistory({ loadHistory = true }: { loadHistory?: boolean } = {}) {
  const navigate = useNavigate();
  const { id: paramId } = useParams<{ id?: string }>();
  const loaderData = useLoaderData<{ id?: string }>() as { id?: string } | undefined;
  const mixedId = paramId ?? loaderData?.id;
  const [searchParams] = useSearchParams();
  const requestedRewindId = searchParams.get('rewindTo');

  const [archivedMessages, setArchivedMessages] = useState<UIMessage[]>([]);
  const [initialMessages, setInitialMessages] = useState<UIMessage[]>([]);
  const [restoredProject, setRestoredProject] = useState<ProjectCommands>();
  const [ready, setReady] = useState<boolean>(false);
  const [urlId, setUrlId] = useState<string | undefined>();

  /*
   * Whether `initialMessages` belong to a different chat than the one that was
   * on screen. Consumers that keep their own per-chat state, such as the message
   * parser, need it to tell a switch apart from a re-read of the same chat.
   */
  const [chatChanged, setChatChanged] = useState(false);

  /*
   * The chat the messages, artifacts and files on screen belong to. Keyed on the
   * persisted record rather than on the route, because storeMessageHistory moves
   * a chat that is already on screen to /chat/<id> with history.replaceState,
   * which the router does pick up. That re-run is not a switch.
   */
  const loadedChatIdRef = useRef<string | undefined>(undefined);
  const loadedRewindIdRef = useRef<string | null>(null);
  const workbenchResetPendingRef = useRef(false);
  const loadGenerationRef = useRef(0);
  const routeHandoffChatIdRef = useRef<string | undefined>(undefined);
  const pendingChatCreationRef = useRef<Promise<{ id: string; urlId?: string }> | undefined>(undefined);
  const pendingChatNavigationRef = useRef<{ id: string; urlId?: string } | undefined>(undefined);
  const [messageHistoryQueue] = useState(createChatSaveQueue);
  const messageHistoryGenerationRef = useRef(0);
  const persistenceRouteRef = useRef(mixedId);
  const persistenceMountedRef = useRef(false);

  useLayoutEffect(() => {
    persistenceMountedRef.current = true;

    return () => {
      persistenceMountedRef.current = false;
      messageHistoryGenerationRef.current++;
      messageHistoryQueue.discardCheckpoint();
    };
  }, [messageHistoryQueue]);

  useLayoutEffect(() => {
    if (persistenceRouteRef.current !== mixedId) {
      persistenceRouteRef.current = mixedId;
      messageHistoryGenerationRef.current++;
      messageHistoryQueue.discardCheckpoint();
    }
  }, [mixedId, messageHistoryQueue]);

  useEffect(() => {
    let cleanup: () => void = () => undefined;

    /*
     * Export/duplicate consumers do not own the chat or its filesystem.
     * Only Chat loads history and manages workbench transitions.
     */
    if (!loadHistory) {
      setReady(true);

      return cleanup;
    }

    const generation = ++loadGenerationRef.current;
    const isCurrentLoad = () => loadGenerationRef.current === generation;

    cleanup = () => {
      if (isCurrentLoad()) {
        loadGenerationRef.current++;
      }
    };

    if (!db && !isServerPersistenceActive()) {
      setReady(true);

      if (persistenceEnabled) {
        const error = new Error('ذخیره‌سازی تاریخچه گفتگو در دسترس نیست');
        logStore.logError('Chat persistence initialization failed', error);
        toast.error('ذخیره‌سازی تاریخچه گفتگو در دسترس نیست');
      }

      return cleanup;
    }

    if (mixedId) {
      if (!routeHandoffChatIdRef.current) {
        setReady(false);
      }

      getCachedMessages(db as IDBDatabase, mixedId)
        .then(async (storedMessages) => {
          const snapshot = storedMessages ? await getCachedSnapshot(db as IDBDatabase, storedMessages.id) : undefined;

          return [storedMessages, snapshot] as const;
        })
        .then(async ([storedMessages, snapshot]) => {
          if (!isCurrentLoad()) {
            return;
          }

          if (storedMessages && storedMessages.messages.length > 0) {
            const rewindId = storedMessages.messages.some((m) => m.id === requestedRewindId) ? requestedRewindId : null;

            if (
              !rewindId &&
              !workbenchResetPendingRef.current &&
              routeHandoffChatIdRef.current === storedMessages.id &&
              loadedChatIdRef.current === storedMessages.id
            ) {
              /*
               * A new chat has just been persisted and its route is catching
               * up. Keep ChatImpl mounted and retain its completed live state.
               */
              routeHandoffChatIdRef.current = undefined;
              setChatChanged(false);
              setReady(true);

              return;
            }

            /*
             * Keyed on the persisted record and requested checkpoint rewind.
             * Navigating within the same chat via ?rewindTo= must reset the
             * workbench and restore the checkpoint files cleanly.
             */
            const replaceProject =
              loadedChatIdRef.current !== storedMessages.id ||
              loadedRewindIdRef.current !== rewindId ||
              workbenchResetPendingRef.current;

            if (replaceProject) {
              await serializeFilesystemTransition(async () => {
                if (isCurrentLoad()) {
                  workbenchResetPendingRef.current = true;
                  loadedChatIdRef.current = undefined;
                  await workbenchStore.resetWorkbench(isCurrentLoad);
                  await syncWorkspaceRuntime(storedMessages.id);

                  if (isCurrentLoad()) {
                    workbenchResetPendingRef.current = false;
                  }
                }
              });

              if (!isCurrentLoad()) {
                return;
              }
            }

            let validSnapshot: Snapshot = snapshot || { chatIndex: '', files: {} }; // Ensure snapshot is not undefined

            const endingIdx = rewindId
              ? storedMessages.messages.findIndex((m) => m.id === rewindId) + 1
              : storedMessages.messages.length;

            let snapshotIndex = storedMessages.messages.findIndex((m) => m.id === validSnapshot.chatIndex);

            if (rewindId && snapshotIndex >= endingIdx && db) {
              const checkpoint = await getArchivedSnapshot(
                db,
                storedMessages.id,
                storedMessages.messages.slice(0, endingIdx),
              );

              if (!isCurrentLoad()) {
                return;
              }

              if (checkpoint) {
                validSnapshot = checkpoint;
                snapshotIndex = storedMessages.messages.findIndex((m) => m.id === validSnapshot.chatIndex);
              }
            }

            const summary = validSnapshot.summary;

            let startingIdx = -1;

            if (snapshotIndex >= 0 && snapshotIndex < endingIdx) {
              startingIdx = snapshotIndex;
            }

            if (snapshotIndex > 0 && storedMessages.messages[snapshotIndex].id == rewindId) {
              startingIdx = -1;
            }

            let filteredMessages = storedMessages.messages.slice(startingIdx + 1, endingIdx);
            let archivedMessages: UIMessage[] = [];
            let restoredProject: ProjectCommands | undefined;

            if (startingIdx >= 0) {
              archivedMessages = storedMessages.messages.slice(0, startingIdx + 1);
            }

            if (startingIdx >= 0 && replaceProject) {
              await restoreSnapshot(validSnapshot, isCurrentLoad);

              if (!isCurrentLoad()) {
                return;
              }
            }

            if (startingIdx >= 0 && validSnapshot.preserveMessagesOnRestore) {
              archivedMessages = [];
              filteredMessages = storedMessages.messages.slice(0, endingIdx);
            } else if (startingIdx >= 0) {
              const restoredAssistantText =
                'CodeArt گفتگوی شما را از یک نقطه ذخیره (Snapshot) بازیابی کرد. برای مشاهده کل تاریخچه گفتگو می‌توانید به نسخه قبلی برگردید.';

              const restoredSummary = summary
                ? [
                    {
                      chatId: storedMessages.messages[snapshotIndex].id,
                      type: 'chatSummary',
                      summary,
                    } satisfies ContextAnnotation,
                  ]
                : [];

              /*
               * Both shapes written. `annotations` still carries the v4 sentinels
               * and the summary because the v4 readers have not moved yet;
               * metadata.flags and the data-chatSummary part are what v5 reads.
               */
              const restoredParts: AnyPart[] = [
                { type: 'text', text: restoredAssistantText },
                ...(summary
                  ? [
                      {
                        type: 'data-chatSummary',
                        data: {
                          chatId: storedMessages.messages[snapshotIndex].id,
                          summary,
                        },
                      },
                    ]
                  : []),
              ];

              filteredMessages = [
                createMessage({
                  id: generateId(),
                  role: 'user',
                  text: `Restore project from snapshot`,
                  flags: ['no-store', 'hidden'],
                }) as UIMessage,
                {
                  ...(createMessage({
                    id: storedMessages.messages[snapshotIndex].id,
                    role: 'assistant',
                    text: restoredAssistantText,
                    flags: ['no-store'],
                  }) as UIMessage),

                  /*
                   * v5 removed UIMessage.annotations, so the summary now travels
                   * as a data-chatSummary part (above) and the 'no-store' flag
                   * as metadata.flags (set by createMessage). The legacy
                   * `annotations` mirror is preserved so a downgrade still
                   * works, which is why this object literal is cast.
                   */
                  parts: restoredParts as unknown as UIMessage['parts'],
                  annotations: ['no-store', ...restoredSummary],
                } as unknown as UIMessage,

                ...filteredMessages,
              ];
            }

            if (startingIdx >= 0 && replaceProject) {
              // Existing import setup actions are already handled by the message parser.
              const hasSetupActions = filteredMessages.some(
                (message) =>
                  message.role === 'assistant' &&
                  /<boltAction\b[^>]*\btype\s*=\s*["']start["']/.test(getMessageText(message)),
              );

              if (!hasSetupActions) {
                const files = Object.entries(validSnapshot.files).flatMap(([filePath, file]) => {
                  const relativePath = filePath.startsWith(`${WORK_DIR}/`)
                    ? filePath.slice(WORK_DIR.length + 1)
                    : filePath;

                  return file?.type === 'file' && !relativePath.split('/').includes('node_modules')
                    ? [{ path: relativePath, content: file.content }]
                    : [];
                });

                const commands = await detectProjectCommands(files);

                if (commands.setupCommand || commands.startCommand) {
                  restoredProject = commands;
                }
              }
            }

            if (!isCurrentLoad()) {
              return;
            }

            loadedChatIdRef.current = storedMessages.id;
            loadedRewindIdRef.current = rewindId;
            setArchivedMessages(archivedMessages);
            setChatChanged(replaceProject);
            setRestoredProject(restoredProject);
            setInitialMessages(filteredMessages);

            setUrlId(storedMessages.urlId);
            description.set(storedMessages.description);
            chatId.set(storedMessages.id);
            chatMetadata.set(storedMessages.metadata);

            // Restore server disk workspace files (e.g., CodexCLI / Docker builds) asynchronously so chat mounts immediately
            void syncServerWorkspaceToEditor(storedMessages.id);
          } else {
            navigate('/', { replace: true });
          }

          setReady(true);
        })
        .catch(async (error) => {
          if (!isCurrentLoad()) {
            return;
          }

          console.error(error);

          logStore.logError('Failed to load chat messages or snapshot', error);
          toast.error('Failed to load chat: ' + (error instanceof Error ? error.message : 'Unknown error'));

          try {
            await serializeFilesystemTransition(async () => {
              if (isCurrentLoad()) {
                workbenchResetPendingRef.current = true;
                await workbenchStore.resetWorkbench(isCurrentLoad);

                if (isCurrentLoad()) {
                  workbenchResetPendingRef.current = false;
                }
              }
            });
          } catch (resetError) {
            logStore.logError('Failed to reset the workbench after a chat load error', resetError);
          }

          if (!isCurrentLoad()) {
            return;
          }

          loadedChatIdRef.current = undefined;
          routeHandoffChatIdRef.current = undefined;
          setInitialMessages([]);
          setArchivedMessages([]);
          setRestoredProject(undefined);
          setChatChanged(true);
          setUrlId(undefined);
          description.set(undefined);
          chatId.set(undefined);
          chatMetadata.set(undefined);
          setReady(true);
        });
    } else {
      /*
       * Persistence claims a chat before its first response finishes, while
       * navigation remains deferred on `/`. A home query refresh is still
       * that live chat and must not cancel its generation or clear its files.
       */
      if (pendingChatNavigationRef.current?.id === loadedChatIdRef.current && loadedChatIdRef.current) {
        setChatChanged(false);
        setReady(true);

        return cleanup;
      }

      // Clean reset when switching to a fresh chat (e.g., /)
      const leftChat = loadedChatIdRef.current !== undefined || workbenchResetPendingRef.current;

      if (leftChat) {
        workbenchResetPendingRef.current = true;
        loadedChatIdRef.current = undefined;
      }

      loadedRewindIdRef.current = null;

      setReady(false);

      void serializeFilesystemTransition(async () => {
        if (leftChat && isCurrentLoad()) {
          await workbenchStore.resetWorkbench(isCurrentLoad);
          await syncWorkspaceRuntime('default');
        }
      })
        .then(() => {
          if (isCurrentLoad()) {
            workbenchResetPendingRef.current = false;
            setReady(true);
          }
        })
        .catch((error) => {
          logStore.logError('Failed to empty the workbench', error);

          if (isCurrentLoad()) {
            setReady(true);
          }
        });

      setChatChanged(leftChat);
      setArchivedMessages([]);
      setInitialMessages([]);
      setRestoredProject(undefined);
      setUrlId(undefined);
      description.set(undefined);
      chatId.set(undefined);
      chatMetadata.set(undefined);
    }

    return cleanup;
  }, [loadHistory, mixedId, requestedRewindId, db, navigate, searchParams]);

  const takeSnapshot = useCallback(
    async (chatRecordId: string, chatIdx: string, files: FileMap, chatSummary?: string) => {
      if (!chatRecordId || (!db && !isServerPersistenceActive())) {
        return;
      }

      const snapshot: Snapshot = {
        chatIndex: chatIdx,
        files,
        summary: chatSummary,
      };

      // localStorage.setItem(`snapshot:${id}`, JSON.stringify(snapshot)); // Remove localStorage usage
      try {
        await setSnapshot(db as IDBDatabase, chatRecordId, snapshot);
      } catch (error) {
        console.error('Failed to save snapshot:', error);
        toast.error('Failed to save chat snapshot.');
        throw error;
      }
    },
    [db],
  );

  const restoreSnapshot = useCallback(async (snapshot?: Snapshot, isCurrentLoad: () => boolean = () => true) => {
    const validSnapshot = snapshot || { chatIndex: '', files: {} };
    const entries = Object.entries(validSnapshot.files ?? {});

    if (!entries.some(([, entry]) => entry)) {
      return;
    }

    await serializeFilesystemTransition(async () => {
      const container = await webcontainer;

      if (!isCurrentLoad()) {
        return;
      }

      const restoredFiles: FileMap = {};

      if (typeof container.mount === 'function') {
        const tree: FileSystemTree = Object.create(null);
        const workdirPrefix = `${container.workdir}/`;

        for (const [filePath, value] of entries) {
          if (!value) {
            continue;
          }

          const relativePath = filePath.startsWith(workdirPrefix)
            ? filePath.slice(workdirPrefix.length)
            : filePath.replace(/^\/+/, '');

          const segments = relativePath.split('/').filter((segment) => segment && segment !== '.');
          const name = segments.pop();

          if (!name) {
            continue;
          }

          if (name === '..' || segments.includes('..')) {
            throw new Error(`Invalid snapshot path: ${filePath}`);
          }

          let directory = tree;

          for (const segment of segments) {
            const entry = (directory[segment] ??= { directory: Object.create(null) });

            if (!('directory' in entry)) {
              throw new Error(`Invalid snapshot directory: ${filePath}`);
            }

            directory = entry.directory;
          }

          if (value.type === 'folder') {
            directory[name] ??= { directory: Object.create(null) };
          } else {
            directory[name] = {
              file: {
                contents: value.isBinary
                  ? Uint8Array.from(atob(value.content), (character) => character.charCodeAt(0))
                  : value.content,
              },
            };
          }

          restoredFiles[`${workdirPrefix}${[...segments, name].join('/')}`] = value;
        }

        // A single mount avoids one filesystem round trip per entry.
        markWorkspaceUsed(container);
        await container.mount(tree);

        if (isCurrentLoad()) {
          workbenchStore.files.set({ ...workbenchStore.files.get(), ...restoredFiles });
        }

        return;
      }

      const directories = new Set<string>();

      const getContainerPath = (filePath: string) => {
        const workdirPrefix = `${container.workdir}/`;

        if (filePath.startsWith(workdirPrefix)) {
          return filePath.slice(workdirPrefix.length);
        }

        /*
         * WebContainer filesystem methods resolve paths relative to the project
         * workdir; a leading slash would instead target the container root.
         */
        return filePath.replace(/^\/+/, '');
      };

      for (const [filePath, value] of entries) {
        if (value?.type === 'folder') {
          const relativePath = getContainerPath(filePath);
          await container.fs.mkdir(relativePath, { recursive: true });
          directories.add(relativePath);
          restoredFiles[`${container.workdir}/${relativePath}`] = value;

          if (!isCurrentLoad()) {
            return;
          }
        }
      }

      for (const [filePath, value] of entries) {
        if (value?.type === 'file') {
          const relativePath = getContainerPath(filePath);
          const parent = relativePath.slice(0, Math.max(0, relativePath.lastIndexOf('/')));

          if (parent && !directories.has(parent)) {
            await container.fs.mkdir(parent, { recursive: true });
            directories.add(parent);

            if (!isCurrentLoad()) {
              return;
            }
          }

          if (value.isBinary) {
            const binaryContent = Uint8Array.from(atob(value.content), (character) => character.charCodeAt(0));
            await container.fs.writeFile(relativePath, binaryContent);
          } else {
            await container.fs.writeFile(relativePath, value.content, { encoding: 'utf8' });
          }

          restoredFiles[`${container.workdir}/${relativePath}`] = value;

          if (!isCurrentLoad()) {
            return;
          }
        }
      }

      workbenchStore.files.set({ ...workbenchStore.files.get(), ...restoredFiles });
    });
  }, []);

  return {
    ready,
    openingSavedChat: Boolean(mixedId && !ready),
    initialMessages,
    archivedMessages,
    restoredProject,
    chatChanged,
    updateChatMestaData: async (metadata: IChatMetadata) => {
      const id = chatId.get();

      if (!db || !id) {
        return;
      }

      try {
        await setMessages(db, id, initialMessages, urlId, description.get(), undefined, metadata);
        chatMetadata.set(metadata);
      } catch (error) {
        toast.error('Failed to update chat metadata');
        console.error(error);
      }
    },
    storeMessageHistory: (messages: UIMessage[], isStreaming = false) => {
      if (!persistenceMountedRef.current || persistenceRouteRef.current !== mixedId) {
        return Promise.resolve();
      }

      const messageHistoryGeneration = messageHistoryGenerationRef.current;

      const persistMessageHistory = async () => {
        if (!db || messages.length === 0 || messageHistoryGeneration !== messageHistoryGenerationRef.current) {
          return;
        }

        const { firstArtifact } = workbenchStore;
        messages = messages.filter((m) => !hasMessageFlag(m, 'no-store'));

        if (messages.length === 0) {
          return;
        }

        let _urlId = urlId;

        if (!urlId && firstArtifact?.id) {
          _urlId = firstArtifact.id;
        }

        let chatSummary: string | undefined = undefined;

        const lastMessage = messages[messages.length - 1];

        if (lastMessage.role === 'assistant') {
          const chatSummaryAnnotation = getMessageAnnotations(lastMessage).find(
            (annotation) => annotation.type === 'chatSummary',
          );

          if (chatSummaryAnnotation) {
            chatSummary = chatSummaryAnnotation.summary as string;
          }
        }

        if (!description.get()) {
          const fallbackTitle = firstArtifact?.title || extractFallbackChatDescription(messages);

          if (fallbackTitle) {
            description.set(fallbackTitle);
          }
        }

        // Ensure chatId.get() is used here as well
        const creatingNewChat = initialMessages.length === 0 && !chatId.get();

        let createdChat: { id: string; urlId?: string } | undefined;
        let ownsChatCreation = false;

        if (creatingNewChat) {
          let creationPromise = pendingChatCreationRef.current;

          if (!creationPromise) {
            ownsChatCreation = true;
            creationPromise = createChatWithNextId(
              db,
              [...archivedMessages, ...messages],
              _urlId,
              description.get(),
              chatMetadata.get(),
              Boolean(_urlId || description.get()),
            );
            pendingChatCreationRef.current = creationPromise;
          }

          try {
            createdChat = await creationPromise;
          } finally {
            if (ownsChatCreation && pendingChatCreationRef.current === creationPromise) {
              pendingChatCreationRef.current = undefined;
            }
          }

          if (messageHistoryGeneration !== messageHistoryGenerationRef.current) {
            return;
          }

          _urlId = createdChat.urlId;

          if (ownsChatCreation) {
            const nextId = createdChat.id;
            _urlId = createdChat.urlId;

            chatId.set(nextId);

            /*
             * Claimed before navigating: the messages on screen already belong to
             * this chat, so the re-run that the new route triggers must not be read
             * as a switch away from it.
             */
            loadedChatIdRef.current = nextId;
            setUrlId(_urlId);

            pendingChatNavigationRef.current = { id: nextId, urlId: _urlId };
          }
        }

        // Ensure chatId.get() is used for the final setMessages call
        const finalChatId = createdChat?.id ?? chatId.get();

        if (!finalChatId) {
          console.error('Cannot save messages, chat ID is not set.');
          toast.error('Failed to save chat messages: Chat ID missing.');

          return;
        }

        if (!createdChat || !ownsChatCreation) {
          await setMessages(
            db,
            finalChatId,
            [...archivedMessages, ...messages],
            _urlId,
            description.get(),
            undefined,
            chatMetadata.get(),
          );
        }

        /*
         * The IndexedDB write may finish after a route change; invalidate its
         * cache as soon as it commits even when this job is now stale.
         */
        invalidateChatCache(finalChatId);

        if (urlId) {
          invalidateChatCache(urlId);
        }

        if (messageHistoryGeneration !== messageHistoryGenerationRef.current) {
          return;
        }

        if (!isStreaming) {
          /*
           * Final file actions and assistant tool calls must finish before the
           * snapshot is captured, otherwise a newer chat record can point at an
           * older or empty filesystem snapshot after reload.
           */
          await workbenchStore.waitForExecutionQueue();

          if (messageHistoryGeneration !== messageHistoryGenerationRef.current) {
            return;
          }

          await takeSnapshot(finalChatId, messages[messages.length - 1].id, workbenchStore.files.get(), chatSummary);
          invalidateChatCache(finalChatId);

          if (_urlId) {
            invalidateChatCache(_urlId);
          }
        }

        if (!isStreaming && pendingChatNavigationRef.current?.id === finalChatId) {
          const pendingNavigation = pendingChatNavigationRef.current;
          pendingChatNavigationRef.current = undefined;
          routeHandoffChatIdRef.current = pendingNavigation.id;
          navigateChat(pendingNavigation.urlId || pendingNavigation.id, navigate);
        }
      };

      return messageHistoryQueue.submit(persistMessageHistory, isStreaming);
    },
    duplicateCurrentChat: async (listItemId: string) => {
      if (!db || (!mixedId && !listItemId)) {
        return;
      }

      try {
        const newId = await duplicateChat(db, mixedId || listItemId);
        navigate(`/chat/${newId}`);
        toast.success('Chat duplicated successfully');
      } catch (error) {
        toast.error('Failed to duplicate chat');
        console.log(error);
      }
    },
    importChat: async (description: string, messages: UIMessage[], metadata?: IChatMetadata) => {
      if (!db) {
        return;
      }

      try {
        const newId = await createChatFromMessages(db, description, messages, metadata);
        navigate(`/chat/${newId}`);
        toast.success('Chat imported successfully');
      } catch (error) {
        if (error instanceof Error) {
          toast.error('Failed to import chat: ' + error.message);
        } else {
          toast.error('Failed to import chat');
        }
      }
    },
    exportChat: async (id = urlId ?? mixedId ?? chatId.get()) => {
      if (!db || !id) {
        return;
      }

      /*
       * Raw read on purpose: this is a backup, so it must reproduce the stored
       * record exactly rather than a migrated view of it.
       */
      const chat = (await getMessagesByIdRaw(db, id)) || (await getMessagesByUrlIdRaw(db, id));

      const chatData = {
        messages: chat.messages,
        description: chat.description,
        exportDate: new Date().toISOString(),
      };

      const blob = new Blob([JSON.stringify(chatData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chat-${new Date().toISOString()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
  };
}

function navigateChat(nextId: string, navigate: NavigateFunction) {
  const url = new URL(window.location.href);
  url.pathname = `/chat/${nextId}`;

  navigate(`${url.pathname}${url.search}${url.hash}`, { replace: true });
}
