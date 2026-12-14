import { useStore } from '@nanostores/react';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import {
  deprovisionProjectDb,
  projectDbStore,
  provisionProjectDb,
  refreshProjectDbStatus,
  syncProjectDbEnv,
} from '~/lib/stores/projectDb';
import { classNames } from '~/utils/classNames';

export default function ProjectDatabaseTab() {
  const projectDb = useStore(projectDbStore);
  const [busy, setBusy] = useState(false);
  const [confirmDrop, setConfirmDrop] = useState(false);

  useEffect(() => {
    void refreshProjectDbStatus(projectDb.workspaceId);
  }, [projectDb.workspaceId]);

  const handleProvision = async () => {
    setBusy(true);

    try {
      await provisionProjectDb(projectDb.workspaceId);
      toast.success('دیتابیس داخلی اختصاصی پروژه ساخته شد.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'راه‌اندازی دیتابیس داخلی ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncEnv = async () => {
    setBusy(true);

    try {
      await syncProjectDbEnv(projectDb.workspaceId);
      toast.success('متغیرهای دیتابیس مجدداً در فایل .env پروژه ذخیره شدند.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'همگام‌سازی ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeprovision = async () => {
    setBusy(true);

    try {
      await deprovisionProjectDb(projectDb.workspaceId);
      setConfirmDrop(false);
      toast.info('دیتابیس داخلی پروژه حذف شد.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'حذف دیتابیس ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-medium text-bolt-elements-textPrimary">دیتابیس داخلی CodeArt</h2>
        <p className="mt-1 text-sm text-bolt-elements-textSecondary">
          هر پروژه یک نمونه PostgreSQL ایزوله روی سرور CodeArt دارد. اعتبارنامه‌ها فقط سمت سرور نگهداری می‌شوند و هرگز
          به مرورگر یا مدل ارسال نمی‌شوند.
        </p>
      </div>

      {!projectDb.configured ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-400">
          سرویس دیتابیس روی سرور تنظیم نشده است. تا زمانی که <span dir="ltr">DATABASE_URL</span> یا{' '}
          <span dir="ltr">PROJECT_DB_ADMIN_URL</span> در سرور تعریف نشود، قابلیت دیتابیس برای پروژه‌ها{' '}
          <span dir="ltr">blocked/unavailable</span> باقی می‌ماند.
        </div>
      ) : !projectDb.database ? (
        <div className="space-y-3 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5">
          <div className="text-sm font-medium text-bolt-elements-textPrimary">
            برای این پروژه هنوز دیتابیس داخلی ساخته نشده است
          </div>
          <p className="text-xs leading-relaxed text-bolt-elements-textSecondary">
            با فعال‌سازی دیتابیس داخلی، سرور CodeArt یک دیتابیس و نقش کاربری اختصاصی ایجاد می‌کند و متغیرهای محیطی آن را
            فقط داخل کانتینر پروژه تزریق می‌کند.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleProvision}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? 'در حال ایجاد دیتابیس...' : 'راه‌اندازی دیتابیس داخلی'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-3.5">
              <div className="mb-1 text-xs text-bolt-elements-textSecondary">نام دیتابیس اختصاصی</div>
              <div dir="ltr" className="font-mono text-xs text-bolt-elements-textPrimary">
                {projectDb.database.dbName}
              </div>
            </div>
            <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-3.5">
              <div className="mb-1 text-xs text-bolt-elements-textSecondary">نقش دسترسی محدود</div>
              <div dir="ltr" className="font-mono text-xs text-bolt-elements-textPrimary">
                {projectDb.database.dbUser}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-3.5">
            <span className="text-xs text-bolt-elements-textSecondary">
              اتصال دیتابیس فقط سمت سرور نگهداری و به runtime منتشرشده تزریق می‌شود.
            </span>
            <div dir="ltr" className="break-all rounded-lg bg-bolt-elements-background-depth-3 p-2.5 font-mono text-xs">
              {projectDb.database.maskedDsn}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleSyncEnv}
              className="rounded-lg border border-bolt-elements-borderColor px-3.5 py-2 text-xs font-medium hover:bg-bolt-elements-background-depth-3"
            >
              تزریق مجدد متغیرها به فایل env.
            </button>

            {!confirmDrop ? (
              <button
                type="button"
                onClick={() => setConfirmDrop(true)}
                className="rounded-lg border border-red-500/40 px-3.5 py-2 text-xs text-red-500 hover:bg-red-500/10"
              >
                حذف دیتابیس پروژه
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-400">تمام جداول و داده‌های این پروژه پاک می‌شود. مطمئنید؟</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDeprovision}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs text-white hover:bg-red-700"
                >
                  تأیید حذف
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDrop(false)}
                  className="rounded-lg bg-bolt-elements-background-depth-3 px-3 py-1.5 text-xs"
                >
                  انصراف
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div
        className={classNames(
          'rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-4 text-xs',
          'text-bolt-elements-textSecondary leading-relaxed',
        )}
      >
        <div className="mb-1 font-medium text-bolt-elements-textPrimary">قواعد ایزوله‌سازی</div>
        هر پروژه نقش و دیتابیس مستقل دارد؛ query یک پروژه به پروژه دیگر عبور نمی‌کند و دسترسی‌ها بر اساس مالک و
        workspace احراز می‌شود. اگر provisioning یا دسترسی دیتابیس در دسترس نباشد، نتیجه به‌صورت شفاف{' '}
        <span dir="ltr">blocked/unavailable</span> گزارش می‌شود.
      </div>
    </div>
  );
}
