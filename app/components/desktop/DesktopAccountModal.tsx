import { useStore } from '@nanostores/react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { CodexQuotaBadge } from '~/components/desktop/CodexQuotaBadge';
import {
  desktopStore,
  connectDesktopAccount,
  continueWorkspaceBetweenDesktopAndServer,
  getDesktopBridge,
  disconnectDesktopAccount,
  loginCodexDesktop,
  logoutCodexDesktop,
  refreshCodexCliStatus,
  selectLocalProjectFolder,
  syncLocalWorkspaceToEditor,
} from '~/lib/desktop/codex-client';
import { chatId } from '~/lib/persistence/useChatHistory';
import { authStore, refreshAuthSession } from '~/lib/stores/auth';
import { classNames } from '~/utils/classNames';

export function DesktopAccountModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const auth = useStore(authStore);
  const desktop = useStore(desktopStore);
  const activeWorkspaceId = useStore(chatId);

  const [serverUrl, setServerUrl] = useState(
    desktop.serverUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
  );

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    if (desktop.serverUrl) {
      setServerUrl(desktop.serverUrl);
    }
  }, [desktop.serverUrl]);

  useEffect(() => {
    const bridge = getDesktopBridge();

    if (!bridge?.onMenuEvent) {
      return undefined;
    }

    const unsubOpenFolder = bridge.onMenuEvent('select-workspace', () => {
      void selectLocalProjectFolder().then((chosen) => {
        if (chosen) {
          toast.success(`پوشه پروژه انتخاب و همگام‌سازی شد: ${chosen}`);
        }
      });
    });

    const unsubAbout = bridge.onMenuEvent('about', () => {
      toast.info(`CodeArt Desktop نسخه ${desktop.appVersion || '1.0.0'}`);
    });

    return () => {
      unsubOpenFolder();
      unsubAbout();
    };
  }, [desktop.appVersion]);

  const handleDesktopLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email.trim() || !password) {
      toast.error('ایمیل و رمز عبور حساب CodeArt را وارد کنید.');
      return;
    }

    const base = serverUrl.trim().replace(/\/+$/, '') || window.location.origin;
    setConnecting(true);

    try {
      await connectDesktopAccount(base, email, password);
      await refreshAuthSession(true);
      setPassword('');
      toast.success('اپلیکیشن دسکتاپ با موفقیت به حساب CodeArt متصل شد.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'خطا در برقراری ارتباط با سرور CodeArt');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectDesktop = async () => {
    await disconnectDesktopAccount();
    await refreshAuthSession(true);
    toast.info('اتصال توکن دسکتاپ قطع شد.');
  };

  const hasDesktopAccess =
    !auth.policy.billingEnforced ||
    auth.user?.role === 'admin' ||
    Boolean(auth.subscription) ||
    (auth.user?.creditBalance ?? 0) > 0;

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[260]" />
        <RadixDialog.Content
          dir="rtl"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[265] w-[94vw] max-w-2xl max-h-[86vh] flex flex-col rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2">
            <div className="flex items-center gap-2.5">
              <div className="i-ph:desktop text-xl text-purple-500" />
              <div>
                <RadixDialog.Title className="text-sm font-semibold">
                  تنظیمات دسکتاپ CodeArt و Codex CLI
                </RadixDialog.Title>
                <p className="text-xs text-bolt-elements-textSecondary">
                  نسخه دسکتاپ {desktop.appVersion} • پشتیبانی از کلید API شخصی (ذخیره امن محلی) و Codex CLI
                </p>
              </div>
            </div>
            <RadixDialog.Close asChild>
              <button
                type="button"
                aria-label="بستن"
                className="p-1.5 rounded-lg text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3"
              >
                <X className="w-4 h-4" />
              </button>
            </RadixDialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
            {/* 1. Server Account & Plan */}
            <section className="p-4 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-bolt-elements-textPrimary">
                  اتصال به حساب کاربری سرور CodeArt
                </h3>
                {auth.authenticated && auth.user ? (
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-500">
                    متصل: {auth.user.name} ({auth.user.role === 'admin' ? 'ادمین نامحدود' : 'کاربر'})
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-zinc-500/15 text-bolt-elements-textSecondary">
                    آفلاین / مهمان
                  </span>
                )}
              </div>

              {auth.authenticated && auth.user ? (
                <div className="space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-bolt-elements-background-depth-3">
                    <span>
                      وضعیت دسترسی دسکتاپ/CLI:{' '}
                      {hasDesktopAccess ? (
                        <strong className="text-emerald-500">مجاز و فعال</strong>
                      ) : (
                        <strong className="text-amber-500">نیاز به اشتراک فعال یا شارژ کردیت</strong>
                      )}
                    </span>
                    <span dir="ltr" className="font-mono text-bolt-elements-textSecondary">
                      {auth.user.email}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-bolt-elements-textSecondary">
                      امکان ثبت کلید API شخصی: {auth.policy.canUsePersonalApiKeys ? 'فعال (رمزنگاری محلی)' : 'غیرفعال'}
                    </span>
                    {desktop.desktopConnected && (
                      <button
                        type="button"
                        onClick={handleDisconnectDesktop}
                        className="px-3 py-1 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/10"
                      >
                        قطع اتصال توکن دسکتاپ
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleDesktopLogin} className="space-y-2.5 text-xs">
                  <div>
                    <label className="block text-bolt-elements-textSecondary mb-1">آدرس سرور CodeArt</label>
                    <input
                      dir="ltr"
                      type="url"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      placeholder="https://codeart.yourdomain.com"
                      className="w-full px-3 py-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3 font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      dir="ltr"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="email@example.com"
                      className="px-3 py-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3"
                    />
                    <input
                      dir="ltr"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="رمز عبور حساب"
                      className="px-3 py-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={connecting}
                    className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium disabled:opacity-50"
                  >
                    {connecting ? 'در حال دریافت توکن دسکتاپ...' : 'ورود و دریافت توکن امن دسکتاپ'}
                  </button>
                </form>
              )}
            </section>

            {/* 2. Local Codex CLI Status & Folder */}
            <section className="p-4 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-bolt-elements-textPrimary">وضعیت Codex CLI (محلی)</h3>
                <button
                  type="button"
                  disabled={desktop.checkingCodex}
                  onClick={() => void refreshCodexCliStatus()}
                  className="text-purple-400 hover:underline disabled:opacity-50"
                >
                  {desktop.checkingCodex ? 'در حال بررسی...' : 'بررسی مجدد سیستم'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-lg bg-bolt-elements-background-depth-3">
                  <div className="text-bolt-elements-textSecondary mb-1">نصب ابزار `codex`</div>
                  <div
                    className={classNames(
                      'font-medium',
                      desktop.codexStatus?.installed ? 'text-emerald-500' : 'text-red-400',
                    )}
                  >
                    {desktop.codexStatus?.installed ? `نصب‌شده (${desktop.codexStatus.version || 'فعال'})` : 'یافت نشد'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-bolt-elements-background-depth-3">
                  <div className="text-bolt-elements-textSecondary mb-1">وضعیت احراز هویت محلی</div>
                  <div
                    className={classNames(
                      'font-medium',
                      desktop.codexStatus?.loggedIn ? 'text-emerald-500' : 'text-amber-500',
                    )}
                  >
                    {desktop.codexStatus?.loggedIn ? 'متصل و آماده اجرا' : 'نیاز به ورود (codex login)'}
                  </div>
                </div>
              </div>

              {desktop.codexStatus?.hintFa && (
                <div className="p-2.5 rounded-lg bg-bolt-elements-background-depth-3 text-bolt-elements-textSecondary leading-relaxed flex flex-wrap items-center justify-between gap-2">
                  <span>{desktop.codexStatus.hintFa}</span>
                  {desktop.codexStatus.installed && !desktop.codexStatus.loggedIn && (
                    <button
                      type="button"
                      disabled={desktop.checkingCodex}
                      onClick={async () => {
                        toast.info('صفحه ورود ChatGPT در مرورگر باز می‌شود...');

                        const updated = await loginCodexDesktop();

                        if (updated?.loggedIn) {
                          toast.success('اکانت ChatGPT با موفقیت به Codex CLI متصل شد.');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium disabled:opacity-50"
                    >
                      ورود با مرورگر به ChatGPT
                    </button>
                  )}
                  {desktop.codexStatus.installed && desktop.codexStatus.loggedIn && (
                    <button
                      type="button"
                      onClick={() => void logoutCodexDesktop().then(() => toast.info('اتصال Codex CLI قطع شد.'))}
                      className="px-2.5 py-1 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10"
                    >
                      خروج
                    </button>
                  )}
                </div>
              )}

              {desktop.codexStatus?.loggedIn && (
                <CodexQuotaBadge
                  quota={desktop.codexStatus.quota}
                  loading={desktop.checkingCodex}
                  onRefresh={() => void refreshCodexCliStatus()}
                />
              )}

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-bolt-elements-textSecondary">پوشه پروژه محلی (Local Workspace)</span>
                  <div className="flex items-center gap-2">
                    {desktop.localWorkspaceDir && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            const count = await syncLocalWorkspaceToEditor();
                            toast.success(`${count} فایل از پوشه محلی در ویرایشگر بارگذاری شد.`);
                          }}
                          className="text-emerald-500 hover:underline"
                        >
                          همگام‌سازی با ویرایشگر
                        </button>
                        {auth.authenticated && activeWorkspaceId && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const result = await continueWorkspaceBetweenDesktopAndServer({
                                  workspaceId: activeWorkspaceId,
                                });

                                if (result.conflicts.length > 0) {
                                  toast.error(
                                    `تعارض در ${result.conflicts.length.toLocaleString('fa-IR')} فایل؛ هیچ فایلی بازنویسی نشد.`,
                                  );
                                } else {
                                  toast.success(
                                    `پروژه محلی و سرور همگام شدند (${result.appliedCount.toLocaleString('fa-IR')} تغییر).`,
                                  );
                                }
                              } catch (error) {
                                toast.error(error instanceof Error ? error.message : 'همگام‌سازی با سرور ناموفق بود.');
                              }
                            }}
                            className="text-sky-500 hover:underline"
                          >
                            ادامه امن روی وب/دسکتاپ
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void selectLocalProjectFolder()}
                      className="px-3 py-1 rounded-lg bg-bolt-elements-button-primary-background text-bolt-elements-button-primary-text hover:bg-bolt-elements-button-primary-backgroundHover"
                    >
                      انتخاب پوشه محلی
                    </button>
                  </div>
                </div>
                <div
                  dir="ltr"
                  className="p-2.5 rounded-lg bg-bolt-elements-background-depth-3 font-mono text-bolt-elements-textSecondary break-all"
                >
                  {desktop.localWorkspaceDir || 'هنوز پوشه‌ای انتخاب نشده است'}
                </div>
              </div>
            </section>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
