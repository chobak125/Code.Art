import { useStore } from '@nanostores/react';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { DesktopAccountModal } from '~/components/desktop/DesktopAccountModal';
import { desktopStore, initializeDesktopBridge } from '~/lib/desktop/codex-client';
import { authStore, clearClientAuthSession, getApiBaseUrl, refreshAuthSession } from '~/lib/stores/auth';

export function AccountStatusBar() {
  const auth = useStore(authStore);
  const desktop = useStore(desktopStore);
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);

  useEffect(() => {
    void initializeDesktopBridge().then(() => refreshAuthSession(true));

    const handleOpenModal = () => setDesktopModalOpen(true);
    document.addEventListener('open-desktop-modal', handleOpenModal);

    return () => document.removeEventListener('open-desktop-modal', handleOpenModal);
  }, []);

  const handleLogout = async () => {
    try {
      await fetch(`${getApiBaseUrl()}/api/auth/logout`, { method: 'POST', credentials: 'same-origin' });
      clearClientAuthSession();
      toast.success('از حساب کاربری خارج شدید');
      window.location.href = '/';
    } catch {
      toast.error('خطا در خروج از حساب کاربری');
    }
  };

  const desktopPill = desktop.isDesktop ? (
    <button
      type="button"
      onClick={() => setDesktopModalOpen(true)}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-purple-500/40 bg-purple-500/10 text-purple-600 dark:text-purple-300 hover:bg-purple-500/20 transition-colors font-medium"
      title="تنظیمات دسکتاپ CodeArt و Codex CLI محلی"
    >
      <span className="i-ph:terminal-window text-sm" />
      <span>دسکتاپ / Codex</span>
    </button>
  ) : null;

  if (!auth.initialized) {
    return desktopPill ? (
      <div className="flex items-center gap-2 text-xs">
        {desktopPill}
        <DesktopAccountModal open={desktopModalOpen} onOpenChange={setDesktopModalOpen} />
      </div>
    ) : null;
  }

  if (!auth.policy.databaseConfigured) {
    return (
      <div className="flex items-center gap-2 text-xs text-bolt-elements-textSecondary">
        {desktopPill}
        <a
          href="/pricing"
          className="px-2.5 py-1 rounded-md border border-bolt-elements-borderColor hover:bg-bolt-elements-background-depth-2 transition-colors"
        >
          تعرفه‌ها
        </a>
        {desktop.isDesktop && <DesktopAccountModal open={desktopModalOpen} onOpenChange={setDesktopModalOpen} />}
      </div>
    );
  }

  if (!auth.authenticated || !auth.user) {
    return (
      <div className="flex items-center gap-2 text-xs">
        {desktopPill}
        <a
          href="/pricing"
          className="px-2.5 py-1.5 rounded-md border border-bolt-elements-borderColor text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-2 transition-colors"
        >
          تعرفه‌ها
        </a>
        <a
          href="/login"
          className="px-3 py-1.5 rounded-md bg-accent-500 hover:bg-accent-600 text-white font-medium transition-colors"
        >
          ورود / ثبت‌نام
        </a>
        {desktop.isDesktop && <DesktopAccountModal open={desktopModalOpen} onOpenChange={setDesktopModalOpen} />}
      </div>
    );
  }

  const isAdmin = auth.user.role === 'admin';

  return (
    <div className="flex items-center gap-2 text-xs">
      {desktopPill}
      {isAdmin ? (
        <a
          href="/admin"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-purple-500/15 text-purple-600 dark:text-purple-300 border border-purple-500/30 hover:bg-purple-500/25 transition-colors font-medium"
          title="مدیریت کاربران، اعتبارها و مصرف سیستم"
        >
          <span className="i-ph:shield-check-duotone text-sm" />
          <span>پنل مدیریت</span>
        </a>
      ) : (
        <a
          href="/pricing"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors font-medium"
          title="خرید اعتبار یا اشتراک"
        >
          <span className="i-ph:coins-duotone text-sm" />
          <span>{auth.user.creditBalance.toLocaleString('fa-IR')} اعتبار</span>
        </a>
      )}

      <a
        href="/billing"
        className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-bolt-elements-borderColor text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-2 transition-colors"
        title="حساب کاربری و تاریخچه تراکنش‌ها"
      >
        <span className="i-ph:user-circle-duotone text-sm text-bolt-elements-textSecondary" />
        <span className="max-w-[110px] truncate">{auth.user.name}</span>
      </a>

      <button
        type="button"
        onClick={handleLogout}
        className="px-2 py-1.5 rounded-md border border-bolt-elements-borderColor text-bolt-elements-textSecondary hover:text-red-500 hover:border-red-500/40 transition-colors"
        title="خروج از حساب"
      >
        <span className="i-ph:sign-out text-sm" />
      </button>
      {desktop.isDesktop && <DesktopAccountModal open={desktopModalOpen} onOpenChange={setDesktopModalOpen} />}
    </div>
  );
}
