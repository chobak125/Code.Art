import { useStore } from '@nanostores/react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { chatId } from '~/lib/persistence/useChatHistory';
import {
  deprovisionProjectDb,
  projectDbStore,
  provisionProjectDb,
  refreshProjectDbStatus,
  syncProjectDbEnv,
} from '~/lib/stores/projectDb';
import { classNames } from '~/utils/classNames';

interface TableColumn {
  name: string;
  dataType: string;
  isNullable: boolean;
  defaultValue: string | null;
}

interface TableInfo {
  name: string;
  estimatedRows: number;
  columns: TableColumn[];
}

interface SqlResult {
  command: string;
  rowCount: number;
  columns: string[];
  rows: Record<string, unknown>[];
  durationMs: number;
}

interface EnvEntry {
  key: string;
  value: string;
  sensitive: boolean;
}

type DbModalTab = 'status' | 'tables' | 'sql' | 'env';

const SAMPLE_SQL = `/* نمونه ساخت جدول یادداشت‌ها */
CREATE TABLE IF NOT EXISTS notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

SELECT * FROM notes ORDER BY created_at DESC LIMIT 20;`;

export function ProjectDatabaseModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const projectDb = useStore(projectDbStore);
  const currentChatId = useStore(chatId);
  const activeWs = currentChatId || projectDb.workspaceId || 'default';

  const [activeTab, setActiveTab] = useState<DbModalTab>('status');
  const [busy, setBusy] = useState(false);
  const [revealDsn, setRevealDsn] = useState(false);
  const [confirmDrop, setConfirmDrop] = useState(false);

  // Tables state
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [tableRows, setTableRows] = useState<{ columns: string[]; rows: Record<string, unknown>[] } | null>(null);
  const [tablesLoading, setTablesLoading] = useState(false);

  // SQL Runner state
  const [sqlInput, setSqlInput] = useState(SAMPLE_SQL);
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlResult, setSqlResult] = useState<SqlResult | null>(null);
  const [sqlError, setSqlError] = useState<string | null>(null);

  // Env state
  const [envEntries, setEnvEntries] = useState<EnvEntry[]>([]);
  const [envReveal, setEnvReveal] = useState(false);
  const [newEnvKey, setNewEnvKey] = useState('');
  const [newEnvValue, setNewEnvValue] = useState('');
  const [envSaving, setEnvSaving] = useState(false);

  const loadTables = useCallback(async () => {
    if (!projectDb.database) {
      setTables([]);
      return;
    }

    setTablesLoading(true);

    try {
      const res = await fetch(`/api/project-db/tables?workspaceId=${encodeURIComponent(activeWs)}`, {
        credentials: 'same-origin',
      });

      const data = (await res.json()) as { tables?: TableInfo[] };
      setTables(data.tables || []);
    } catch {
      /* ignore */
    } finally {
      setTablesLoading(false);
    }
  }, [activeWs, projectDb.database]);

  const loadTablePreview = useCallback(
    async (tableName: string) => {
      setSelectedTable(tableName);
      setTablesLoading(true);

      try {
        const res = await fetch(
          `/api/project-db/tables?workspaceId=${encodeURIComponent(activeWs)}&table=${encodeURIComponent(tableName)}&limit=50`,
          { credentials: 'same-origin' },
        );

        const data = (await res.json()) as { columns?: string[]; rows?: Record<string, unknown>[] };
        setTableRows({ columns: data.columns || [], rows: data.rows || [] });
      } catch {
        setTableRows(null);
      } finally {
        setTablesLoading(false);
      }
    },
    [activeWs],
  );

  const loadEnvVars = useCallback(
    async (reveal = envReveal) => {
      try {
        const res = await fetch(
          `/api/project-db/env?workspaceId=${encodeURIComponent(activeWs)}${reveal ? '&reveal=1' : ''}`,
          { credentials: 'same-origin' },
        );

        const data = (await res.json()) as { entries?: EnvEntry[] };
        setEnvEntries(data.entries || []);
      } catch {
        /* ignore */
      }
    },
    [activeWs, envReveal],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    void refreshProjectDbStatus(activeWs, revealDsn);

    if (activeTab === 'tables') {
      void loadTables();
    } else if (activeTab === 'env') {
      void loadEnvVars(envReveal);
    }
  }, [open, activeWs, activeTab, revealDsn, envReveal, loadTables, loadEnvVars]);

  const handleProvision = async () => {
    setBusy(true);

    try {
      await provisionProjectDb(activeWs);
      toast.success('دیتابیس داخلی اختصاصی با موفقیت ساخته شد و به .env اضافه گردید.');
      void loadEnvVars(envReveal);
      void loadTables();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'خطا در ساخت دیتابیس داخلی');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncEnv = async () => {
    setBusy(true);

    try {
      await syncProjectDbEnv(activeWs);
      toast.success('متغیرهای DATABASE_URL و کلیدهای دسترسی مجدداً در .env ذخیره شدند.');
      void loadEnvVars(envReveal);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'همگام‌سازی ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeprovision = async () => {
    setBusy(true);

    try {
      await deprovisionProjectDb(activeWs);
      setConfirmDrop(false);
      setTables([]);
      setTableRows(null);
      setSqlResult(null);
      toast.info('دیتابیس داخلی پروژه حذف شد.');
      void loadEnvVars(envReveal);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'حذف دیتابیس ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunSql = async () => {
    if (!sqlInput.trim()) {
      return;
    }

    setSqlRunning(true);
    setSqlError(null);

    try {
      const res = await fetch('/api/project-db/query', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: activeWs, sql: sqlInput }),
      });

      const data = (await res.json()) as { ok?: boolean; result?: SqlResult; message?: string };

      if (!res.ok || !data.ok || !data.result) {
        setSqlError(data.message || 'اجرای کوئری با خطا مواجه شد.');
        return;
      }

      setSqlResult(data.result);
      void loadTables();
    } catch (error) {
      setSqlError(error instanceof Error ? error.message : 'خطای ارتباط با سرور');
    } finally {
      setSqlRunning(false);
    }
  };

  const handleSaveEnvVar = async () => {
    if (!newEnvKey.trim()) {
      toast.error('نام متغیر را وارد کنید.');
      return;
    }

    setEnvSaving(true);

    try {
      const res = await fetch('/api/project-db/env', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: activeWs,
          action: 'set',
          key: newEnvKey.trim(),
          value: newEnvValue,
        }),
      });

      const data = (await res.json()) as { ok?: boolean; message?: string };

      if (!res.ok || !data.ok) {
        toast.error(data.message || 'ذخیره متغیر ناموفق بود.');
        return;
      }

      setNewEnvKey('');
      setNewEnvValue('');
      toast.success('متغیر محیطی در فایل .env پروژه ذخیره شد.');
      void loadEnvVars(envReveal);
    } finally {
      setEnvSaving(false);
    }
  };

  const handleDeleteEnvVar = async (key: string) => {
    const res = await fetch('/api/project-db/env', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: activeWs, action: 'delete', key }),
    });

    if (res.ok) {
      toast.info(`متغیر ${key} حذف شد.`);
      void loadEnvVars(envReveal);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} کپی شد.`);
    } catch {
      toast.error('کپی در کلیپ‌بورد انجام نشد.');
    }
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[260]" />
        <RadixDialog.Content
          dir="rtl"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[265] w-[94vw] max-w-4xl max-h-[86vh] flex flex-col rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2">
            <div className="flex items-center gap-2.5">
              <div className="i-ph:database text-xl text-emerald-500" />
              <div>
                <RadixDialog.Title className="text-sm font-semibold">
                  دیتابیس داخلی اختصاصی CodeArt (PostgreSQL)
                </RadixDialog.Title>
                <p className="text-xs text-bolt-elements-textSecondary">
                  میزبانی‌شده روی سرور شخصی شما • ایزوله‌سازی کامل برای هر پروژه
                </p>
              </div>
            </div>
            <RadixDialog.Close asChild>
              <button
                type="button"
                aria-label="بستن"
                className="p-1.5 rounded-lg text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3"
              >
                <div className="i-ph:x text-lg" />
              </button>
            </RadixDialog.Close>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 px-5 pt-2.5 border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 text-xs">
            {(
              [
                ['status', 'وضعیت و اتصال', 'i-ph:plug-charging'],
                ['tables', 'جداول و داده‌ها', 'i-ph:table'],
                ['sql', 'اجرای کوئری SQL', 'i-ph:terminal'],
                ['env', 'متغیرهای env.', 'i-ph:key'],
              ] as const
            ).map(([tabKey, label, icon]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={classNames(
                  'flex items-center gap-1.5 px-3 py-2 border-b-2 transition-colors',
                  activeTab === tabKey
                    ? 'border-emerald-500 text-emerald-500 font-medium'
                    : 'border-transparent text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary',
                )}
              >
                <div className={icon} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
            {activeTab === 'status' && (
              <div className="space-y-4">
                {!projectDb.configured ? (
                  <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-400">
                    متغیر <span dir="ltr">DATABASE_URL</span> یا <span dir="ltr">PROJECT_DB_ADMIN_URL</span> در تنظیمات
                    سرور تعریف نشده است. پس از تنظیم PostgreSQL در سرور، دیتابیس داخلی برای تمام پروژه‌ها در دسترس قرار
                    می‌گیرد.
                  </div>
                ) : !projectDb.database ? (
                  <div className="p-5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-3">
                    <div className="font-medium">هنوز دیتابیس داخلی برای این پروژه ساخته نشده است</div>
                    <p className="text-xs text-bolt-elements-textSecondary leading-relaxed">
                      با فعال‌سازی دیتابیس داخلی، سرور CodeArt به‌صورت خودکار یک دیتابیس و نقش کاربری اختصاصی در
                      PostgreSQL ایجاد کرده و متغیرهای <span dir="ltr">DATABASE_URL</span> و{' '}
                      <span dir="ltr">VITE_CODEART_DB_*</span> را داخل فایل <span dir="ltr">.env</span> کانتینر پروژه
                      تزریق می‌کند.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleProvision}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-50"
                    >
                      {busy ? 'در حال ایجاد دیتابیس...' : 'راه‌اندازی دیتابیس داخلی برای این پروژه'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2">
                        <div className="text-xs text-bolt-elements-textSecondary mb-1">نام دیتابیس اختصاصی</div>
                        <div dir="ltr" className="font-mono text-xs text-bolt-elements-textPrimary">
                          {projectDb.database.dbName}
                        </div>
                      </div>
                      <div className="p-3.5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2">
                        <div className="text-xs text-bolt-elements-textSecondary mb-1">نقش دسترسی محدود</div>
                        <div dir="ltr" className="font-mono text-xs text-bolt-elements-textPrimary">
                          {projectDb.database.dbUser}
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-bolt-elements-textSecondary">
                          رشته اتصال داخل کانتینر (<span dir="ltr">DATABASE_URL</span>)
                        </span>
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setRevealDsn((v) => !v)}
                            className="text-emerald-500 hover:underline"
                          >
                            {revealDsn ? 'مخفی‌سازی' : 'نمایش رمز'}
                          </button>
                          {projectDb.database.containerDsn && (
                            <button
                              type="button"
                              onClick={() => copyText(projectDb.database!.containerDsn!, 'DATABASE_URL')}
                              className="text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
                            >
                              کپی
                            </button>
                          )}
                        </div>
                      </div>
                      <div
                        dir="ltr"
                        className="p-2.5 rounded-lg bg-bolt-elements-background-depth-3 font-mono text-xs break-all"
                      >
                        {revealDsn && projectDb.database.containerDsn
                          ? projectDb.database.containerDsn
                          : projectDb.database.maskedDsn}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-bolt-elements-textSecondary">کلید دسترسی REST پروژه</span>
                        <button
                          type="button"
                          onClick={() => copyText(projectDb.database!.apiKey, 'کلید REST')}
                          className="text-emerald-500 hover:underline"
                        >
                          کپی کلید
                        </button>
                      </div>
                      <div
                        dir="ltr"
                        className="p-2.5 rounded-lg bg-bolt-elements-background-depth-3 font-mono text-xs break-all"
                      >
                        {projectDb.database.apiKey}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSyncEnv}
                        className="px-3.5 py-2 rounded-lg border border-bolt-elements-borderColor hover:bg-bolt-elements-background-depth-3 text-xs font-medium"
                      >
                        تزریق مجدد متغیرها به فایل env.
                      </button>

                      {!confirmDrop ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDrop(true)}
                          className="px-3.5 py-2 rounded-lg border border-red-500/40 text-red-500 hover:bg-red-500/10 text-xs"
                        >
                          حذف دیتابیس پروژه
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-red-400">تمام جداول و داده‌ها پاک می‌شوند. مطمئنید؟</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleDeprovision}
                            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs"
                          >
                            تأیید حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDrop(false)}
                            className="px-3 py-1.5 rounded-lg bg-bolt-elements-background-depth-3 text-xs"
                          >
                            انصراف
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'tables' && (
              <div className="space-y-4">
                {!projectDb.database ? (
                  <div className="text-xs text-bolt-elements-textSecondary">
                    ابتدا از تب «وضعیت و اتصال» دیتابیس داخلی را راه‌اندازی کنید.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 min-h-[280px]">
                    <div className="border border-bolt-elements-borderColor rounded-xl bg-bolt-elements-background-depth-2 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">جداول دیتابیس ({tables.length})</span>
                        <button type="button" onClick={loadTables} className="text-xs text-emerald-500 hover:underline">
                          بروزرسانی
                        </button>
                      </div>
                      {tablesLoading && tables.length === 0 ? (
                        <div className="text-xs text-bolt-elements-textSecondary py-4">در حال بارگذاری...</div>
                      ) : tables.length === 0 ? (
                        <div className="text-xs text-bolt-elements-textSecondary py-4">
                          هنوز جدولی ساخته نشده است. از تب SQL یا هوش مصنوعی جدول بسازید.
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {tables.map((tbl) => (
                            <button
                              key={tbl.name}
                              type="button"
                              onClick={() => loadTablePreview(tbl.name)}
                              className={classNames(
                                'w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors',
                                selectedTable === tbl.name
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'hover:bg-bolt-elements-background-depth-3',
                              )}
                            >
                              <span dir="ltr" className="font-mono truncate">
                                {tbl.name}
                              </span>
                              <span className="text-bolt-elements-textSecondary">{tbl.estimatedRows} ردیف</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="md:col-span-2 border border-bolt-elements-borderColor rounded-xl bg-bolt-elements-background-depth-2 p-3 overflow-auto">
                      {!selectedTable ? (
                        <div className="text-xs text-bolt-elements-textSecondary py-8 text-center">
                          یک جدول از لیست انتخاب کنید تا ستون‌ها و ردیف‌ها نمایش داده شوند.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span dir="ltr" className="font-mono text-xs font-semibold text-emerald-400">
                              public.{selectedTable}
                            </span>
                            <span className="text-xs text-bolt-elements-textSecondary">
                              {tableRows?.rows.length || 0} ردیف نمایش‌داده‌شده
                            </span>
                          </div>
                          {tableRows && tableRows.columns.length > 0 ? (
                            <div
                              dir="ltr"
                              className="overflow-x-auto border border-bolt-elements-borderColor rounded-lg"
                            >
                              <table className="w-full text-left font-mono text-xs">
                                <thead className="bg-bolt-elements-background-depth-3">
                                  <tr>
                                    {tableRows.columns.map((col) => (
                                      <th key={col} className="px-2.5 py-1.5 border-b border-bolt-elements-borderColor">
                                        {col}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {tableRows.rows.map((row, idx) => (
                                    <tr key={idx} className="border-b border-bolt-elements-borderColor/60">
                                      {tableRows.columns.map((col) => (
                                        <td key={col} className="px-2.5 py-1.5 max-w-[220px] truncate">
                                          {row[col] === null
                                            ? 'NULL'
                                            : typeof row[col] === 'object'
                                              ? JSON.stringify(row[col])
                                              : String(row[col])}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div className="text-xs text-bolt-elements-textSecondary">
                              ردیفی در این جدول وجود ندارد.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'sql' && (
              <div className="space-y-3">
                {!projectDb.database ? (
                  <div className="text-xs text-bolt-elements-textSecondary">
                    ابتدا از تب «وضعیت و اتصال» دیتابیس داخلی را راه‌اندازی کنید.
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-bolt-elements-textSecondary">
                        اجرای مستقیم SQL با دسترسی ایزوله پروژه ({projectDb.database.dbUser})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSqlInput(SAMPLE_SQL)}
                        className="text-emerald-500 hover:underline"
                      >
                        درج نمونه کوئری
                      </button>
                    </div>
                    <textarea
                      dir="ltr"
                      value={sqlInput}
                      onChange={(e) => setSqlInput(e.target.value)}
                      rows={7}
                      className="w-full rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-3 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        disabled={sqlRunning}
                        onClick={handleRunSql}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-50"
                      >
                        {sqlRunning ? 'در حال اجرا...' : 'اجرای کوئری SQL'}
                      </button>
                      {sqlResult && (
                        <span className="text-xs text-bolt-elements-textSecondary">
                          دستور {sqlResult.command} • {sqlResult.rowCount} ردیف • {sqlResult.durationMs} میلی‌ثانیه
                        </span>
                      )}
                    </div>
                    {sqlError && (
                      <div
                        dir="ltr"
                        className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400 font-mono text-xs"
                      >
                        {sqlError}
                      </div>
                    )}
                    {sqlResult && sqlResult.columns.length > 0 && (
                      <div dir="ltr" className="overflow-x-auto border border-bolt-elements-borderColor rounded-lg">
                        <table className="w-full text-left font-mono text-xs">
                          <thead className="bg-bolt-elements-background-depth-3">
                            <tr>
                              {sqlResult.columns.map((c) => (
                                <th key={c} className="px-2.5 py-1.5 border-b border-bolt-elements-borderColor">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {sqlResult.rows.map((r, i) => (
                              <tr key={i} className="border-b border-bolt-elements-borderColor/60">
                                {sqlResult.columns.map((c) => (
                                  <td key={c} className="px-2.5 py-1.5 max-w-[240px] truncate">
                                    {r[c] === null
                                      ? 'NULL'
                                      : typeof r[c] === 'object'
                                        ? JSON.stringify(r[c])
                                        : String(r[c])}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'env' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-bolt-elements-textSecondary">متغیرهای فایل .env درون پروژه</span>
                  <button
                    type="button"
                    onClick={() => setEnvReveal((v) => !v)}
                    className="text-emerald-500 hover:underline"
                  >
                    {envReveal ? 'مخفی‌سازی مقادیر محرمانه' : 'نمایش مقادیر کامل'}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    dir="ltr"
                    type="text"
                    placeholder="KEY_NAME"
                    value={newEnvKey}
                    onChange={(e) => setNewEnvKey(e.target.value)}
                    className="sm:w-56 px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 font-mono text-xs"
                  />
                  <input
                    dir="ltr"
                    type="text"
                    placeholder="value"
                    value={newEnvValue}
                    onChange={(e) => setNewEnvValue(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={envSaving}
                    onClick={handleSaveEnvVar}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                  >
                    افزودن / بروزرسانی
                  </button>
                </div>

                <div className="space-y-1.5">
                  {envEntries.length === 0 ? (
                    <div className="text-xs text-bolt-elements-textSecondary py-4">
                      فایل env. این پروژه هنوز خالی است.
                    </div>
                  ) : (
                    envEntries.map((item) => (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 text-xs"
                      >
                        <div dir="ltr" className="font-mono flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-semibold text-emerald-400 shrink-0">{item.key}=</span>
                          <span className="truncate text-bolt-elements-textSecondary">{item.value}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteEnvVar(item.key)}
                          className="text-red-400 hover:text-red-500 shrink-0"
                        >
                          حذف
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
