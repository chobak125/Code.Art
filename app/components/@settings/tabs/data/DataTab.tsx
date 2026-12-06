import { useStore } from '@nanostores/react';
import { motion } from 'framer-motion';
import { useState, useRef, useCallback, useEffect } from 'react';
import { toast } from 'react-toastify';
import { Button } from '~/components/ui/Button';
import { Card, CardHeader, CardTitle, CardDescription, CardFooter } from '~/components/ui/Card';
import { ConfirmationDialog, SelectionDialog } from '~/components/ui/Dialog';
import { removeSecureCookie } from '~/lib/api/secure-cookies';
import { useDataOperations } from '~/lib/hooks/useDataOperations';
import { getAllChats, type Chat } from '~/lib/persistence/chats';
import { openDatabase } from '~/lib/persistence/db';
import { ensureAuthSessionLoaded, isServerPersistenceActive, authStore, refreshAuthSession } from '~/lib/stores/auth';
import { classNames } from '~/utils/classNames';

// Create a custom hook to connect to the boltHistory database
function useBoltHistoryDB() {
  const [db, setDb] = useState<IDBDatabase | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const initDB = async () => {
      try {
        setIsLoading(true);

        const database = await openDatabase();
        setDb(database || null);
        setIsLoading(false);
      } catch (err) {
        setError(err instanceof Error ? err : new Error('Unknown error initializing database'));
        setIsLoading(false);
      }
    };

    initDB();

    return () => {
      if (db) {
        db.close();
      }
    };
  }, []);

  return { db, isLoading, error };
}

// Extend the Chat interface to include the missing properties
interface ExtendedChat extends Chat {
  title?: string;
  updatedAt?: number;
}

// Helper function to create a chat label and description
function createChatItem(chat: Chat): ChatItem {
  return {
    id: chat.id,

    // Use description as title if available, or format a short ID
    label: (chat as ExtendedChat).title || chat.description || `Chat ${chat.id.slice(0, 8)}`,

    // Format the description with message count and timestamp
    description: `${chat.messages.length} پیام - آخرین بروزرسانی: ${new Date((chat as ExtendedChat).updatedAt || Date.parse(chat.timestamp)).toLocaleString('fa-IR')}`,
  };
}

interface SettingsCategory {
  id: string;
  label: string;
  description: string;
}

interface ChatItem {
  id: string;
  label: string;
  description: string;
}

export function DataTab() {
  const auth = useStore(authStore);

  // Use our custom hook for the boltHistory database
  const { db, isLoading: dbLoading } = useBoltHistoryDB();

  useEffect(() => {
    void refreshAuthSession();
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const apiKeyFileInputRef = useRef<HTMLInputElement>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);

  // State for confirmation dialogs
  const [showResetInlineConfirm, setShowResetInlineConfirm] = useState(false);
  const [showDeleteInlineConfirm, setShowDeleteInlineConfirm] = useState(false);
  const [showDeleteAPIKeysConfirm, setShowDeleteAPIKeysConfirm] = useState(false);
  const [showSettingsSelection, setShowSettingsSelection] = useState(false);
  const [showChatsSelection, setShowChatsSelection] = useState(false);

  // State for settings categories and available chats
  const [settingsCategories] = useState<SettingsCategory[]>([
    { id: 'core', label: 'تنظیمات اصلی', description: 'پروفایل کاربر و تنظیمات عمومی' },
    { id: 'providers', label: 'ارائه‌دهندگان', description: 'کلیدهای API و تنظیمات مدل‌ها' },
    { id: 'features', label: 'قابلیت‌ها', description: 'پرچم‌های قابلیت و امکانات سیستم' },
    { id: 'ui', label: 'رابط کاربری', description: 'تنظیمات ظاهری و چیدمان' },
    { id: 'connections', label: 'اتصال‌ها', description: 'سرویس‌های متصل خارجی' },
    { id: 'debug', label: 'خطایابی', description: 'تنظیمات دیباگ و گزارش‌ها' },
    { id: 'updates', label: 'به‌روزرسانی‌ها', description: 'تنظیمات و اعلان‌های به‌روزرسانی' },
  ]);

  const [availableChats, setAvailableChats] = useState<ExtendedChat[]>([]);
  const [chatItems, setChatItems] = useState<ChatItem[]>([]);

  // Data operations hook with boltHistory database
  const {
    isExporting,
    isImporting,
    isResetting,
    isDownloadingTemplate,
    handleExportSettings,
    handleExportSelectedSettings,
    handleExportAllChats,
    handleExportSelectedChats,
    handleImportSettings,
    handleImportChats,
    handleResetSettings,
    handleResetChats,
    handleDownloadTemplate,
    handleImportAPIKeys,
  } = useDataOperations({
    customDb: db || undefined, // Pass the boltHistory database, converting null to undefined
    onReloadSettings: () => window.location.reload(),
    onReloadChats: () => {
      // Reload chats after reset
      void ensureAuthSessionLoaded().then(() => {
        if (db || isServerPersistenceActive()) {
          void getAllChats(db as IDBDatabase).then((chats) => {
            const extendedChats = chats as ExtendedChat[];
            setAvailableChats(extendedChats);
            setChatItems(extendedChats.map((chat) => createChatItem(chat)));
          });
        }
      });
    },
    onResetSettings: () => setShowResetInlineConfirm(false),
    onResetChats: () => setShowDeleteInlineConfirm(false),
  });

  // Loading states for operations not provided by the hook
  const [isDeleting, setIsDeleting] = useState(false);
  const [isImportingKeys, setIsImportingKeys] = useState(false);

  // Load available chats
  useEffect(() => {
    void ensureAuthSessionLoaded().then(() => {
      if (db || isServerPersistenceActive()) {
        getAllChats(db as IDBDatabase)
          .then((chats) => {
            console.log('Found chats:', chats.length);

            const extendedChats = chats as ExtendedChat[];
            setAvailableChats(extendedChats);
            setChatItems(extendedChats.map((chat) => createChatItem(chat)));
          })
          .catch((error) => {
            console.error('Error loading chats:', error);
            toast.error('بارگذاری گفتگوها ناموفق بود: ' + (error instanceof Error ? error.message : 'خطای ناشناخته'));
          });
      }
    });
  }, [db]);

  // Handle file input changes
  const handleFileInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];

      if (file) {
        handleImportSettings(file);
      }
    },
    [handleImportSettings],
  );

  const handleAPIKeyFileInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];

      if (file) {
        setIsImportingKeys(true);
        handleImportAPIKeys(file).finally(() => setIsImportingKeys(false));
      }
    },
    [handleImportAPIKeys],
  );

  const handleChatFileInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];

      if (file) {
        handleImportChats(file);
      }
    },
    [handleImportChats],
  );

  // Wrapper for reset chats to handle loading state
  const handleResetChatsWithState = useCallback(() => {
    setIsDeleting(true);
    handleResetChats().finally(() => setIsDeleting(false));
  }, [handleResetChats]);

  const handleDeleteAllAPIKeys = useCallback(() => {
    removeSecureCookie('apiKeys', { path: '/' });
    setShowDeleteAPIKeysConfirm(false);
    toast.success('تمام کلیدهای API ذخیره‌شده حذف شدند');
    window.location.reload();
  }, []);

  return (
    <div className="space-y-12">
      {/* Hidden file inputs */}
      <input ref={fileInputRef} type="file" accept=".json" onChange={handleFileInputChange} className="hidden" />
      <input
        ref={apiKeyFileInputRef}
        type="file"
        accept=".json"
        onChange={handleAPIKeyFileInputChange}
        className="hidden"
      />
      <input
        ref={chatFileInputRef}
        type="file"
        accept=".json"
        onChange={handleChatFileInputChange}
        className="hidden"
      />

      {/* Reset Settings Confirmation Dialog */}
      <ConfirmationDialog
        isOpen={showResetInlineConfirm}
        onClose={() => setShowResetInlineConfirm(false)}
        title="بازنشانی همه تنظیمات؟"
        description="با این کار تمام تنظیمات شما به حالت پیش‌فرض بازمی‌گردد. این عملیات قابل بازگشت نیست."
        confirmLabel="بازنشانی تنظیمات"
        cancelLabel="انصراف"
        variant="destructive"
        isLoading={isResetting}
        onConfirm={handleResetSettings}
      />

      {/* Delete Chats Confirmation Dialog */}
      <ConfirmationDialog
        isOpen={showDeleteInlineConfirm}
        onClose={() => setShowDeleteInlineConfirm(false)}
        title="حذف همه گفتگوها؟"
        description="با این کار تمام تاریخچه گفتگوهای شما برای همیشه حذف می‌شود. این عملیات قابل بازگشت نیست."
        confirmLabel="حذف همه"
        cancelLabel="انصراف"
        variant="destructive"
        isLoading={isDeleting}
        onConfirm={handleResetChatsWithState}
      />

      <ConfirmationDialog
        isOpen={showDeleteAPIKeysConfirm}
        onClose={() => setShowDeleteAPIKeysConfirm(false)}
        title="حذف همه کلیدهای API؟"
        description="این کار کلیدهای API ذخیره‌شده در این مرورگر را برای همیشه پاک می‌کند. کلیدهای تنظیم‌شده در متغیرهای محیطی سرور تحت تاثیر قرار نمی‌گیرند."
        confirmLabel="حذف همه کلیدهای API"
        cancelLabel="انصراف"
        variant="destructive"
        onConfirm={handleDeleteAllAPIKeys}
      />

      {/* Settings Selection Dialog */}
      <SelectionDialog
        isOpen={showSettingsSelection}
        onClose={() => setShowSettingsSelection(false)}
        title="انتخاب تنظیمات برای خروجی"
        items={settingsCategories}
        onConfirm={(selectedIds) => {
          handleExportSelectedSettings(selectedIds);
          setShowSettingsSelection(false);
        }}
        confirmLabel="خروجی موارد انتخابی"
      />

      {/* Chats Selection Dialog */}
      <SelectionDialog
        isOpen={showChatsSelection}
        onClose={() => setShowChatsSelection(false)}
        title="انتخاب گفتگوها برای خروجی"
        items={chatItems}
        onConfirm={(selectedIds) => {
          handleExportSelectedChats(selectedIds);
          setShowChatsSelection(false);
        }}
        confirmLabel="خروجی موارد انتخابی"
      />

      {/* Chats Section */}
      <div>
        <h2 className="text-xl font-semibold mb-4 text-bolt-elements-textPrimary">گفتگوها</h2>
        {dbLoading ? (
          <div className="flex items-center justify-center p-4">
            <div className="i-ph-spinner-gap-bold animate-spin w-6 h-6 me-2" />
            <span>در حال بارگذاری دیتابیس گفتگوها...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
              <CardHeader>
                <div className="flex items-center mb-2">
                  <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                    <div className="i-ph-download-duotone w-5 h-5" />
                  </motion.div>
                  <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                    خروجی همه گفتگوها
                  </CardTitle>
                </div>
                <CardDescription>خروجی گرفتن از تمام گفتگوها در قالب فایل JSON.</CardDescription>
              </CardHeader>
              <CardFooter>
                <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                  <Button
                    onClick={async () => {
                      try {
                        if (!db) {
                          toast.error('دیتابیس در دسترس نیست');
                          return;
                        }

                        console.log('Database information:', {
                          name: db.name,
                          version: db.version,
                          objectStoreNames: Array.from(db.objectStoreNames),
                        });

                        if (availableChats.length === 0) {
                          toast.warning('هیچ گفتگویی برای خروجی گرفتن وجود ندارد');
                          return;
                        }

                        await handleExportAllChats();
                      } catch (error) {
                        console.error('Error exporting chats:', error);
                        toast.error(
                          `خروجی گرفتن از گفتگوها ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`,
                        );
                      }
                    }}
                    disabled={isExporting || availableChats.length === 0}
                    variant="outline"
                    size="sm"
                    className={classNames(
                      'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                      isExporting || availableChats.length === 0 ? 'cursor-not-allowed' : '',
                    )}
                  >
                    {isExporting ? (
                      <>
                        <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                        در حال خروجی گرفتن...
                      </>
                    ) : availableChats.length === 0 ? (
                      'گفتگویی وجود ندارد'
                    ) : (
                      'خروجی همه'
                    )}
                  </Button>
                </motion.div>
              </CardFooter>
            </Card>

            <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
              <CardHeader>
                <div className="flex items-center mb-2">
                  <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                    <div className="i-ph:list-checks w-5 h-5" />
                  </motion.div>
                  <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                    خروجی گفتگوهای انتخابی
                  </CardTitle>
                </div>
                <CardDescription>گفتگوهای مورد نظر را برای خروجی انتخاب کنید.</CardDescription>
              </CardHeader>
              <CardFooter>
                <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                  <Button
                    onClick={() => setShowChatsSelection(true)}
                    disabled={isExporting || chatItems.length === 0}
                    variant="outline"
                    size="sm"
                    className={classNames(
                      'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                      isExporting || chatItems.length === 0 ? 'cursor-not-allowed' : '',
                    )}
                  >
                    {isExporting ? (
                      <>
                        <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                        در حال خروجی گرفتن...
                      </>
                    ) : (
                      'انتخاب گفتگوها'
                    )}
                  </Button>
                </motion.div>
              </CardFooter>
            </Card>

            <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
              <CardHeader>
                <div className="flex items-center mb-2">
                  <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                    <div className="i-ph-upload-duotone w-5 h-5" />
                  </motion.div>
                  <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                    ورود گفتگوها
                  </CardTitle>
                </div>
                <CardDescription>وارد کردن گفتگوها از فایل JSON.</CardDescription>
              </CardHeader>
              <CardFooter>
                <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                  <Button
                    onClick={() => chatFileInputRef.current?.click()}
                    disabled={isImporting}
                    variant="outline"
                    size="sm"
                    className={classNames(
                      'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                      isImporting ? 'cursor-not-allowed' : '',
                    )}
                  >
                    {isImporting ? (
                      <>
                        <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                        در حال وارد کردن...
                      </>
                    ) : (
                      'ورود گفتگوها'
                    )}
                  </Button>
                </motion.div>
              </CardFooter>
            </Card>
          </div>
        )}
      </div>

      {/* Settings Section */}
      <div>
        <h2 className="text-xl font-semibold mb-4 text-bolt-elements-textPrimary">تنظیمات</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
            <CardHeader>
              <div className="flex items-center mb-2">
                <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                  <div className="i-ph-download-duotone w-5 h-5" />
                </motion.div>
                <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                  خروجی همه تنظیمات
                </CardTitle>
              </div>
              <CardDescription>خروجی گرفتن از تمام تنظیمات در قالب فایل JSON.</CardDescription>
            </CardHeader>
            <CardFooter>
              <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                <Button
                  onClick={handleExportSettings}
                  disabled={isExporting}
                  variant="outline"
                  size="sm"
                  className={classNames(
                    'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                    isExporting ? 'cursor-not-allowed' : '',
                  )}
                >
                  {isExporting ? (
                    <>
                      <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                      در حال خروجی گرفتن...
                    </>
                  ) : (
                    'خروجی همه'
                  )}
                </Button>
              </motion.div>
            </CardFooter>
          </Card>

          <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
            <CardHeader>
              <div className="flex items-center mb-2">
                <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                  <div className="i-ph:funnel-duotone w-5 h-5" />
                </motion.div>
                <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                  خروجی تنظیمات انتخابی
                </CardTitle>
              </div>
              <CardDescription>بخش‌های مشخصی از تنظیمات را برای خروجی انتخاب کنید.</CardDescription>
            </CardHeader>
            <CardFooter>
              <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                <Button
                  onClick={() => setShowSettingsSelection(true)}
                  disabled={isExporting || settingsCategories.length === 0}
                  variant="outline"
                  size="sm"
                  className={classNames(
                    'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                    isExporting || settingsCategories.length === 0 ? 'cursor-not-allowed' : '',
                  )}
                >
                  {isExporting ? (
                    <>
                      <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                      در حال خروجی گرفتن...
                    </>
                  ) : (
                    'انتخاب تنظیمات'
                  )}
                </Button>
              </motion.div>
            </CardFooter>
          </Card>

          <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
            <CardHeader>
              <div className="flex items-center mb-2">
                <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                  <div className="i-ph-upload-duotone w-5 h-5" />
                </motion.div>
                <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                  ورود تنظیمات
                </CardTitle>
              </div>
              <CardDescription>وارد کردن تنظیمات از فایل JSON.</CardDescription>
            </CardHeader>
            <CardFooter>
              <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isImporting}
                  variant="outline"
                  size="sm"
                  className={classNames(
                    'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                    isImporting ? 'cursor-not-allowed' : '',
                  )}
                >
                  {isImporting ? (
                    <>
                      <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                      در حال وارد کردن...
                    </>
                  ) : (
                    'ورود تنظیمات'
                  )}
                </Button>
              </motion.div>
            </CardFooter>
          </Card>
        </div>
      </div>

      {/* API Keys Section */}
      {auth.policy.canUsePersonalApiKeys && (
        <div>
          <h2 className="text-xl font-semibold mb-4 text-bolt-elements-textPrimary">کلیدهای API</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
              <CardHeader>
                <div className="flex items-center mb-2">
                  <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                    <div className="i-ph-file-text-duotone w-5 h-5" />
                  </motion.div>
                  <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                    دانلود فایل نمونه
                  </CardTitle>
                </div>
                <CardDescription>دانلود فایل الگوی JSON برای کلیدهای API شما.</CardDescription>
              </CardHeader>
              <CardFooter>
                <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                  <Button
                    onClick={handleDownloadTemplate}
                    disabled={isDownloadingTemplate}
                    variant="outline"
                    size="sm"
                    className={classNames(
                      'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                      isDownloadingTemplate ? 'cursor-not-allowed' : '',
                    )}
                  >
                    {isDownloadingTemplate ? (
                      <>
                        <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                        در حال دانلود...
                      </>
                    ) : (
                      'دانلود الگو'
                    )}
                  </Button>
                </motion.div>
              </CardFooter>
            </Card>

            <Card className="bg-bolt-elements-background-depth-2 transition-colors hover:bg-bolt-elements-background-depth-3">
              <CardHeader>
                <div className="flex items-center mb-2">
                  <motion.div className="text-accent-500 me-2" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }}>
                    <div className="i-ph-upload-duotone w-5 h-5" />
                  </motion.div>
                  <CardTitle className="text-lg group-hover:text-bolt-elements-item-contentAccent transition-colors">
                    ورود کلیدهای API
                  </CardTitle>
                </div>
                <CardDescription>وارد کردن کلیدهای API از فایل JSON.</CardDescription>
              </CardHeader>
              <CardFooter>
                <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="w-full">
                  <Button
                    onClick={() => apiKeyFileInputRef.current?.click()}
                    disabled={isImportingKeys}
                    variant="outline"
                    size="sm"
                    className={classNames(
                      'hover:text-bolt-elements-item-contentAccent hover:border-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors w-full justify-center',
                      isImportingKeys ? 'cursor-not-allowed' : '',
                    )}
                  >
                    {isImportingKeys ? (
                      <>
                        <div className="i-ph-spinner-gap-bold animate-spin w-4 h-4 me-2" />
                        در حال وارد کردن...
                      </>
                    ) : (
                      'ورود کلیدها'
                    )}
                  </Button>
                </motion.div>
              </CardFooter>
            </Card>
          </div>
        </div>
      )}

      {/* Danger Section */}
      <div>
        <h2 className="text-xl font-semibold mb-4 text-red-500 dark:text-red-400">منطقه پرخطر</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Card className="border-red-500/30 bg-bolt-elements-background-depth-2">
            <CardHeader>
              <div className="flex items-center mb-2">
                <div className="i-ph-trash-duotone w-5 h-5 text-red-500 dark:text-red-400 me-2" />
                <CardTitle className="text-lg">حذف همه گفتگوها</CardTitle>
              </div>
              <CardDescription>حذف دائمی تمام تاریخچه گفتگوهای شما.</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button
                onClick={() => setShowDeleteInlineConfirm(true)}
                disabled={isDeleting || chatItems.length === 0}
                variant="destructive"
                size="sm"
                className="w-full justify-center"
              >
                {isDeleting ? 'در حال حذف...' : 'حذف همه گفتگوها'}
              </Button>
            </CardFooter>
          </Card>

          <Card className="border-red-500/30 bg-bolt-elements-background-depth-2">
            <CardHeader>
              <div className="flex items-center mb-2">
                <div className="i-ph-arrow-counter-clockwise-duotone w-5 h-5 text-red-500 dark:text-red-400 me-2" />
                <CardTitle className="text-lg">بازنشانی همه تنظیمات</CardTitle>
              </div>
              <CardDescription>بازگردانی همه تنظیمات به مقادیر پیش‌فرض.</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button
                onClick={() => setShowResetInlineConfirm(true)}
                disabled={isResetting}
                variant="destructive"
                size="sm"
                className="w-full justify-center"
              >
                {isResetting ? 'در حال بازنشانی...' : 'بازنشانی همه تنظیمات'}
              </Button>
            </CardFooter>
          </Card>

          {auth.policy.canUsePersonalApiKeys && (
            <Card className="border-red-500/30 bg-bolt-elements-background-depth-2">
              <CardHeader>
                <div className="flex items-center mb-2">
                  <div className="i-ph-key-duotone w-5 h-5 text-red-500 dark:text-red-400 me-2" />
                  <CardTitle className="text-lg">حذف همه کلیدهای API</CardTitle>
                </div>
                <CardDescription>
                  حذف کلیدهای API ذخیره‌شده در این مرورگر. کلیدهای محیط سرور تغییر نمی‌کنند.
                </CardDescription>
              </CardHeader>
              <CardFooter>
                <Button
                  onClick={() => setShowDeleteAPIKeysConfirm(true)}
                  variant="destructive"
                  size="sm"
                  className="w-full justify-center"
                >
                  حذف همه کلیدهای API
                </Button>
              </CardFooter>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
