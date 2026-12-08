import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { chatId } from '~/lib/persistence/useChatHistory';
import { workbenchStore } from '~/lib/stores/workbench';
import { classNames } from '~/utils/classNames';
import { WORK_DIR } from '~/utils/constants';

interface PublishedDeploymentInfo {
  id: string;
  slug: string;
  customDomain: string | null;
  domainVerificationToken: string | null;
  domainStatus: 'none' | 'pending_dns' | 'verified' | 'ssl_active' | 'error';
  status: 'building' | 'live' | 'failed' | 'stopped';
  version: number;
  lastBuildLog: string;
  publicUrl: string;
  publishedAt: string;
}

interface PublishDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function PublishDialog({ isOpen, onClose }: PublishDialogProps) {
  const [activeTab, setActiveTab] = useState<'publish' | 'domain'>('publish');
  const [deployment, setDeployment] = useState<PublishedDeploymentInfo | null>(null);
  const [publishBaseDomain, setPublishBaseDomain] = useState<string | null>(null);
  const [slugInput, setSlugInput] = useState('');
  const [customDomainInput, setCustomDomainInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isVerifyingDomain, setIsVerifyingDomain] = useState(false);
  const [dnsMessage, setDnsMessage] = useState<string | null>(null);
  const [showBuildLog, setShowBuildLog] = useState(false);

  const workspaceId = chatId.get() || 'default';

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setIsLoading(true);
    fetch(`/api/deploy/publish?workspaceId=${encodeURIComponent(workspaceId)}`, {
      credentials: 'same-origin',
    })
      .then((res) => res.json())
      .then((data: any) => {
        if (data?.ok) {
          setDeployment(data.deployment ?? null);
          setPublishBaseDomain(data.publishBaseDomain ?? null);

          if (data.deployment?.slug) {
            setSlugInput(data.deployment.slug);
          }

          if (data.deployment?.customDomain) {
            setCustomDomainInput(data.deployment.customDomain);
          }
        }
      })
      .catch(() => undefined)
      .finally(() => setIsLoading(false));
  }, [isOpen, workspaceId]);

  const handlePublish = async () => {
    setIsPublishing(true);

    try {
      const filesMap = workbenchStore.files.get();
      const filesSnapshot: Array<{ relativePath: string; content: string }> = [];

      for (const [fullPath, entry] of Object.entries(filesMap)) {
        if (!entry || entry.type !== 'file' || entry.isBinary || !entry.content) {
          continue;
        }

        const rel = fullPath.startsWith(`${WORK_DIR}/`)
          ? fullPath.slice(WORK_DIR.length + 1)
          : fullPath.replace(/^\/+/, '');

        if (!rel || rel.startsWith('node_modules/') || filesSnapshot.length >= 220) {
          continue;
        }

        if (entry.content.length <= 300_000) {
          filesSnapshot.push({ relativePath: rel, content: entry.content });
        }
      }

      const resp = await fetch('/api/deploy/publish', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          slug: slugInput.trim() || undefined,
          filesSnapshot: filesSnapshot.length > 0 ? filesSnapshot : undefined,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        deployment?: PublishedDeploymentInfo;
        publishBaseDomain?: string | null;
        error?: string;
      };

      if (!resp.ok || !data.ok || !data.deployment) {
        throw new Error(data.error || 'انتشار پروژه ناموفق بود.');
      }

      setDeployment(data.deployment);
      setSlugInput(data.deployment.slug);
      setPublishBaseDomain(data.publishBaseDomain ?? null);
      toast.success(`نسخه ${data.deployment.version} با موفقیت روی سرور ابری CodeArt منتشر شد!`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'انتشار پروژه ناموفق بود.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleRollback = async () => {
    setIsPublishing(true);

    try {
      const resp = await fetch(`/api/deploy/publish?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        deployment?: PublishedDeploymentInfo;
        error?: string;
      };

      if (!resp.ok || !data.ok || !data.deployment) {
        throw new Error(data.error || 'بازگردانی نسخه قبلی ناموفق بود.');
      }

      setDeployment(data.deployment);
      toast.success(`به نسخه ${data.deployment.version} بازگردانی شد.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'بازگردانی نسخه قبلی ناموفق بود.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    try {
      const resp = await fetch(`/api/deploy/publish?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });

      if (resp.ok) {
        setDeployment(null);
        setDnsMessage(null);
        toast.info('انتشار پروژه متوقف شد.');
      }
    } catch {
      toast.error('توقف انتشار ناموفق بود.');
    }
  };

  const handleDomainAction = async (verifyNow: boolean) => {
    if (!customDomainInput.trim()) {
      toast.warning('لطفاً دامنه اختصاصی را وارد کنید.');
      return;
    }

    setIsVerifyingDomain(true);
    setDnsMessage(null);

    try {
      const resp = await fetch('/api/deploy/domain', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          customDomain: customDomainInput.trim(),
          verifyNow,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        deployment?: PublishedDeploymentInfo;
        verified?: boolean;
        dnsMessageFa?: string;
        error?: string;
      };

      if (!resp.ok || !data.ok || !data.deployment) {
        throw new Error(data.error || 'ثبت دامنه ناموفق بود.');
      }

      setDeployment(data.deployment);
      setDnsMessage(data.dnsMessageFa ?? null);

      if (data.verified) {
        toast.success('دامنه تأیید شد و گواهی SSL خودکار فعال است!');
      } else {
        toast.info('رکوردهای DNS آماده شدند؛ پس از ثبت در پنل دامنه، دکمه بررسی DNS را بزنید.');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'خطا در اتصال دامنه.');
    } finally {
      setIsVerifyingDomain(false);
    }
  };

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    toast.success(`${label} کپی شد.`);
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[300] bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          dir="rtl"
          className="fixed left-1/2 top-1/2 z-[310] w-[94vw] max-w-xl -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-5 text-bolt-elements-textPrimary shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-bolt-elements-borderColor pb-3">
            <div className="flex items-center gap-2.5">
              <span className="i-ph:cloud-arrow-up-duotone text-2xl text-emerald-400" />
              <div>
                <Dialog.Title className="text-base font-bold">انتشار یک‌کلیکی روی سرور ابری CodeArt</Dialog.Title>
                <p className="text-xs text-bolt-elements-textSecondary">
                  میزبانی عمومی با لینک اختصاصی، اتصال دامنه شخصی و SSL خودکار
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-3"
              aria-label="بستن"
            >
              <span className="i-ph:x text-base" />
            </button>
          </div>

          {/* Tabs */}
          <div className="mt-3 flex gap-1.5 rounded-xl bg-bolt-elements-background-depth-2 p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('publish')}
              className={classNames(
                'flex-1 rounded-lg py-1.5 font-medium transition-colors',
                activeTab === 'publish'
                  ? 'bg-emerald-600 text-white'
                  : 'text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary',
              )}
            >
              انتشار و لینک عمومی
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('domain')}
              className={classNames(
                'flex-1 rounded-lg py-1.5 font-medium transition-colors',
                activeTab === 'domain'
                  ? 'bg-emerald-600 text-white'
                  : 'text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary',
              )}
            >
              دامنه اختصاصی و SSL
            </button>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-10 text-xs text-bolt-elements-textSecondary">
              در حال بررسی وضعیت انتشار...
            </div>
          ) : activeTab === 'publish' ? (
            <div className="mt-4 space-y-4">
              {deployment && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                      آنلاین · نسخه {deployment.version.toLocaleString('fa-IR')}
                    </span>
                    <div className="flex items-center gap-2.5">
                      {deployment.version > 1 && (
                        <button
                          type="button"
                          disabled={isPublishing}
                          onClick={() => void handleRollback()}
                          className="text-[11px] text-amber-300 hover:underline disabled:opacity-50"
                        >
                          بازگشت به نسخه قبلی
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleUnpublish()}
                        className="text-[11px] text-rose-400 hover:underline"
                      >
                        توقف انتشار
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={deployment.publicUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      className="flex-1 truncate rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-1.5 font-mono text-xs text-emerald-300 hover:underline"
                    >
                      {deployment.publicUrl}
                    </a>
                    <button
                      type="button"
                      onClick={() => copyText(deployment.publicUrl, 'لینک عمومی')}
                      className="rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2.5 py-1.5 text-xs hover:bg-bolt-elements-background-depth-3"
                    >
                      کپی
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-bolt-elements-textSecondary">شناسه آدرس عمومی (Slug)</label>
                <div className="flex items-center gap-2" dir="ltr">
                  <input
                    value={slugInput}
                    onChange={(e) => setSlugInput(e.target.value)}
                    disabled={Boolean(deployment)}
                    placeholder="my-salon-app"
                    className="flex-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 font-mono text-xs text-bolt-elements-textPrimary outline-none focus:border-emerald-500 disabled:opacity-70"
                  />
                  {publishBaseDomain && (
                    <span className="font-mono text-xs text-bolt-elements-textTertiary">.{publishBaseDomain}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {deployment?.lastBuildLog && (
                  <button
                    type="button"
                    onClick={() => setShowBuildLog((v) => !v)}
                    className="text-xs text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
                  >
                    {showBuildLog ? 'پنهان کردن لاگ بیلد' : 'مشاهده لاگ بیلد'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={() => void handlePublish()}
                  className="ms-auto inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
                >
                  <span
                    className={
                      isPublishing ? 'i-svg-spinners:90-ring-with-bg text-sm' : 'i-ph:rocket-launch-duotone text-sm'
                    }
                  />
                  <span>
                    {isPublishing
                      ? 'در حال بیلد و انتشار...'
                      : deployment
                        ? 'به‌روزرسانی نسخه منتشرشده (Republish)'
                        : 'انتشار یک‌کلیکی روی سرور ابری CodeArt'}
                  </span>
                </button>
              </div>

              {showBuildLog && deployment?.lastBuildLog && (
                <pre
                  dir="ltr"
                  className="max-h-40 overflow-auto rounded-xl border border-bolt-elements-borderColor bg-black/50 p-3 font-mono text-[11px] text-bolt-elements-textSecondary"
                >
                  {deployment.lastBuildLog}
                </pre>
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {!deployment ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
                  ابتدا در تب «انتشار و لینک عمومی» پروژه را منتشر کنید، سپس دامنه اختصاصی متصل نمایید.
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-bolt-elements-textSecondary">دامنه اختصاصی شما</label>
                    <div className="flex gap-2" dir="ltr">
                      <input
                        value={customDomainInput}
                        onChange={(e) => setCustomDomainInput(e.target.value)}
                        placeholder="booking.mybrand.ir"
                        className="flex-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 font-mono text-xs text-bolt-elements-textPrimary outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={isVerifyingDomain}
                        onClick={() => void handleDomainAction(false)}
                        className="rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 text-xs font-medium hover:bg-bolt-elements-background-depth-3"
                      >
                        ثبت دامنه
                      </button>
                    </div>
                  </div>

                  {deployment.customDomain && deployment.domainVerificationToken && (
                    <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/70 p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">رکوردهای DNS موردنیاز</span>
                        <span
                          className={classNames(
                            'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                            deployment.domainStatus === 'ssl_active' || deployment.domainStatus === 'verified'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-amber-500/20 text-amber-300',
                          )}
                        >
                          {deployment.domainStatus === 'ssl_active' || deployment.domainStatus === 'verified'
                            ? 'SSL خودکار فعال'
                            : 'در انتظار تأیید DNS'}
                        </span>
                      </div>

                      <div className="space-y-1.5 font-mono text-[11px]" dir="ltr">
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-bolt-elements-background-depth-1 px-2.5 py-1.5">
                          <span className="truncate">
                            TXT · _codeart-verify.{deployment.customDomain} → {deployment.domainVerificationToken}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(deployment.domainVerificationToken!, 'مقدار TXT')}
                            className="shrink-0 text-emerald-400 hover:underline"
                          >
                            Copy
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-bolt-elements-background-depth-1 px-2.5 py-1.5">
                          <span className="truncate">
                            CNAME · {deployment.customDomain} → {publishBaseDomain || window.location.hostname}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(publishBaseDomain || window.location.hostname, 'مقدار CNAME')}
                            className="shrink-0 text-emerald-400 hover:underline"
                          >
                            Copy
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isVerifyingDomain}
                        onClick={() => void handleDomainAction(true)}
                        className="w-full rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {isVerifyingDomain ? 'در حال بررسی DNS...' : 'بررسی DNS و فعال‌سازی SSL خودکار'}
                      </button>
                    </div>
                  )}

                  {dnsMessage && <p className="text-xs text-bolt-elements-textSecondary leading-6">{dnsMessage}</p>}
                </>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
