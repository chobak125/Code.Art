import { useStore } from '@nanostores/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { diffLines, type Change } from 'diff';
import { motion, type HTMLMotionProps, type Variants } from 'framer-motion';
import { computed } from 'nanostores';
import { memo, useCallback, useEffect, useState, useMemo, useRef, lazy, Suspense } from 'react';
import type { JSX } from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { toast } from 'react-toastify';
import { EditorPanel } from './EditorPanel';
import type { ElementInfo } from './Inspector';
import { ProjectDatabaseModal } from './ProjectDatabaseModal';
import { DEFAULT_TERMINAL_SIZE, TerminalTabs } from './terminal/TerminalTabs';

import { activePlanStore } from '~/components/chat/PlanArtifactCard';
import { ExportChatButton } from '~/components/chat/chatExportAndImport/ExportChatButton';
import {
  type OnChangeCallback as OnEditorChange,
  type OnScrollCallback as OnEditorScroll,
} from '~/components/editor/codemirror/CodeMirrorEditor';
import { IconButton } from '~/components/ui/IconButton';
import { Slider, type SliderOptions } from '~/components/ui/Slider';
import useViewport from '~/lib/hooks';
import { runtimeStatusStore } from '~/lib/runtime/docker-workspace-client';
import { activityTimelineStore } from '~/lib/stores/activityTimeline';
import { chatStore } from '~/lib/stores/chat';
import { usePreviewStore } from '~/lib/stores/previews';
import { projectDbStore } from '~/lib/stores/projectDb';
import { streamingState } from '~/lib/stores/streaming';
import { workbenchStore, type WorkbenchViewType } from '~/lib/stores/workbench';
import { webcontainer } from '~/lib/webcontainer';
import type { FileHistory } from '~/types/actions';
import { classNames } from '~/utils/classNames';
import { debounce } from '~/utils/debounce';

// Lazy load heavy components for better initial load performance
const DiffView = lazy(() => import('./DiffView').then((m) => ({ default: m.DiffView })));
const Preview = lazy(() => import('./Preview').then((m) => ({ default: m.Preview })));

const ActivityDetailsPanel = lazy(() =>
  import('./ActivityDetailsPanel').then((m) => ({ default: m.ActivityDetailsPanel })),
);
const PlanWorkbenchView = lazy(() =>
  import('~/components/chat/PlanArtifactCard').then((m) => ({ default: m.PlanWorkbenchView })),
);
import { cubicEasingFn } from '~/utils/easings';
import { getLanguageFromFilename } from '~/utils/getLanguageFromExtension';
import { renderLogger } from '~/utils/logger';

interface WorkspaceProps {
  chatStarted?: boolean;
  isStreaming?: boolean;
  metadata?: {
    gitUrl?: string;
  };
  updateChatMestaData?: (metadata: any) => void;
  selectedElement?: ElementInfo | null;
  setSelectedElement?: (element: ElementInfo | null) => void;
  exportChat?: () => void;
}

const viewTransition = { ease: cubicEasingFn };

const sliderOptions: SliderOptions<WorkbenchViewType> = {
  left: {
    value: 'code',
    text: 'کد',
  },
  middle: {
    value: 'diff',
    text: 'تغییرات',
  },
  right: {
    value: 'preview',
    text: 'پیش‌نمایش',
  },
};

const workbenchVariants = {
  closed: {
    width: 0,
    transition: {
      duration: 0.2,
      ease: cubicEasingFn,
    },
  },
  open: {
    width: 'var(--workbench-width)',
    transition: {
      duration: 0.2,
      ease: cubicEasingFn,
    },
  },
} satisfies Variants;

const FileModifiedDropdown = memo(
  ({
    fileHistory,
    onSelectFile,
  }: {
    fileHistory: Record<string, FileHistory>;
    onSelectFile: (filePath: string) => void;
  }) => {
    const modifiedFiles = Object.entries(fileHistory);
    const hasChanges = modifiedFiles.length > 0;
    const [searchQuery, setSearchQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');

    // Debounce search to improve performance
    const debouncedSetQuery = useMemo(() => debounce((query: string) => setDebouncedQuery(query), 300), []);

    useEffect(() => {
      debouncedSetQuery(searchQuery);
    }, [searchQuery, debouncedSetQuery]);

    const filteredFiles = useMemo(() => {
      if (!debouncedQuery) {
        return modifiedFiles;
      }

      const query = debouncedQuery.toLowerCase();

      return modifiedFiles.filter(([filePath]) => filePath.toLowerCase().includes(query));
    }, [modifiedFiles, debouncedQuery]);

    return (
      <div className="flex items-center gap-2">
        <Popover.Root>
          <Popover.Trigger asChild>
            <button className="flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg bg-bolt-elements-background-depth-2 hover:bg-bolt-elements-background-depth-3 transition-colors text-bolt-elements-item-contentDefault">
              <span>فایل‌های تغییریافته</span>
              {hasChanges && (
                <span className="w-5 h-5 rounded-full bg-accent-500/20 text-accent-500 text-xs flex items-center justify-center border border-accent-500/30">
                  {modifiedFiles.length}
                </span>
              )}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="z-50 w-80 rounded-xl bg-bolt-elements-background-depth-2 shadow-xl border border-bolt-elements-borderColor outline-none"
            >
              <div className="p-2">
                <div className="relative mx-2 mb-2">
                  <input
                    type="text"
                    placeholder="جستجوی فایل..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full ps-8 pe-3 py-1.5 text-sm rounded-lg bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                  />
                  <div className="absolute start-2 top-1/2 -translate-y-1/2 text-bolt-elements-textTertiary">
                    <div className="i-ph:magnifying-glass" />
                  </div>
                </div>

                <div className="max-h-60 overflow-y-auto">
                  {filteredFiles.length > 0 ? (
                    filteredFiles.map(([filePath, history]) => {
                      const language = getLanguageFromFilename(filePath);

                      return (
                        <button
                          key={filePath}
                          onClick={() => onSelectFile(filePath)}
                          className="w-full px-3 py-2 text-left rounded-md hover:bg-bolt-elements-background-depth-1 transition-colors group bg-transparent"
                        >
                          <div className="flex items-center gap-2">
                            <div className="shrink-0 w-5 h-5 text-bolt-elements-textTertiary">
                              {['typescript', 'javascript', 'jsx', 'tsx'].includes(language) && (
                                <div className="i-ph:file-js" />
                              )}
                              {['css', 'scss', 'less'].includes(language) && <div className="i-ph:paint-brush" />}
                              {language === 'html' && <div className="i-ph:code" />}
                              {language === 'json' && <div className="i-ph:brackets-curly" />}
                              {language === 'python' && <div className="i-ph:file-text" />}
                              {language === 'markdown' && <div className="i-ph:article" />}
                              {['yaml', 'yml'].includes(language) && <div className="i-ph:file-text" />}
                              {language === 'sql' && <div className="i-ph:database" />}
                              {language === 'dockerfile' && <div className="i-ph:cube" />}
                              {language === 'shell' && <div className="i-ph:terminal" />}
                              {![
                                'typescript',
                                'javascript',
                                'css',
                                'html',
                                'json',
                                'python',
                                'markdown',
                                'yaml',
                                'yml',
                                'sql',
                                'dockerfile',
                                'shell',
                                'jsx',
                                'tsx',
                                'scss',
                                'less',
                              ].includes(language) && <div className="i-ph:file-text" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex flex-col min-w-0">
                                  <span className="truncate text-sm font-medium text-bolt-elements-textPrimary">
                                    {filePath.split('/').pop()}
                                  </span>
                                  <span className="truncate text-xs text-bolt-elements-textTertiary">{filePath}</span>
                                </div>
                                {(() => {
                                  // Calculate diff stats
                                  const { additions, deletions } = (() => {
                                    if (!history.originalContent) {
                                      return { additions: 0, deletions: 0 };
                                    }

                                    const normalizedOriginal = history.originalContent.replace(/\r\n/g, '\n');

                                    const normalizedCurrent =
                                      history.versions[history.versions.length - 1]?.content.replace(/\r\n/g, '\n') ||
                                      '';

                                    if (normalizedOriginal === normalizedCurrent) {
                                      return { additions: 0, deletions: 0 };
                                    }

                                    const changes = diffLines(normalizedOriginal, normalizedCurrent, {
                                      newlineIsToken: false,
                                      ignoreWhitespace: true,
                                    });

                                    return changes.reduce(
                                      (acc: { additions: number; deletions: number }, change: Change) => {
                                        if (change.added) {
                                          acc.additions += change.value.split('\n').length;
                                        }

                                        if (change.removed) {
                                          acc.deletions += change.value.split('\n').length;
                                        }

                                        return acc;
                                      },
                                      { additions: 0, deletions: 0 },
                                    );
                                  })();

                                  const showStats = additions > 0 || deletions > 0;

                                  return (
                                    showStats && (
                                      <div className="flex items-center gap-1 text-xs shrink-0">
                                        {additions > 0 && <span className="text-green-500">+{additions}</span>}
                                        {deletions > 0 && <span className="text-red-500">-{deletions}</span>}
                                      </div>
                                    )
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="flex flex-col items-center justify-center p-4 text-center">
                      <div className="w-12 h-12 mb-2 text-bolt-elements-textTertiary">
                        <div className="i-ph:file-dashed" />
                      </div>
                      <p className="text-sm font-medium text-bolt-elements-textPrimary">
                        {searchQuery ? 'فایلی مطابق جستجو یافت نشد' : 'هنوز فایلی تغییر نکرده است'}
                      </p>
                      <p className="text-xs text-bolt-elements-textTertiary mt-1">
                        {searchQuery ? 'عبارت دیگری را امتحان کنید' : 'تغییرات فایل‌ها اینجا نمایش داده می‌شوند'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {hasChanges && (
                <div className="border-t border-bolt-elements-borderColor p-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(filteredFiles.map(([filePath]) => filePath).join('\n'));
                      toast('فهرست فایل‌ها در حافظه کپی شد', {
                        icon: <div className="i-ph:check-circle text-accent-500" />,
                      });
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-sm rounded-lg bg-bolt-elements-background-depth-1 hover:bg-bolt-elements-background-depth-3 transition-colors text-bolt-elements-textTertiary hover:text-bolt-elements-textPrimary"
                  >
                    Copy File List
                  </button>
                </div>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    );
  },
);

export const Workbench = memo(
  ({
    chatStarted,
    isStreaming,
    metadata: _metadata,
    updateChatMestaData: _updateChatMestaData,
    selectedElement,
    setSelectedElement,
    exportChat,
  }: WorkspaceProps) => {
    renderLogger.trace('Workbench');

    const [fileHistory, setFileHistory] = useState<Record<string, FileHistory>>({});

    // const modifiedFiles = Array.from(useStore(workbenchStore.unsavedFiles).keys());

    const hasPreview = useStore(computed(workbenchStore.previews, (previews) => previews.length > 0));
    const showWorkbench = useStore(workbenchStore.showWorkbench);
    const selectedFile = useStore(workbenchStore.selectedFile);
    const currentDocument = useStore(workbenchStore.currentDocument);
    const unsavedFiles = useStore(workbenchStore.unsavedFiles);
    const files = useStore(workbenchStore.files);
    const selectedView = useStore(workbenchStore.currentView);
    const showTerminal = useStore(workbenchStore.showTerminal);
    const userSelectedView = useStore(workbenchStore.userSelectedView);
    const { showChat } = useStore(chatStore);
    const canHideChat = showWorkbench || !showChat;

    const isSmallViewport = useViewport(1024);
    const streaming = useStore(streamingState);
    const runtimeStatus = useStore(runtimeStatusStore);
    const projectDbStatus = useStore(projectDbStore);
    const activePlan = useStore(activePlanStore);
    const activityTimeline = useStore(activityTimelineStore);
    const [isSyncing, setIsSyncing] = useState(false);
    const [runtimeBusy, setRuntimeBusy] = useState(false);
    const [dbModalOpen, setDbModalOpen] = useState(false);

    useEffect(() => {
      const handleOpenDb = () => setDbModalOpen(true);
      document.addEventListener('open-project-db-modal', handleOpenDb);

      return () => document.removeEventListener('open-project-db-modal', handleOpenDb);
    }, []);

    const [loadedViews, setLoadedViews] = useState<Set<WorkbenchViewType>>(() => new Set(['code']));
    const previousHasPreviewRef = useRef(hasPreview);

    const setSelectedView = (view: WorkbenchViewType) => {
      workbenchStore.selectWorkbenchView(view, { userInitiated: true });
    };

    // Only auto-switch to preview when it first becomes available AND user hasn't explicitly chosen a view
    useEffect(() => {
      const previewJustBecameAvailable = hasPreview && !previousHasPreviewRef.current;
      previousHasPreviewRef.current = hasPreview;

      if (previewJustBecameAvailable && !userSelectedView) {
        workbenchStore.currentView.set('preview');
      }
    }, [hasPreview, userSelectedView]);

    /*
     * If the user explicitly chose a non-preview view but the system switched to preview,
     * restore the user's preference
     */
    useEffect(() => {
      if (!userSelectedView || userSelectedView === 'preview' || selectedView !== 'preview') {
        return;
      }

      workbenchStore.currentView.set(userSelectedView);
    }, [selectedView, userSelectedView]);

    // Track which views have been loaded for lazy rendering
    useEffect(() => {
      setLoadedViews((current) => {
        if (current.has(selectedView)) {
          return current;
        }

        const next = new Set(current);
        next.add(selectedView);

        return next;
      });
    }, [selectedView]);

    useEffect(() => {
      workbenchStore.setDocuments(files);
    }, [files]);

    const onEditorChange = useCallback<OnEditorChange>((update) => {
      workbenchStore.setCurrentDocumentContent(update.content);
    }, []);

    const onEditorScroll = useCallback<OnEditorScroll>((position) => {
      workbenchStore.setCurrentDocumentScrollPosition(position);
    }, []);

    const onFileSelect = useCallback((filePath: string | undefined) => {
      workbenchStore.setSelectedFile(filePath);
    }, []);

    const onFileSave = useCallback(() => {
      workbenchStore
        .saveCurrentDocument()
        .then(() => {
          // Explicitly refresh all previews after a file save
          const previewStore = usePreviewStore();
          previewStore.refreshAllPreviews();
        })
        .catch(() => {
          toast.error('Failed to update file content');
        });
    }, []);

    const onFileReset = useCallback(() => {
      workbenchStore.resetCurrentDocument();
    }, []);

    const handleSelectFile = useCallback((filePath: string) => {
      workbenchStore.setSelectedFile(filePath);
      workbenchStore.currentView.set('diff');
    }, []);

    const handleSyncFiles = useCallback(async () => {
      setIsSyncing(true);

      try {
        const directoryHandle = await window.showDirectoryPicker();
        await workbenchStore.syncFiles(directoryHandle);
        toast.success('Files synced successfully');
      } catch (error) {
        console.error('Error syncing files:', error);
        toast.error('Failed to sync files');
      } finally {
        setIsSyncing(false);
      }
    }, []);

    return (
      (chatStarted || Boolean(activePlan)) && (
        <motion.div
          initial="closed"
          animate={showWorkbench ? 'open' : 'closed'}
          variants={workbenchVariants}
          className="z-workbench"
        >
          <div
            className={classNames(
              'fixed top-[calc(var(--header-height)+1.2rem)] bottom-6 w-[var(--workbench-inner-width)] z-0 transition-[left,width] duration-200 bolt-ease-cubic-bezier',
              {
                'w-full': isSmallViewport,
                'left-0': showWorkbench,
                '-left-full': !showWorkbench,
              },
            )}
          >
            <div className="absolute inset-0 px-2 lg:px-4">
              <div className="h-full flex flex-col bg-bolt-elements-background-depth-2 border border-bolt-elements-borderColor shadow-sm rounded-lg overflow-hidden">
                <div className="flex items-center px-3 py-2 border-b border-bolt-elements-borderColor gap-1.5">
                  <button
                    className={`${showChat ? 'i-ph:sidebar-simple-fill' : 'i-ph:sidebar-simple'} text-lg text-bolt-elements-textSecondary mr-1`}
                    disabled={!canHideChat || isSmallViewport}
                    onClick={() => {
                      if (canHideChat) {
                        chatStore.setKey('showChat', !showChat);
                      }
                    }}
                  />
                  <Slider selected={selectedView} options={sliderOptions} setSelected={setSelectedView} />
                  {activePlan && (
                    <button
                      type="button"
                      onClick={() => setSelectedView('plan')}
                      className={classNames(
                        'ms-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                        selectedView === 'plan'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-bolt-elements-background-depth-1 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary border border-transparent',
                      )}
                    >
                      <span className="i-ph:clipboard-text text-sm" />
                      <span>پلن</span>
                    </button>
                  )}
                  {activityTimeline.entries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedView('details')}
                      className={classNames(
                        'ms-1 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                        selectedView === 'details'
                          ? 'bg-accent-500/20 text-accent-300 border border-accent-500/40'
                          : 'bg-bolt-elements-background-depth-1 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary border border-transparent',
                      )}
                    >
                      <span className="i-ph:list-bullets text-sm" />
                      <span>جزئیات</span>
                    </button>
                  )}
                  {runtimeStatus?.mode === 'docker' && (
                    <Popover.Root>
                      <Popover.Trigger asChild>
                        <button
                          type="button"
                          className="ms-2 flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 hover:bg-bolt-elements-background-depth-3 text-xs text-bolt-elements-textSecondary transition-colors"
                          title="وضعیت کانتینر Docker پروژه"
                        >
                          <span
                            className={classNames(
                              'w-2 h-2 rounded-full',
                              runtimeStatus.state === 'running' ? 'bg-green-500' : 'bg-amber-500',
                            )}
                          />
                          <span>{runtimeStatus.state === 'running' ? 'کانتینر فعال' : 'کانتینر متوقف'}</span>
                        </button>
                      </Popover.Trigger>
                      <Popover.Content
                        sideOffset={6}
                        align="start"
                        className="z-[250] w-64 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-3 shadow-xl space-y-2.5 text-xs"
                      >
                        <div className="font-semibold text-bolt-elements-textPrimary">موتور اجرای ایزوله Docker</div>
                        <div className="space-y-1 text-bolt-elements-textSecondary">
                          <div>سقف پردازنده: {runtimeStatus.limits.cpus} هسته</div>
                          <div>
                            سقف حافظه: <span dir="ltr">{runtimeStatus.limits.memory}</span>
                          </div>
                          <div>سقف فضا: {runtimeStatus.limits.maxDiskMb} مگابایت</div>
                        </div>
                        <div className="flex gap-2 pt-1">
                          {runtimeStatus.state === 'running' ? (
                            <button
                              type="button"
                              disabled={runtimeBusy}
                              onClick={async () => {
                                setRuntimeBusy(true);

                                try {
                                  const wc = (await webcontainer) as unknown as {
                                    stopContainer?: () => Promise<void>;
                                  };
                                  await wc.stopContainer?.();
                                  toast.info('کانتینر پروژه موقتاً متوقف شد (فایل‌ها حفظ شدند)');
                                } finally {
                                  setRuntimeBusy(false);
                                }
                              }}
                              className="flex-1 py-1.5 px-2 rounded-lg border border-amber-500/40 text-amber-500 hover:bg-amber-500/10"
                            >
                              توقف کانتینر
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={runtimeBusy}
                              onClick={async () => {
                                setRuntimeBusy(true);

                                try {
                                  const wc = (await webcontainer) as unknown as {
                                    ensureContainer?: () => Promise<void>;
                                  };
                                  await wc.ensureContainer?.();
                                  toast.success('کانتینر پروژه راه‌اندازی شد');
                                } finally {
                                  setRuntimeBusy(false);
                                }
                              }}
                              className="flex-1 py-1.5 px-2 rounded-lg bg-green-600 hover:bg-green-700 text-white"
                            >
                              شروع کانتینر
                            </button>
                          )}
                        </div>
                      </Popover.Content>
                    </Popover.Root>
                  )}
                  <button
                    type="button"
                    onClick={() => setDbModalOpen(true)}
                    className="ms-1.5 flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 hover:bg-bolt-elements-background-depth-3 text-xs text-bolt-elements-textSecondary transition-colors"
                    title="مدیریت دیتابیس داخلی (PostgreSQL) و فایل .env"
                  >
                    <span
                      className={classNames(
                        'w-2 h-2 rounded-full',
                        projectDbStatus.database ? 'bg-emerald-500' : 'bg-zinc-400',
                      )}
                    />
                    <span>دیتابیس داخلی</span>
                  </button>
                  <div className="ms-auto" />
                  {selectedView === 'code' && (
                    <div className="flex overflow-y-auto">
                      {/* Export Chat Button */}
                      <ExportChatButton exportChat={exportChat} />

                      {/* Sync Button */}
                      <div className="flex border border-bolt-elements-borderColor rounded-md overflow-hidden ms-1">
                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger
                            disabled={isSyncing || streaming}
                            className="rounded-md items-center justify-center [&:is(:disabled,.disabled)]:cursor-not-allowed [&:is(:disabled,.disabled)]:opacity-60 px-3 py-1.5 text-xs bg-accent-500 text-white hover:text-bolt-elements-item-contentAccent [&:not(:disabled,.disabled)]:hover:bg-bolt-elements-button-primary-backgroundHover outline-accent-500 flex gap-1.7"
                          >
                            {isSyncing ? 'در حال همگام‌سازی...' : 'همگام‌سازی'}
                            <span className={classNames('i-ph:caret-down transition-transform')} />
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Content
                            className={classNames(
                              'min-w-[240px] z-[250]',
                              'bg-bolt-elements-background-depth-1',
                              'rounded-lg shadow-lg',
                              'border border-bolt-elements-borderColor',
                              'animate-in fade-in-0 zoom-in-95',
                              'py-1',
                            )}
                            sideOffset={5}
                            align="end"
                          >
                            <DropdownMenu.Item
                              className={classNames(
                                'cursor-pointer flex items-center w-full px-4 py-2 text-sm text-bolt-elements-textPrimary hover:bg-bolt-elements-item-backgroundActive gap-2 rounded-md group relative',
                              )}
                              onClick={handleSyncFiles}
                              disabled={isSyncing}
                            >
                              <div className="flex items-center gap-2">
                                {isSyncing ? (
                                  <div className="i-ph:spinner" />
                                ) : (
                                  <div className="i-ph:cloud-arrow-down" />
                                )}
                                <span>{isSyncing ? 'در حال همگام‌سازی...' : 'همگام‌سازی فایل‌ها'}</span>
                              </div>
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu.Root>
                      </div>
                    </div>
                  )}

                  {selectedView === 'diff' && (
                    <FileModifiedDropdown fileHistory={fileHistory} onSelectFile={handleSelectFile} />
                  )}
                  <IconButton
                    icon="i-ph:x-circle"
                    className="-mr-1"
                    size="xl"
                    onClick={() => {
                      workbenchStore.showWorkbench.set(false);
                    }}
                  />
                </div>
                <Group orientation="vertical" className="flex-1 min-h-0">
                  <Panel defaultSize={showTerminal ? 100 - DEFAULT_TERMINAL_SIZE : '100%'} minSize={20}>
                    <div className="relative h-full overflow-hidden">
                      <View initial={{ x: '0%' }} animate={{ x: selectedView === 'code' ? '0%' : '-100%' }}>
                        <EditorPanel
                          editorDocument={currentDocument}
                          isStreaming={isStreaming}
                          selectedFile={selectedFile}
                          files={files}
                          unsavedFiles={unsavedFiles}
                          fileHistory={fileHistory}
                          onFileSelect={onFileSelect}
                          onEditorScroll={onEditorScroll}
                          onEditorChange={onEditorChange}
                          onFileSave={onFileSave}
                          onFileReset={onFileReset}
                        />
                      </View>
                      {loadedViews.has('diff') ? (
                        <View
                          initial={{ x: '100%' }}
                          animate={{ x: selectedView === 'diff' ? '0%' : selectedView === 'code' ? '100%' : '-100%' }}
                        >
                          <Suspense
                            fallback={
                              <div className="flex items-center justify-center h-full">
                                <div className="i-ph:spinner animate-spin text-2xl text-bolt-elements-textTertiary" />
                              </div>
                            }
                          >
                            <DiffView fileHistory={fileHistory} setFileHistory={setFileHistory} />
                          </Suspense>
                        </View>
                      ) : null}
                      {loadedViews.has('preview') ? (
                        <View initial={{ x: '100%' }} animate={{ x: selectedView === 'preview' ? '0%' : '100%' }}>
                          <Suspense
                            fallback={
                              <div className="flex items-center justify-center h-full">
                                <div className="i-ph:spinner animate-spin text-2xl text-bolt-elements-textTertiary" />
                              </div>
                            }
                          >
                            <Preview selectedElement={selectedElement} setSelectedElement={setSelectedElement} />
                          </Suspense>
                        </View>
                      ) : null}
                      {selectedView === 'plan' ? (
                        <View initial={{ x: '0%' }} animate={{ x: '0%' }}>
                          <Suspense
                            fallback={
                              <div className="flex items-center justify-center h-full">
                                <div className="i-ph:spinner animate-spin text-2xl text-bolt-elements-textTertiary" />
                              </div>
                            }
                          >
                            <PlanWorkbenchView />
                          </Suspense>
                        </View>
                      ) : null}
                      {selectedView === 'details' ? (
                        <View initial={{ x: '0%' }} animate={{ x: '0%' }}>
                          <Suspense
                            fallback={
                              <div className="flex items-center justify-center h-full">
                                <div className="i-ph:spinner animate-spin text-2xl text-bolt-elements-textTertiary" />
                              </div>
                            }
                          >
                            <ActivityDetailsPanel />
                          </Suspense>
                        </View>
                      ) : null}
                    </div>
                  </Panel>
                  <Separator />
                  <TerminalTabs />
                </Group>
              </div>
            </div>
          </div>
          <ProjectDatabaseModal open={dbModalOpen} onOpenChange={setDbModalOpen} />
        </motion.div>
      )
    );
  },
);

// View component for rendering content with motion transitions
interface ViewProps extends HTMLMotionProps<'div'> {
  children: JSX.Element;
}

const View = memo(({ children, ...props }: ViewProps) => {
  return (
    <motion.div className="absolute inset-0" transition={viewTransition} {...props}>
      {children}
    </motion.div>
  );
});
