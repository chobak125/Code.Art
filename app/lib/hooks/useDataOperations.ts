import { generateId } from 'ai';
import { useState, useCallback } from 'react';
import { toast } from 'react-toastify';
import { useIndexedDB } from '~/lib/hooks/useIndexedDB';
import { getChatById, saveChat } from '~/lib/persistence/chats';
import { createChatWithNextId } from '~/lib/persistence/db';
import { ImportExportService } from '~/lib/services/importExportService';
import { ensureAuthSessionLoaded, isServerPersistenceActive } from '~/lib/stores/auth';

interface UseDataOperationsProps {
  /**
   * Callback to reload settings after import
   */
  onReloadSettings?: () => void;

  /**
   * Callback to reload chats after import
   */
  onReloadChats?: () => void;

  /**
   * Callback to reset settings to defaults
   */
  onResetSettings?: () => void;

  /**
   * Callback to reset chats
   */
  onResetChats?: () => void;

  /**
   * Custom database instance (optional)
   */
  customDb?: IDBDatabase;
}

/**
 * Hook for managing data operations in the DataTab
 */
export function useDataOperations({
  onReloadSettings,
  onReloadChats,
  onResetSettings,
  onResetChats,
  customDb,
}: UseDataOperationsProps = {}) {
  const { db: defaultDb } = useIndexedDB();

  // Use the custom database if provided, otherwise use the default
  const db = customDb || defaultDb;
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [progressMessage, setProgressMessage] = useState<string>('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [lastOperation, setLastOperation] = useState<{ type: string; data: any } | null>(null);

  /**
   * Show progress toast with percentage
   */
  const showProgress = useCallback((message: string, percent: number) => {
    setProgressMessage(message);
    setProgressPercent(percent);

    // Dismiss any existing progress toast before showing a new one
    toast.dismiss('progress-toast');

    toast.loading(`${message} (${percent}%)`, {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast', // Use the same ID for all progress messages
    });
  }, []);

  /**
   * Export all settings to a JSON file
   */
  const handleExportSettings = useCallback(async () => {
    setIsExporting(true);
    setProgressPercent(0);

    // Dismiss any existing toast first
    toast.dismiss('progress-toast');

    toast.loading('در حال آماده‌سازی خروجی تنظیمات...', {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast',
    });

    try {
      // Step 1: Export settings
      showProgress('در حال دریافت خروجی تنظیمات', 25);

      const settingsData = await ImportExportService.exportSettings();

      // Step 2: Create blob
      showProgress('در حال ساخت فایل', 50);

      const blob = new Blob([JSON.stringify(settingsData, null, 2)], {
        type: 'application/json',
      });

      // Step 3: Download file
      showProgress('در حال دانلود فایل', 75);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bolt-settings.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Step 4: Complete
      showProgress('در حال تکمیل خروجی', 100);

      // Dismiss progress toast before showing success toast
      toast.dismiss('progress-toast');

      toast.success('تنظیمات با موفقیت خروجی گرفته شد', {
        position: 'bottom-right',
        autoClose: 3000,
      });

      // Save operation for potential undo
      setLastOperation({ type: 'export-settings', data: settingsData });
    } catch (error) {
      console.error('Error exporting settings:', error);

      // Dismiss progress toast before showing error toast
      toast.dismiss('progress-toast');

      toast.error(`خروجی گرفتن از تنظیمات ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
        position: 'bottom-right',
        autoClose: 3000,
      });
    } finally {
      setIsExporting(false);
      setProgressPercent(0);
      setProgressMessage('');
    }
  }, [showProgress]);

  /**
   * Export selected settings categories to a JSON file
   * @param categoryIds Array of category IDs to export
   */
  const handleExportSelectedSettings = useCallback(
    async (categoryIds: string[]) => {
      if (!categoryIds || categoryIds.length === 0) {
        toast.error('هیچ دسته‌بندی تنظیمی انتخاب نشده است', {
          position: 'bottom-right',
          autoClose: 3000,
        });
        return;
      }

      setIsExporting(true);
      setProgressPercent(0);

      // Dismiss any existing toast first
      toast.dismiss('progress-toast');

      toast.loading(`در حال آماده‌سازی خروجی ${categoryIds.length} دسته‌بندی تنظیمات...`, {
        position: 'bottom-right',
        autoClose: 3000,
        toastId: 'progress-toast',
      });

      try {
        // Step 1: Export all settings
        showProgress('در حال دریافت خروجی تنظیمات', 20);

        const allSettings = await ImportExportService.exportSettings();

        // Step 2: Filter settings by category
        showProgress('در حال فیلتر دسته‌بندی‌های انتخاب‌شده', 40);

        const filteredSettings: Record<string, any> = {
          exportDate: allSettings.exportDate,
        };

        // Add selected categories to filtered settings
        categoryIds.forEach((category) => {
          if (allSettings[category]) {
            filteredSettings[category] = allSettings[category];
          }
        });

        // Step 3: Create blob
        showProgress('در حال ساخت فایل', 60);

        const blob = new Blob([JSON.stringify(filteredSettings, null, 2)], {
          type: 'application/json',
        });

        // Step 4: Download file
        showProgress('در حال دانلود فایل', 80);

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `bolt-settings-${categoryIds.join('-')}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        // Step 5: Complete
        showProgress('در حال تکمیل خروجی', 100);

        // Dismiss progress toast before showing success toast
        toast.dismiss('progress-toast');

        toast.success(`${categoryIds.length} دسته‌بندی تنظیمات با موفقیت خروجی گرفته شد`, {
          position: 'bottom-right',
          autoClose: 3000,
        });

        // Save operation for potential undo
        setLastOperation({
          type: 'export-selected-settings',
          data: { settings: filteredSettings, categories: categoryIds },
        });
      } catch (error) {
        console.error('Error exporting selected settings:', error);

        // Dismiss progress toast before showing error toast
        toast.dismiss('progress-toast');

        toast.error(`خروجی گرفتن از تنظیمات ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
          position: 'bottom-right',
          autoClose: 3000,
        });
      } finally {
        setIsExporting(false);
        setProgressPercent(0);
        setProgressMessage('');
      }
    },
    [showProgress],
  );

  /**
   * Export all chats to a JSON file
   */
  const handleExportAllChats = useCallback(async () => {
    await ensureAuthSessionLoaded();

    if (!db && !isServerPersistenceActive()) {
      toast.error('پایگاه داده در دسترس نیست', {
        position: 'bottom-right',
        autoClose: 3000,
      });
      return;
    }

    if (db) {
      console.log('Export: Using database', {
        name: db.name,
        version: db.version,
        objectStoreNames: Array.from(db.objectStoreNames),
      });
    }

    setIsExporting(true);
    setProgressPercent(0);

    // Dismiss any existing toast first
    toast.dismiss('progress-toast');

    toast.loading('در حال آماده‌سازی خروجی گفتگوها...', {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast',
    });

    try {
      // Step 1: Export chats
      showProgress('در حال دریافت گفتگوها از پایگاه داده', 25);

      if (db) {
        console.log('Database details:', {
          name: db.name,
          version: db.version,
          objectStoreNames: Array.from(db.objectStoreNames),
        });
      }

      // Use unified chat export (PostgreSQL server when authenticated, IndexedDB otherwise)
      const exportData = await ImportExportService.exportAllChats(db as IDBDatabase);

      console.log(`Preparing to export ${exportData.chats.length} chats`);

      // Step 2: Create blob
      showProgress('در حال ساخت فایل', 50);

      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: 'application/json',
      });

      // Step 3: Download file
      showProgress('در حال دانلود فایل', 75);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bolt-chats.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Step 4: Complete
      showProgress('در حال تکمیل خروجی', 100);

      // Dismiss progress toast before showing success toast
      toast.dismiss('progress-toast');

      toast.success(`${exportData.chats.length} گفتگو با موفقیت خروجی گرفته شد`, {
        position: 'bottom-right',
        autoClose: 3000,
      });

      // Save operation for potential undo
      setLastOperation({ type: 'export-chats', data: exportData });
    } catch (error) {
      console.error('Error exporting chats:', error);

      // Dismiss progress toast before showing error toast
      toast.dismiss('progress-toast');

      toast.error(`خروجی گرفتن از گفتگوها ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
        position: 'bottom-right',
        autoClose: 3000,
      });
    } finally {
      setIsExporting(false);
      setProgressPercent(0);
      setProgressMessage('');
    }
  }, [db, showProgress]);

  /**
   * Export selected chats to a JSON file
   * @param chatIds Array of chat IDs to export
   */
  const handleExportSelectedChats = useCallback(
    async (chatIds: string[]) => {
      await ensureAuthSessionLoaded();

      if (!db && !isServerPersistenceActive()) {
        toast.error('پایگاه داده در دسترس نیست', {
          position: 'bottom-right',
          autoClose: 3000,
        });
        return;
      }

      if (!chatIds || chatIds.length === 0) {
        toast.error('هیچ گفتگویی انتخاب نشده است', {
          position: 'bottom-right',
          autoClose: 3000,
        });
        return;
      }

      setIsExporting(true);
      setProgressPercent(0);

      // Dismiss any existing toast first
      toast.dismiss('progress-toast');

      toast.loading(`در حال آماده‌سازی خروجی ${chatIds.length} گفتگو...`, {
        position: 'bottom-right',
        autoClose: 3000,
        toastId: 'progress-toast',
      });

      try {
        // Step 1: Get chats from database
        showProgress('در حال دریافت گفتگوها از پایگاه داده', 25);

        const chats = await Promise.all(chatIds.map((id) => getChatById(db as IDBDatabase, id)));
        const filteredChats = chats.filter(Boolean); // Remove any null/undefined results

        console.log(`Retrieved ${filteredChats.length} chats for export`);

        // Create export data
        const exportData = {
          chats: filteredChats,
          exportDate: new Date().toISOString(),
        };

        // Step 2: Create blob
        showProgress('در حال ساخت فایل', 50);

        const blob = new Blob([JSON.stringify(exportData, null, 2)], {
          type: 'application/json',
        });

        // Step 3: Download file
        showProgress('در حال دانلود فایل', 75);

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'bolt-selected-chats.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        // Step 4: Complete
        showProgress('در حال تکمیل خروجی', 100);

        // Dismiss progress toast before showing success toast
        toast.dismiss('progress-toast');

        toast.success(`${filteredChats.length} گفتگو با موفقیت خروجی گرفته شد`, {
          position: 'bottom-right',
          autoClose: 3000,
        });

        // Save operation for potential undo
        setLastOperation({ type: 'export-selected-chats', data: { chatIds, chats: filteredChats } });
      } catch (error) {
        console.error('Error exporting selected chats:', error);

        // Dismiss progress toast before showing error toast
        toast.dismiss('progress-toast');

        toast.error(
          `خروجی گرفتن از گفتگوهای انتخاب‌شده ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`,
          {
            position: 'bottom-right',
            autoClose: 3000,
          },
        );
      } finally {
        setIsExporting(false);
        setProgressPercent(0);
        setProgressMessage('');
      }
    },
    [db, showProgress],
  );

  /**
   * Import settings from a JSON file
   * @param file The file to import
   */
  const handleImportSettings = useCallback(
    async (file: File) => {
      setIsImporting(true);
      setProgressPercent(0);

      // Dismiss any existing toast first
      toast.dismiss('progress-toast');

      toast.loading(`در حال وارد کردن تنظیمات از ${file.name}...`, {
        position: 'bottom-right',
        autoClose: 3000,
        toastId: 'progress-toast',
      });

      try {
        // Step 1: Read file
        showProgress('در حال خواندن فایل', 20);

        const fileContent = await file.text();

        // Step 2: Parse JSON
        showProgress('در حال پردازش داده‌های تنظیمات', 40);

        const importedData = JSON.parse(fileContent);

        // Step 3: Validate data
        showProgress('در حال اعتبارسنجی تنظیمات', 60);

        // Save current settings for potential undo
        const currentSettings = await ImportExportService.exportSettings();
        setLastOperation({ type: 'import-settings', data: { previous: currentSettings } });

        // Step 4: Import settings
        showProgress('در حال اعمال تنظیمات', 80);
        await ImportExportService.importSettings(importedData);

        // Step 5: Complete
        showProgress('در حال تکمیل ورود اطلاعات', 100);

        // Dismiss progress toast before showing success toast
        toast.dismiss('progress-toast');

        toast.success('تنظیمات با موفقیت وارد شد', {
          position: 'bottom-right',
          autoClose: 3000,
        });

        if (onReloadSettings) {
          onReloadSettings();
        }
      } catch (error) {
        console.error('Error importing settings:', error);

        // Dismiss progress toast before showing error toast
        toast.dismiss('progress-toast');

        toast.error(`وارد کردن تنظیمات ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
          position: 'bottom-right',
          autoClose: 3000,
        });
      } finally {
        setIsImporting(false);
        setProgressPercent(0);
        setProgressMessage('');
      }
    },
    [onReloadSettings, showProgress],
  );

  /**
   * Import chats from a JSON file
   * @param file The file to import
   */
  const handleImportChats = useCallback(
    async (file: File) => {
      await ensureAuthSessionLoaded();

      if (!db && !isServerPersistenceActive()) {
        toast.error('پایگاه داده در دسترس نیست', {
          position: 'bottom-right',
          autoClose: 3000,
        });
        return;
      }

      setIsImporting(true);
      setProgressPercent(0);

      // Dismiss any existing toast first
      toast.dismiss('progress-toast');

      toast.loading(`در حال وارد کردن گفتگوها از ${file.name}...`, {
        position: 'bottom-right',
        autoClose: 3000,
        toastId: 'progress-toast',
      });

      try {
        // Step 1: Read file
        showProgress('در حال خواندن فایل', 20);

        const fileContent = await file.text();

        // Step 2: Parse JSON and validate structure
        showProgress('در حال پردازش داده‌های گفتگو', 40);

        const importedData = JSON.parse(fileContent);

        if (!importedData.chats || !Array.isArray(importedData.chats)) {
          throw new Error('فرمت داده‌های گفتگو نامعتبر است: آرایه chats موجود یا معتبر نیست');
        }

        // Step 3: Validate each chat object
        showProgress('در حال اعتبارسنجی گفتگوها', 60);

        const validatedChats = importedData.chats.map((chat: any) => {
          if (!chat.id || !Array.isArray(chat.messages)) {
            throw new Error('فرمت گفتگو نامعتبر است: فیلدهای الزامی موجود نیستند');
          }

          // Ensure each message has required fields
          const validatedMessages = chat.messages.map((msg: any) => {
            if (!msg || typeof msg !== 'object' || !msg.role) {
              throw new Error('فرمت پیام نامعتبر است: فیلدهای الزامی موجود نیستند');
            }

            /*
             * v4 messages carry `content`; v5+ carry `parts`. Accept either so
             * imports survive the AI SDK migration.
             */
            const hasPayload = Boolean(msg.content) || (Array.isArray(msg.parts) && msg.parts.length > 0);

            if (!hasPayload) {
              throw new Error('فرمت پیام نامعتبر است: فیلدهای الزامی موجود نیستند');
            }

            /*
             * Copy every field through rather than a fixed key list, so parts,
             * annotations and attachments survive the round trip.
             */
            return {
              ...msg,
              id: msg.id || generateId(),
              timestamp: msg.timestamp || Date.now(),
            };
          });

          return {
            id: chat.id,
            description: chat.description || '',
            messages: validatedMessages,
            timestamp: chat.timestamp || new Date().toISOString(),
            urlId: chat.urlId || null,
            metadata: chat.metadata || null,
          };
        });

        // Step 4: Save current chats for potential undo
        showProgress('در حال آماده‌سازی تراکنش پایگاه داده', 70);

        const currentChats = await ImportExportService.exportAllChats(db as IDBDatabase);
        setLastOperation({ type: 'import-chats', data: { previous: currentChats } });

        // Step 5: Import chats (allocated safely per user when server persistence is active)
        showProgress(`در حال وارد کردن ${validatedChats.length} گفتگو`, 80);

        let processed = 0;

        if (isServerPersistenceActive()) {
          for (const chat of validatedChats) {
            await createChatWithNextId(
              db as IDBDatabase,
              chat.messages,
              chat.urlId || undefined,
              chat.description || undefined,
              chat.metadata || undefined,
              true,
            );
            processed++;

            if (processed % 5 === 0 || processed === validatedChats.length) {
              showProgress(
                `وارد شده: ${processed} از ${validatedChats.length} گفتگو`,
                80 + (processed / validatedChats.length) * 20,
              );
            }
          }
        } else {
          for (const chat of validatedChats) {
            await saveChat(db as IDBDatabase, chat);
            processed++;

            if (processed % 5 === 0 || processed === validatedChats.length) {
              showProgress(
                `وارد شده: ${processed} از ${validatedChats.length} گفتگو`,
                80 + (processed / validatedChats.length) * 20,
              );
            }
          }
        }

        // Step 6: Complete
        showProgress('در حال تکمیل ورود اطلاعات', 100);

        // Dismiss progress toast before showing success toast
        toast.dismiss('progress-toast');

        toast.success(`${validatedChats.length} گفتگو با موفقیت وارد شد`, {
          position: 'bottom-right',
          autoClose: 3000,
        });

        if (onReloadChats) {
          onReloadChats();
        }
      } catch (error) {
        console.error('Error importing chats:', error);

        // Dismiss progress toast before showing error toast
        toast.dismiss('progress-toast');

        toast.error(`وارد کردن گفتگوها ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
          position: 'bottom-right',
          autoClose: 3000,
        });
      } finally {
        setIsImporting(false);
        setProgressPercent(0);
        setProgressMessage('');
      }
    },
    [db, onReloadChats, showProgress],
  );

  /**
   * Import API keys from a JSON file
   * @param file The file to import
   */
  const handleImportAPIKeys = useCallback(
    async (file: File) => {
      setIsImporting(true);
      setProgressPercent(0);

      // Dismiss any existing toast first
      toast.dismiss('progress-toast');

      toast.loading(`در حال وارد کردن کلیدهای API از ${file.name}...`, {
        position: 'bottom-right',
        autoClose: 3000,
        toastId: 'progress-toast',
      });

      try {
        // Step 1: Read file
        showProgress('در حال خواندن فایل', 20);

        const fileContent = await file.text();

        // Step 2: Parse JSON
        showProgress('در حال پردازش کلیدهای API', 40);

        const importedData = JSON.parse(fileContent);

        // Step 3: Validate data
        showProgress('در حال اعتبارسنجی کلیدهای API', 60);

        // Get current API keys from cookies for potential undo
        const apiKeysStr = document.cookie.split(';').find((row) => row.trim().startsWith('apiKeys='));
        const currentApiKeys = apiKeysStr ? JSON.parse(decodeURIComponent(apiKeysStr.split('=')[1])) : {};
        setLastOperation({ type: 'import-api-keys', data: { previous: currentApiKeys } });

        // Step 4: Import API keys
        showProgress('در حال اعمال کلیدهای API', 80);

        const newKeys = ImportExportService.importAPIKeys(importedData);
        const apiKeysJson = JSON.stringify(newKeys);
        document.cookie = `apiKeys=${apiKeysJson}; path=/; max-age=31536000`;

        // Step 5: Complete
        showProgress('در حال تکمیل ورود اطلاعات', 100);

        // Dismiss progress toast before showing success toast
        toast.dismiss('progress-toast');

        // Count how many keys were imported
        const keyCount = Object.keys(newKeys).length;

        const newKeyCount = Object.keys(newKeys).filter(
          (key) => !currentApiKeys[key] || currentApiKeys[key] !== newKeys[key],
        ).length;

        toast.success(
          `${keyCount} کلید API با موفقیت وارد شد (${newKeyCount} جدید/بروزشده)\n` +
            'نکته: کلیدها در کوکی‌های مرورگر ذخیره می‌شوند. برای استفاده در سمت سرور، آن‌ها را به فایل .env.local اضافه کنید.',
          { position: 'bottom-right', autoClose: 5000 },
        );

        if (onReloadSettings) {
          onReloadSettings();
        }
      } catch (error) {
        console.error('Error importing API keys:', error);

        // Dismiss progress toast before showing error toast
        toast.dismiss('progress-toast');

        toast.error(`وارد کردن کلیدهای API ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
          position: 'bottom-right',
          autoClose: 3000,
        });
      } finally {
        setIsImporting(false);
        setProgressPercent(0);
        setProgressMessage('');
      }
    },
    [onReloadSettings, showProgress],
  );

  /**
   * Reset all settings to default values
   */
  const handleResetSettings = useCallback(async () => {
    setIsResetting(true);
    setProgressPercent(0);

    // Dismiss any existing toast first
    toast.dismiss('progress-toast');

    toast.loading('در حال بازنشانی تنظیمات...', {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast',
    });

    try {
      if (db) {
        // Step 1: Save current settings for potential undo
        showProgress('در حال پشتیبان‌گیری از تنظیمات فعلی', 25);

        const currentSettings = await ImportExportService.exportSettings();
        setLastOperation({ type: 'reset-settings', data: { previous: currentSettings } });

        // Step 2: Reset settings
        showProgress('در حال بازگرداندن تنظیمات به حالت پیش‌فرض', 50);
        await ImportExportService.resetAllSettings(db);

        // Step 3: Complete
        showProgress('در حال تکمیل بازنشانی', 100);

        // Dismiss progress toast before showing success toast
        toast.dismiss('progress-toast');

        toast.success('تنظیمات با موفقیت بازنشانی شد', {
          position: 'bottom-right',
          autoClose: 3000,
        });

        if (onResetSettings) {
          onResetSettings();
        }
      } else {
        // Dismiss progress toast before showing error toast
        toast.dismiss('progress-toast');

        toast.error('پایگاه داده در دسترس نیست', {
          position: 'bottom-right',
          autoClose: 3000,
        });
      }
    } catch (error) {
      console.error('Error resetting settings:', error);

      // Dismiss progress toast before showing error toast
      toast.dismiss('progress-toast');

      toast.error(`بازنشانی تنظیمات ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
        position: 'bottom-right',
        autoClose: 3000,
      });
    } finally {
      setIsResetting(false);
      setProgressPercent(0);
      setProgressMessage('');
    }
  }, [db, onResetSettings, showProgress]);

  /**
   * Reset all chats
   */
  const handleResetChats = useCallback(async () => {
    await ensureAuthSessionLoaded();

    if (!db && !isServerPersistenceActive()) {
      toast.error('پایگاه داده در دسترس نیست', {
        position: 'bottom-right',
        autoClose: 3000,
      });
      return;
    }

    setIsResetting(true);
    setProgressPercent(0);

    // Dismiss any existing toast first
    toast.dismiss('progress-toast');

    toast.loading('در حال حذف همه گفتگوها...', {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast',
    });

    try {
      // Step 1: Save current chats for potential undo
      showProgress('در حال پشتیبان‌گیری از گفتگوهای فعلی', 25);

      const currentChats = await ImportExportService.exportAllChats(db as IDBDatabase);
      setLastOperation({ type: 'reset-chats', data: { previous: currentChats } });

      // Step 2: Delete chats
      showProgress('در حال حذف گفتگوها از پایگاه داده', 50);
      await ImportExportService.deleteAllChats(db as IDBDatabase);

      // Step 3: Complete
      showProgress('در حال تکمیل حذف', 100);

      // Dismiss progress toast before showing success toast
      toast.dismiss('progress-toast');

      toast.success('همه گفتگوها با موفقیت حذف شدند', {
        position: 'bottom-right',
        autoClose: 3000,
      });

      if (onResetChats) {
        onResetChats();
      }
    } catch (error) {
      console.error('Error resetting chats:', error);

      // Dismiss progress toast before showing error toast
      toast.dismiss('progress-toast');

      toast.error(`حذف گفتگوها ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
        position: 'bottom-right',
        autoClose: 3000,
      });
    } finally {
      setIsResetting(false);
      setProgressPercent(0);
      setProgressMessage('');
    }
  }, [db, onResetChats, showProgress]);

  /**
   * Download API keys template
   */
  const handleDownloadTemplate = useCallback(async () => {
    setIsDownloadingTemplate(true);
    setProgressPercent(0);

    // Dismiss any existing toast first
    toast.dismiss('progress-toast');

    toast.loading('در حال ایجاد قالب کلیدهای API...', {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast',
    });

    try {
      // Step 1: Create template
      showProgress('در حال ساخت قالب', 50);

      const templateData = ImportExportService.createAPIKeysTemplate();

      // Step 2: Download file
      showProgress('در حال دانلود قالب', 75);

      const blob = new Blob([JSON.stringify(templateData, null, 2)], {
        type: 'application/json',
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bolt-api-keys-template.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Step 3: Complete
      showProgress('در حال تکمیل دانلود', 100);

      // Dismiss progress toast before showing success toast
      toast.dismiss('progress-toast');

      toast.success('قالب با موفقیت دانلود شد', {
        position: 'bottom-right',
        autoClose: 3000,
      });
    } catch (error) {
      console.error('Error downloading template:', error);

      // Dismiss progress toast before showing error toast
      toast.dismiss('progress-toast');

      toast.error(`دانلود قالب ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
        position: 'bottom-right',
        autoClose: 3000,
      });
    } finally {
      setIsDownloadingTemplate(false);
      setProgressPercent(0);
      setProgressMessage('');
    }
  }, [showProgress]);

  /**
   * Export API keys to a JSON file
   */
  const handleExportAPIKeys = useCallback(async () => {
    setIsExporting(true);
    setProgressPercent(0);

    // Dismiss any existing toast first
    toast.dismiss('progress-toast');

    toast.loading('در حال خروجی گرفتن از کلیدهای API...', {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast',
    });

    try {
      // Step 1: Get API keys from all sources
      showProgress('در حال دریافت کلیدهای API', 25);

      // Create a fetch request to get API keys from server
      const response = await fetch('/api/export-api-keys');

      if (!response.ok) {
        throw new Error('دریافت کلیدهای API از سرور ناموفق بود');
      }

      const apiKeys = await response.json();

      // Step 2: Create blob
      showProgress('در حال ساخت فایل', 50);

      const blob = new Blob([JSON.stringify(apiKeys, null, 2)], {
        type: 'application/json',
      });

      // Step 3: Download file
      showProgress('در حال دانلود فایل', 75);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bolt-api-keys.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Step 4: Complete
      showProgress('در حال تکمیل خروجی', 100);

      // Dismiss progress toast before showing success toast
      toast.dismiss('progress-toast');

      toast.success('کلیدهای API با موفقیت خروجی گرفته شدند', {
        position: 'bottom-right',
        autoClose: 3000,
      });

      // Save operation for potential undo
      setLastOperation({ type: 'export-api-keys', data: apiKeys });
    } catch (error) {
      console.error('Error exporting API keys:', error);

      // Dismiss progress toast before showing error toast
      toast.dismiss('progress-toast');

      toast.error(
        `خروجی گرفتن از کلیدهای API ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`,
        {
          position: 'bottom-right',
          autoClose: 3000,
        },
      );
    } finally {
      setIsExporting(false);
      setProgressPercent(0);
      setProgressMessage('');
    }
  }, [showProgress]);

  /**
   * Undo the last operation if possible
   */
  const handleUndo = useCallback(async () => {
    if (!lastOperation || (!db && !isServerPersistenceActive())) {
      toast.error('موردی برای بازگردانی (Undo) وجود ندارد', {
        position: 'bottom-right',
        autoClose: 3000,
      });
      return;
    }

    // Dismiss any existing toast first
    toast.dismiss('progress-toast');

    toast.loading('در حال پردازش عملیات بازگردانی...', {
      position: 'bottom-right',
      autoClose: 3000,
      toastId: 'progress-toast',
    });

    try {
      switch (lastOperation.type) {
        case 'import-settings': {
          // Restore previous settings
          await ImportExportService.importSettings(lastOperation.data.previous);

          // Dismiss progress toast before showing success toast
          toast.dismiss('progress-toast');

          toast.success('عملیات با موفقیت بازگردانی شد', {
            position: 'bottom-right',
            autoClose: 3000,
          });

          if (onReloadSettings) {
            onReloadSettings();
          }

          break;
        }

        case 'import-chats': {
          // Delete imported chats and restore previous state
          await ImportExportService.deleteAllChats(db as IDBDatabase);

          // Reimport previous chats
          for (const chat of lastOperation.data.previous.chats) {
            await saveChat(db as IDBDatabase, chat);
          }

          // Dismiss progress toast before showing success toast
          toast.dismiss('progress-toast');

          toast.success('عملیات با موفقیت بازگردانی شد', {
            position: 'bottom-right',
            autoClose: 3000,
          });

          if (onReloadChats) {
            onReloadChats();
          }

          break;
        }

        case 'reset-settings': {
          // Restore previous settings
          await ImportExportService.importSettings(lastOperation.data.previous);

          // Dismiss progress toast before showing success toast
          toast.dismiss('progress-toast');

          toast.success('عملیات با موفقیت بازگردانی شد', {
            position: 'bottom-right',
            autoClose: 3000,
          });

          if (onReloadSettings) {
            onReloadSettings();
          }

          break;
        }

        case 'reset-chats': {
          // Restore previous chats
          for (const chat of lastOperation.data.previous.chats) {
            await saveChat(db as IDBDatabase, chat);
          }

          // Dismiss progress toast before showing success toast
          toast.dismiss('progress-toast');

          toast.success('عملیات با موفقیت بازگردانی شد', {
            position: 'bottom-right',
            autoClose: 3000,
          });

          if (onReloadChats) {
            onReloadChats();
          }

          break;
        }

        case 'import-api-keys': {
          // Restore previous API keys
          const previousAPIKeys = lastOperation.data.previous;
          const newKeys = ImportExportService.importAPIKeys(previousAPIKeys);
          const apiKeysJson = JSON.stringify(newKeys);
          document.cookie = `apiKeys=${apiKeysJson}; path=/; max-age=31536000`;

          // Dismiss progress toast before showing success toast
          toast.dismiss('progress-toast');

          toast.success('عملیات با موفقیت بازگردانی شد', {
            position: 'bottom-right',
            autoClose: 3000,
          });

          if (onReloadSettings) {
            onReloadSettings();
          }

          break;
        }

        default:
          // Dismiss progress toast before showing error toast
          toast.dismiss('progress-toast');

          toast.error('امکان بازگردانی این عملیات وجود ندارد', {
            position: 'bottom-right',
            autoClose: 3000,
          });
      }

      // Clear the last operation after undoing
      setLastOperation(null);
    } catch (error) {
      console.error('Error undoing operation:', error);

      // Dismiss progress toast before showing error toast
      toast.dismiss('progress-toast');

      toast.error(`بازگردانی ناموفق بود: ${error instanceof Error ? error.message : 'خطای ناشناخته'}`, {
        position: 'bottom-right',
        autoClose: 3000,
      });
    }
  }, [lastOperation, db, onReloadSettings, onReloadChats]);

  return {
    isExporting,
    isImporting,
    isResetting,
    isDownloadingTemplate,
    progressMessage,
    progressPercent,
    lastOperation,
    handleExportSettings,
    handleExportSelectedSettings,
    handleExportAllChats,
    handleExportSelectedChats,
    handleImportSettings,
    handleImportChats,
    handleImportAPIKeys,
    handleResetSettings,
    handleResetChats,
    handleDownloadTemplate,
    handleExportAPIKeys,
    handleUndo,
  };
}
