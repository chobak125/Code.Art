import { useStore } from '@nanostores/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { toast } from 'react-toastify';
import { chatId } from '~/lib/persistence/useChatHistory';
import { projectDbStore, provisionProjectDb } from '~/lib/stores/projectDb';
import type { ProjectDatabaseAlert } from '~/types/actions';
import { classNames } from '~/utils/classNames';

interface Props {
  alert: ProjectDatabaseAlert;
  clearAlert: () => void;
  postMessage: (message: string) => void;
}

export function ProjectDatabaseChatAlert({ alert, clearAlert, postMessage }: Props) {
  const { content, description } = alert;
  const projectDb = useStore(projectDbStore);
  const currentChatId = useStore(chatId);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(true);

  const activeWs = currentChatId || projectDb.workspaceId || 'default';
  const isProvisioned = Boolean(projectDb.database);

  const title = isProvisioned ? 'اجرای کوئری دیتابیس داخلی' : 'نیاز به راه‌اندازی دیتابیس داخلی';

  const message = isProvisioned
    ? 'تغییرات SQL پیشنهادی را بررسی کرده و روی دیتابیس اختصاصی این پروژه اعمال کنید.'
    : 'دیتابیس داخلی (PostgreSQL) این پروژه هنوز فعال نیست. با یک کلیک آن را بسازید یا مدیریت کنید.';

  const handleProvisionAndApply = async () => {
    setIsExecuting(true);

    try {
      await provisionProjectDb(activeWs);
      toast.success('دیتابیس داخلی پروژه ایجاد و به فایل .env تزریق شد.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'راه‌اندازی دیتابیس ناموفق بود.');
    } finally {
      setIsExecuting(false);
    }
  };

  const executeInternalSql = async (sql: string) => {
    if (!sql.trim()) {
      clearAlert();
      return;
    }

    setIsExecuting(true);

    try {
      const response = await fetch('/api/project-db/query', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          workspaceId: activeWs,
          sql,
        }),
      });

      const data = (await response.json()) as { ok?: boolean; message?: string };

      if (!response.ok || !data.ok) {
        throw new Error(data.message || response.statusText);
      }

      toast.success('دستور SQL با موفقیت روی دیتابیس داخلی اجرا شد.');
      clearAlert();
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      postMessage(`*خطا در اجرای دستور SQL روی دیتابیس داخلی — لطفاً اصلاح کنید:*\n\`\`\`\n${errMsg}\n\`\`\`\n`);
    } finally {
      setIsExecuting(false);
    }
  };

  const cleanSqlContent = (sql: string) => {
    if (!sql) {
      return '';
    }

    return sql
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(--).*$/gm, '')
      .split(';')
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0)
      .join(';\n\n');
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -20 }}
        transition={{ duration: 0.25 }}
        className="max-w-chat rounded-lg border-s-2 border-s-emerald-500 border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2"
      >
        <div className="p-4 pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="i-ph:database text-emerald-500 text-lg" />
            <h3 className="text-sm font-medium text-emerald-500">{title}</h3>
          </div>
          <button
            type="button"
            onClick={() => document.dispatchEvent(new CustomEvent('open-project-db-modal'))}
            className="text-xs text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary underline"
          >
            مدیریت دیتابیس
          </button>
        </div>

        <div className="px-4">
          {!isProvisioned ? (
            <div className="p-3 rounded-md bg-bolt-elements-background-depth-3 text-sm text-bolt-elements-textPrimary">
              برای اجرای این دستور SQL، ابتدا دیتابیس داخلی اختصاصی این پروژه را فعال کنید.
            </div>
          ) : (
            <>
              <div
                className="flex items-center p-2 rounded-md bg-bolt-elements-background-depth-3 cursor-pointer"
                onClick={() => setIsCollapsed(!isCollapsed)}
              >
                <div className="i-ph:database text-bolt-elements-textPrimary me-2" />
                <span className="text-sm text-bolt-elements-textPrimary flex-grow">
                  {description || 'اجرای تغییرات ساختار دیتابیس'}
                </span>
                <div
                  className={`i-ph:caret-up text-bolt-elements-textPrimary transition-transform ${isCollapsed ? 'rotate-180' : ''}`}
                />
              </div>

              {!isCollapsed && content && (
                <div
                  dir="ltr"
                  className="mt-2 p-3 bg-bolt-elements-background-depth-4 rounded-md overflow-auto max-h-60 font-mono text-xs text-bolt-elements-textSecondary"
                >
                  <pre>{cleanSqlContent(content)}</pre>
                </div>
              )}
            </>
          )}
        </div>

        <div className="p-4">
          <p className="text-sm text-bolt-elements-textSecondary mb-4">{message}</p>

          <div className="flex gap-2">
            {!isProvisioned ? (
              <button
                type="button"
                onClick={handleProvisionAndApply}
                disabled={isExecuting}
                className={classNames(
                  'px-3 py-2 rounded-md text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5',
                  isExecuting && 'opacity-70 cursor-not-allowed',
                )}
              >
                {isExecuting ? 'در حال راه‌اندازی...' : 'راه‌اندازی دیتابیس داخلی'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => executeInternalSql(content)}
                disabled={isExecuting}
                className={classNames(
                  'px-3 py-2 rounded-md text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5',
                  isExecuting && 'opacity-70 cursor-not-allowed',
                )}
              >
                {isExecuting ? 'در حال اجرا...' : 'اعمال روی دیتابیس'}
              </button>
            )}
            <button
              type="button"
              onClick={clearAlert}
              disabled={isExecuting}
              className={classNames(
                'px-3 py-2 rounded-md text-sm font-medium bg-bolt-elements-background-depth-3 hover:bg-bolt-elements-background-depth-4 text-bolt-elements-textSecondary',
                isExecuting && 'opacity-70 cursor-not-allowed',
              )}
            >
              بستن
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
