import { useStore } from '@nanostores/react';
import { motion, type Variants } from 'framer-motion';
import { Activity, lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { HistoryItem } from './HistoryItem';
import { binDates } from './date-binning';
import { loadTranscript, transcriptModule } from '~/components/chat/load-transcript';

/*
 * Lazy-load the heavy ControlPanel (settings UI).  Most users don't open it on
 * every visit, so keeping it out of the critical-path bundle improves initial
 * load time.
 */
const LazyControlPanel = lazy(() =>
  import('~/components/@settings/core/ControlPanel').then((m) => ({ default: m.ControlPanel })),
);
const DocumentationPanel = lazy(() =>
  import('~/components/ui/DocumentationPanel').then((module) => ({ default: module.DocumentationPanel })),
);
import { Button } from '~/components/ui/Button';
import { Dialog, DialogButton, DialogDescription, DialogRoot, DialogTitle } from '~/components/ui/Dialog';
import { SettingsButton, HelpButton } from '~/components/ui/SettingsButton';
import { ThemeSwitch } from '~/components/ui/ThemeSwitch';
import { useSearchFilter } from '~/lib/hooks/useSearchFilter';
import { prefetchComponent } from '~/lib/performance/prefetch';
import {
  db,
  deleteById,
  getAllChatRecords,
  getChatHistoryTitle,
  invalidateChatCache,
  migrateChatMessages,
  chatId,
  type ChatHistoryEntry,
  useChatHistory,
} from '~/lib/persistence';
import {
  serverCreateProject,
  serverDeleteProject,
  serverListProjects,
  type ServerProject,
} from '~/lib/persistence/serverPersistence';
import { authStore, ensureAuthSessionLoaded, isServerPersistenceActive } from '~/lib/stores/auth';
import { DEFAULT_AVATAR, profileStore } from '~/lib/stores/profile';
import { activeProjectId } from '~/lib/stores/project';
import { classNames } from '~/utils/classNames';
import { cubicEasingFn } from '~/utils/easings';

const menuVariants = {
  closed: {
    opacity: 0,
    visibility: 'hidden',
    right: '-340px',
    transition: {
      duration: 0.2,
      ease: cubicEasingFn,
    },
  },
  open: {
    opacity: 1,
    visibility: 'initial',
    right: 0,
    transition: {
      duration: 0.2,
      ease: cubicEasingFn,
    },
  },
} satisfies Variants;

const chatSearchFields = ['description'] satisfies (keyof ChatHistoryEntry)[];

type DialogContent =
  { type: 'delete'; item: ChatHistoryEntry } | { type: 'bulkDelete'; items: ChatHistoryEntry[] } | null;

function CurrentDateTime() {
  const [dateTime, setDateTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setDateTime(new Date());
    }, 60000);

    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center gap-2 px-4 py-2 text-sm text-gray-600 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800/50">
      <div className="h-4 w-4 i-ph:clock opacity-80" />
      <div className="flex gap-2">
        <span>{dateTime.toLocaleDateString()}</span>
        <span>{dateTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </div>
  );
}

interface ChatHistoryListProps {
  items: ChatHistoryEntry[];
  activeChatId: string | undefined;
  selectionMode: boolean;
  selectedItems: string[];
  onToggleSelection: (id: string) => void;
  onDelete: (content: DialogContent) => void;
  onHistoryChange: () => void;
  onOpen: () => void;
}

const ChatHistoryList = memo(
  ({
    items,
    activeChatId,
    selectionMode,
    selectedItems,
    onToggleSelection,
    onDelete,
    onHistoryChange,
    onOpen,
  }: ChatHistoryListProps) => {
    const { duplicateCurrentChat, exportChat } = useChatHistory({ loadHistory: false });

    return binDates(items).map(({ category, items: categoryItems }) => (
      <div key={category} className="mt-2 first:mt-0 space-y-1">
        <div className="text-xs font-medium text-bolt-elements-textTertiary sticky top-0 z-1 bg-bolt-elements-background-depth-1 px-4 py-1">
          {category}
        </div>
        <div className="space-y-0.5 pr-1">
          {categoryItems.map((item) => (
            <HistoryItem
              key={item.id}
              item={item}
              activeChatId={activeChatId}
              exportChat={exportChat}
              onDelete={() => onDelete({ type: 'delete', item })}
              onOpen={onOpen}
              onDuplicate={async () => {
                await duplicateCurrentChat(item.id);
                onHistoryChange();
              }}
              selectionMode={selectionMode}
              isSelected={selectedItems.includes(item.id)}
              onToggleSelection={onToggleSelection}
            />
          ))}
        </div>
      </div>
    ));
  },
);

export const Menu = () => {
  const activeChatId = useStore(chatId);
  const menuRef = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<ChatHistoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [dialogContent, setDialogContent] = useState<DialogContent>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDocumentationOpen, setIsDocumentationOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<string | undefined>(undefined);
  const profile = useStore(profileStore);
  const auth = useStore(authStore);
  const selectedProjectId = useStore(activeProjectId);
  const [projects, setProjects] = useState<ServerProject[]>([]);
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const closeSidebar = useCallback(() => setOpen(false), []);

  const { filteredItems: filteredList, handleSearchChange } = useSearchFilter({
    items: list,
    searchFields: chatSearchFields,
  });

  const visibleChats = selectedProjectId
    ? filteredList.filter((item) => item.projectId === selectedProjectId)
    : filteredList;

  const loadEntries = useCallback(() => {
    ensureAuthSessionLoaded()
      .then(async () => {
        if (isServerPersistenceActive()) {
          serverListProjects()
            .then(setProjects)
            .catch(() => undefined);
        }

        if (db || isServerPersistenceActive()) {
          return getAllChatRecords(db as IDBDatabase)
            .then((records) =>
              records
                .filter((item) => Boolean(item.urlId || item.id))
                .map((item) => ({
                  id: item.id,
                  urlId: item.urlId || item.id,
                  timestamp: item.timestamp,
                  projectId: item.projectId,
                  description: item.description?.trim()
                    ? item.description
                    : getChatHistoryTitle(migrateChatMessages(item)) || 'گفتگوی بدون عنوان',
                })),
            )
            .then(setList);
        }

        return undefined;
      })
      .catch((error) => toast.error(error.message));
  }, []);

  const handleCreateProject = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();

      const trimmed = newProjectName.trim();

      if (!trimmed) {
        return;
      }

      try {
        const created = await serverCreateProject(trimmed);
        setProjects((prev) => [created, ...prev]);
        activeProjectId.set(created.id);
        setNewProjectName('');
        setIsCreatingProject(false);
        toast.success(`پروژه «${created.name}» ایجاد شد`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'ایجاد پروژه ناموفق بود');
      }
    },
    [newProjectName],
  );

  const handleDeleteSelectedProject = useCallback(async () => {
    if (!selectedProjectId) {
      return;
    }

    try {
      await serverDeleteProject(selectedProjectId);
      setProjects((prev) => prev.filter((p) => p.id !== selectedProjectId));
      activeProjectId.set(null);
      loadEntries();
      toast.success('پروژه حذف شد (گفتگوها در تاریخچه حفظ شدند)');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'حذف پروژه ناموفق بود');
    }
  }, [selectedProjectId, loadEntries]);

  const deleteChat = useCallback(
    async (id: string): Promise<void> => {
      await ensureAuthSessionLoaded();

      if (!db && !isServerPersistenceActive()) {
        throw new Error('پایگاه داده در دسترس نیست');
      }

      // Delete chat snapshot from localStorage
      try {
        const snapshotKey = `snapshot:${id}`;
        localStorage.removeItem(snapshotKey);
        console.log('Removed snapshot for chat:', id);
      } catch (snapshotError) {
        console.error(`Error deleting snapshot for chat ${id}:`, snapshotError);
      }

      // Delete the chat from the database
      await deleteById(db as IDBDatabase, id);
      invalidateChatCache();
      console.log('Successfully deleted chat:', id);
    },
    [db],
  );

  const deleteItem = useCallback(
    (event: React.UIEvent, item: ChatHistoryEntry) => {
      event.preventDefault();
      event.stopPropagation();

      // Log the delete operation to help debugging
      console.log('Attempting to delete chat:', { id: item.id, description: item.description });

      deleteChat(item.id)
        .then(() => {
          toast.success('گفتگو با موفقیت حذف شد', {
            position: 'bottom-left',
            autoClose: 3000,
          });

          // Always refresh the list
          loadEntries();

          if (chatId.get() === item.id) {
            // hard page navigation to clear the stores
            console.log('Navigating away from deleted chat');
            window.location.pathname = '/';
          }
        })
        .catch((error) => {
          console.error('Failed to delete chat:', error);
          toast.error('حذف گفتگو ناموفق بود', {
            position: 'bottom-left',
            autoClose: 3000,
          });

          // Still try to reload entries in case data has changed
          loadEntries();
        });
    },
    [loadEntries, deleteChat],
  );

  const deleteSelectedItems = useCallback(
    async (itemsToDeleteIds: string[]) => {
      if (!db || itemsToDeleteIds.length === 0) {
        console.log('Bulk delete skipped: No DB or no items to delete.');
        return;
      }

      console.log(`Starting bulk delete for ${itemsToDeleteIds.length} chats`, itemsToDeleteIds);

      let deletedCount = 0;

      const errors: string[] = [];
      const currentChatId = chatId.get();

      let shouldNavigate = false;

      // Process deletions sequentially using the shared deleteChat logic
      for (const id of itemsToDeleteIds) {
        try {
          await deleteChat(id);
          deletedCount++;

          if (id === currentChatId) {
            shouldNavigate = true;
          }
        } catch (error) {
          console.error(`Error deleting chat ${id}:`, error);
          errors.push(id);
        }
      }

      // Show appropriate toast message
      if (errors.length === 0) {
        toast.success(`${deletedCount} گفتگو با موفقیت حذف شد`);
      } else {
        toast.warning(`${deletedCount} از ${itemsToDeleteIds.length} گفتگو حذف شد. ${errors.length} مورد ناموفق بود.`, {
          autoClose: 5000,
        });
      }

      // Reload the list after all deletions
      await loadEntries();

      // Clear selection state
      setSelectedItems([]);
      setSelectionMode(false);

      // Navigate if needed
      if (shouldNavigate) {
        console.log('Navigating away from deleted chat');
        window.location.pathname = '/';
      }
    },
    [deleteChat, loadEntries, db],
  );

  const closeDialog = () => {
    setDialogContent(null);
  };

  const toggleSelectionMode = () => {
    setSelectionMode(!selectionMode);

    if (selectionMode) {
      // If turning selection mode OFF, clear selection
      setSelectedItems([]);
    }
  };

  const toggleItemSelection = useCallback((id: string) => {
    setSelectedItems((prev) => {
      const newSelectedItems = prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id];
      console.log('Selected items updated:', newSelectedItems);

      return newSelectedItems; // Return the new array
    });
  }, []); // No dependencies needed

  const handleBulkDeleteClick = useCallback(() => {
    if (selectedItems.length === 0) {
      toast.info('حداقل یک گفتگو را برای حذف انتخاب کنید');
      return;
    }

    const selectedChats = list.filter((item) => selectedItems.includes(item.id));

    if (selectedChats.length === 0) {
      toast.error('گفتگوهای انتخاب‌شده پیدا نشدند');
      return;
    }

    setDialogContent({ type: 'bulkDelete', items: selectedChats });
  }, [selectedItems, list]); // Keep list dependency

  const selectAll = useCallback(() => {
    const allFilteredIds = visibleChats.map((item) => item.id);
    setSelectedItems((prev) => {
      const allFilteredAreSelected = allFilteredIds.length > 0 && allFilteredIds.every((id) => prev.includes(id));

      if (allFilteredAreSelected) {
        // Deselect only the filtered items
        const newSelectedItems = prev.filter((id) => !allFilteredIds.includes(id));
        console.log('Deselecting all filtered items. New selection:', newSelectedItems);

        return newSelectedItems;
      } else {
        // Select all filtered items, adding them to any existing selections
        const newSelectedItems = [...new Set([...prev, ...allFilteredIds])];
        console.log('Selecting all filtered items. New selection:', newSelectedItems);

        return newSelectedItems;
      }
    });
  }, [visibleChats]); // Depends only on visibleChats

  useEffect(() => {
    if (open) {
      loadEntries();
    }
  }, [open, auth.authenticated, loadEntries]);

  useEffect(() => {
    if (open && list.length > 0 && !transcriptModule.get().component) {
      prefetchComponent(() => loadTranscript().catch(() => undefined));
    }
  }, [open, list.length]);

  // Exit selection mode when sidebar is closed
  useEffect(() => {
    if (!open && selectionMode) {
      /*
       * Don't clear selection state anymore when sidebar closes
       * This allows the selection to persist when reopening the sidebar
       */
      console.log('Sidebar closed, preserving selection state');
    }
  }, [open, selectionMode]);

  useEffect(() => {
    const enterThreshold = 20;
    const exitThreshold = 20;

    function onMouseMove(event: MouseEvent) {
      if (isSettingsOpen) {
        return;
      }

      if (window.innerWidth - event.pageX < enterThreshold) {
        setOpen(true);
      }

      if (menuRef.current && event.clientX < menuRef.current.getBoundingClientRect().left - exitThreshold) {
        setOpen(false);
      }
    }

    window.addEventListener('mousemove', onMouseMove);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, [isSettingsOpen]);

  useEffect(() => {
    const handleOpenGitHubSettings = () => {
      setSettingsInitialTab('github');
      setIsSettingsOpen(true);
      setOpen(false);
    };

    document.addEventListener('open-github-settings', handleOpenGitHubSettings);

    return () => {
      document.removeEventListener('open-github-settings', handleOpenGitHubSettings);
    };
  }, []);

  const handleSettingsClick = () => {
    setIsSettingsOpen(true);
    setOpen(false);
  };

  const handleSettingsClose = () => {
    setIsSettingsOpen(false);
    setSettingsInitialTab(undefined);
  };

  const setDialogContentWithLogging = useCallback((content: DialogContent) => {
    console.log('Setting dialog content:', content);
    setDialogContent(content);
  }, []);

  return (
    <>
      <motion.div
        ref={menuRef}
        initial="closed"
        animate={open ? 'open' : 'closed'}
        variants={menuVariants}
        style={{ width: '340px' }}
        className={classNames(
          'flex selection-accent flex-col side-menu fixed top-0 h-full rounded-l-2xl',
          'bg-bolt-elements-background-depth-1 border-l border-bolt-elements-borderColor',
          'shadow-sm text-sm',
          isSettingsOpen ? 'z-40' : 'z-sidebar',
        )}
      >
        <div className="h-12 flex items-center justify-between px-4 border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 rounded-tl-2xl">
          <div className="text-bolt-elements-textPrimary font-medium"></div>
          <div className="flex items-center gap-3">
            <HelpButton onClick={() => setIsDocumentationOpen(true)} />
            <span className="font-medium text-sm text-bolt-elements-textPrimary truncate">
              {auth.authenticated && auth.user ? auth.user.name : profile?.username || 'کاربر مهمان'}
            </span>
            <div className="flex items-center justify-center w-[32px] h-[32px] overflow-hidden bg-bolt-elements-background-depth-3 text-bolt-elements-textSecondary rounded-full shrink-0">
              <img
                src={profile?.avatar || DEFAULT_AVATAR}
                alt={(auth.authenticated && auth.user ? auth.user.name : profile?.username) || 'کاربر'}
                className="w-full h-full object-cover"
                loading="eager"
                decoding="sync"
              />
            </div>
          </div>
        </div>
        <CurrentDateTime />
        <div className="flex-1 flex flex-col h-full w-full overflow-hidden">
          <div className="p-4 space-y-3">
            <div className="flex gap-2">
              <a
                href="/"
                className="flex-1 flex gap-2 items-center bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-500/20 rounded-lg px-4 py-2 transition-colors"
              >
                <span className="inline-block i-ph:plus-circle h-4 w-4" />
                <span className="text-sm font-medium">گفتگوی جدید</span>
              </a>
              <button
                onClick={toggleSelectionMode}
                className={classNames(
                  'flex gap-1 items-center rounded-lg px-3 py-2 transition-colors',
                  selectionMode
                    ? 'bg-purple-600 dark:bg-purple-500 text-white border border-purple-700 dark:border-purple-600'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700',
                )}
                aria-label={selectionMode ? 'خروج از حالت انتخاب' : 'انتخاب چندتایی'}
              >
                <span className={selectionMode ? 'i-ph:x h-4 w-4' : 'i-ph:check-square h-4 w-4'} />
              </button>
            </div>
            <div className="relative w-full">
              <div className="absolute start-3 top-1/2 -translate-y-1/2">
                <span className="i-ph:magnifying-glass h-4 w-4 text-gray-400 dark:text-gray-500" />
              </div>
              <input
                className="w-full bg-bolt-elements-background-depth-2 relative ps-9 pe-3 py-2 rounded-lg focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive/50 text-sm text-bolt-elements-textPrimary placeholder-bolt-elements-textTertiary border border-bolt-elements-borderColor"
                type="search"
                placeholder="جستجو در گفتگوها..."
                onChange={handleSearchChange}
                aria-label="جستجو در گفتگوها"
              />
            </div>

            {auth.authenticated && auth.policy.databaseConfigured && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs text-bolt-elements-textSecondary">
                  <span className="font-medium">پروژه‌ها</span>
                  <button
                    type="button"
                    onClick={() => setIsCreatingProject((prev) => !prev)}
                    className="text-purple-500 hover:underline flex items-center gap-1"
                  >
                    <span className="i-ph:folder-plus w-3.5 h-3.5" />
                    <span>{isCreatingProject ? 'انصراف' : 'پروژه جدید'}</span>
                  </button>
                </div>

                {isCreatingProject && (
                  <form onSubmit={handleCreateProject} className="flex gap-1.5">
                    <input
                      type="text"
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="نام پروژه..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-bolt-elements-background-depth-2 border border-bolt-elements-borderColor text-xs text-bolt-elements-textPrimary focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-medium"
                    >
                      ساخت
                    </button>
                  </form>
                )}

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="فیلتر بر اساس پروژه"
                    value={selectedProjectId || ''}
                    onChange={(e) => activeProjectId.set(e.target.value || null)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-bolt-elements-background-depth-2 border border-bolt-elements-borderColor text-xs text-bolt-elements-textPrimary focus:outline-none"
                  >
                    <option value="">همه پروژه‌ها ({list.length})</option>
                    {projects.map((proj) => (
                      <option key={proj.id} value={proj.id}>
                        {proj.name}
                      </option>
                    ))}
                  </select>
                  {selectedProjectId && (
                    <button
                      type="button"
                      onClick={handleDeleteSelectedProject}
                      title="حذف پروژه انتخاب‌شده"
                      className="p-1.5 rounded-lg border border-bolt-elements-borderColor text-bolt-elements-textSecondary hover:text-red-500 transition-colors"
                    >
                      <span className="i-ph:trash w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between text-sm px-4 py-2">
            <div className="font-medium text-gray-600 dark:text-gray-400">گفتگوهای شما</div>
            {selectionMode && (
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={selectAll}>
                  {selectedItems.length === visibleChats.length ? 'لغو انتخاب همه' : 'انتخاب همه'}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleBulkDeleteClick}
                  disabled={selectedItems.length === 0}
                >
                  حذف انتخاب‌شده‌ها
                </Button>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-auto modern-scrollbar px-3 pb-3">
            {visibleChats.length === 0 && (
              <div className="px-4 text-gray-500 dark:text-gray-400 text-sm">
                {list.length === 0 ? 'هنوز گفتگویی ثبت نشده است' : 'موردی پیدا نشد'}
              </div>
            )}
            <DialogRoot open={dialogContent !== null}>
              <Activity mode={open ? 'visible' : 'hidden'}>
                <ChatHistoryList
                  items={visibleChats}
                  activeChatId={activeChatId}
                  selectionMode={selectionMode}
                  selectedItems={selectedItems}
                  onToggleSelection={toggleItemSelection}
                  onDelete={setDialogContentWithLogging}
                  onHistoryChange={loadEntries}
                  onOpen={closeSidebar}
                />
              </Activity>
              <Dialog onBackdrop={closeDialog} onClose={closeDialog}>
                {dialogContent?.type === 'delete' && (
                  <>
                    <div className="p-6 bg-bolt-elements-background-depth-1">
                      <DialogTitle className="text-bolt-elements-textPrimary">حذف گفتگو</DialogTitle>
                      <DialogDescription className="mt-2 text-bolt-elements-textSecondary">
                        <p>
                          در حال حذف گفتگوی{' '}
                          <span className="font-medium text-bolt-elements-textPrimary">
                            {dialogContent.item.description}
                          </span>{' '}
                          هستید.
                        </p>
                        <p className="mt-2">آیا از حذف این گفتگو مطمئن هستید؟</p>
                      </DialogDescription>
                    </div>
                    <div className="flex justify-end gap-3 px-6 py-4 bg-bolt-elements-background-depth-2 border-t border-bolt-elements-borderColor">
                      <DialogButton type="secondary" onClick={closeDialog}>
                        انصراف
                      </DialogButton>
                      <DialogButton
                        type="danger"
                        onClick={(event) => {
                          console.log('Dialog delete button clicked for item:', dialogContent.item);
                          deleteItem(event, dialogContent.item);
                          closeDialog();
                        }}
                      >
                        حذف
                      </DialogButton>
                    </div>
                  </>
                )}
                {dialogContent?.type === 'bulkDelete' && (
                  <>
                    <div className="p-6 bg-bolt-elements-background-depth-1">
                      <DialogTitle className="text-bolt-elements-textPrimary">حذف گفتگوهای انتخاب‌شده</DialogTitle>
                      <DialogDescription className="mt-2 text-bolt-elements-textSecondary">
                        <p>در حال حذف {dialogContent.items.length} گفتگو هستید:</p>
                        <div className="mt-2 max-h-32 overflow-auto border border-bolt-elements-borderColor rounded-md bg-bolt-elements-background-depth-2 p-2">
                          <ul className="list-disc ps-5 space-y-1">
                            {dialogContent.items.map((item) => (
                              <li key={item.id} className="text-sm">
                                <span className="font-medium text-bolt-elements-textPrimary">{item.description}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <p className="mt-3">آیا از حذف این گفتگوها مطمئن هستید؟</p>
                      </DialogDescription>
                    </div>
                    <div className="flex justify-end gap-3 px-6 py-4 bg-bolt-elements-background-depth-2 border-t border-bolt-elements-borderColor">
                      <DialogButton type="secondary" onClick={closeDialog}>
                        انصراف
                      </DialogButton>
                      <DialogButton
                        type="danger"
                        onClick={() => {
                          /*
                           * Pass the current selectedItems to the delete function.
                           * This captures the state at the moment the user confirms.
                           */
                          const itemsToDeleteNow = [...selectedItems];
                          console.log('Bulk delete confirmed for', itemsToDeleteNow.length, 'items', itemsToDeleteNow);
                          deleteSelectedItems(itemsToDeleteNow);
                          closeDialog();
                        }}
                      >
                        حذف
                      </DialogButton>
                    </div>
                  </>
                )}
              </Dialog>
            </DialogRoot>
          </div>
          <div className="flex items-center justify-between border-t border-gray-200 dark:border-gray-800 px-4 py-3">
            <div className="flex items-center gap-3">
              <SettingsButton onClick={handleSettingsClick} />
            </div>
            <ThemeSwitch />
          </div>
        </div>
      </motion.div>

      {/* Persistent sidebar trigger — always visible when sidebar is closed */}
      {!open && !isSettingsOpen && (
        <button
          onClick={() => setOpen(true)}
          className={classNames(
            'fixed right-0 top-[72px] z-sidebar',
            'bg-bolt-elements-background-depth-1',
            'border border-r-0 border-bolt-elements-borderColor',
            'rounded-l-lg p-1.5 shadow-sm',
            'hover:bg-bolt-elements-background-depth-2',
            'transition-colors',
          )}
          aria-label="باز کردن منوی گفتگوها"
        >
          <div className="i-ph:caret-left text-gray-500 dark:text-gray-400" />
        </button>
      )}

      {isSettingsOpen && (
        <Suspense fallback={null}>
          <LazyControlPanel
            open={isSettingsOpen}
            onClose={handleSettingsClose}
            initialTab={settingsInitialTab as any}
          />
        </Suspense>
      )}
      {isDocumentationOpen && (
        <Suspense fallback={null}>
          <DocumentationPanel open={isDocumentationOpen} onClose={() => setIsDocumentationOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
