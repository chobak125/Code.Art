import { useStore } from '@nanostores/react';
import * as RadixDialog from '@radix-ui/react-dialog';
import Cookies from 'js-cookie';
import { ExternalLink, Terminal, X } from 'lucide-react';
import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-toastify';
import { CodexQuotaBadge } from '~/components/desktop/CodexQuotaBadge';
import { IconButton } from '~/components/ui/IconButton';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import {
  completeWebCodexCallback,
  desktopStore,
  fetchWebCodexStatus,
  loginCodexDesktop,
  logoutWebCodex,
  refreshCodexCliStatus,
  selectLocalProjectFolder,
  startWebCodexOAuthLogin,
  syncDesktopApiKeysToVault,
  webCodexStore,
} from '~/lib/desktop/codex-client';
import { authStore, refreshAuthSession } from '~/lib/stores/auth';
import type { ProviderInfo } from '~/types/model';

interface APIKeyManagerProps {
  provider: ProviderInfo;
  apiKey: string;
  setApiKey: (key: string) => void;
  getApiKeyLink?: string;
  labelForGetApiKey?: string;
}

// cache which stores whether the provider's API key is set via environment variable
const providerEnvKeyStatusCache: Record<string, boolean> = {};

const apiKeyMemoizeCache: { [k: string]: Record<string, string> } = {};

export function getApiKeysFromCookies() {
  const storedApiKeys = Cookies.get('apiKeys');

  let parsedKeys: Record<string, string> = {};

  if (storedApiKeys) {
    parsedKeys = apiKeyMemoizeCache[storedApiKeys];

    if (!parsedKeys) {
      parsedKeys = apiKeyMemoizeCache[storedApiKeys] = JSON.parse(storedApiKeys);
    }
  }

  return parsedKeys;
}

// eslint-disable-next-line @typescript-eslint/naming-convention
export const APIKeyManager: React.FC<APIKeyManagerProps> = ({ provider, apiKey, setApiKey }) => {
  const auth = useStore(authStore);
  const desktop = useStore(desktopStore);
  const webCodex = useStore(webCodexStore);
  const canUsePersonalApiKeys = auth.policy.canUsePersonalApiKeys || desktop.isDesktop;
  const [isEditing, setIsEditing] = useState(false);
  const [tempKey, setTempKey] = useState(apiKey);
  const [isEnvKeySet, setIsEnvKeySet] = useState(false);
  const [codexGuideOpen, setCodexGuideOpen] = useState(false);
  const [callbackInput, setCallbackInput] = useState('');
  const [submittingCallback, setSubmittingCallback] = useState(false);

  useEffect(() => {
    void refreshAuthSession();

    const openWebCodexModal = () => setCodexGuideOpen(true);
    document.addEventListener('open-web-codex-modal', openWebCodexModal);

    return () => document.removeEventListener('open-web-codex-modal', openWebCodexModal);
  }, []);

  useEffect(() => {
    if (
      !desktop.isDesktop &&
      (codexGuideOpen || provider?.name === 'CodexCLI') &&
      (auth.authenticated || !auth.policy.databaseConfigured)
    ) {
      void fetchWebCodexStatus();
    }
  }, [codexGuideOpen, provider?.name, desktop.isDesktop, auth.authenticated, auth.policy.databaseConfigured]);

  useEffect(() => {
    if (!codexGuideOpen || desktop.isDesktop || !webCodex.pendingOAuth || webCodex.loggedIn) {
      return undefined;
    }

    const timer = setInterval(() => {
      void fetchWebCodexStatus().then((next) => {
        if (next.loggedIn) {
          toast.success('اکانت ChatGPT شما با موفقیت متصل شد!');
        }
      });
    }, 2000);

    return () => clearInterval(timer);
  }, [codexGuideOpen, desktop.isDesktop, webCodex.pendingOAuth, webCodex.loggedIn]);

  const handleStartBrowserOAuth = async () => {
    const next = await startWebCodexOAuthLogin();

    if (next.pendingOAuth?.authUrl) {
      window.open(next.pendingOAuth.authUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCompleteRemoteCallback = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!callbackInput.trim()) {
      return;
    }

    setSubmittingCallback(true);

    try {
      const res = await completeWebCodexCallback(callbackInput.trim());

      if (res.loggedIn) {
        setCallbackInput('');
        toast.success('اکانت ChatGPT شما با موفقیت متصل شد!');
      } else {
        toast.warning('تایید انجام نشد؛ لطفاً مطمئن شوید آدرس کامل پس از Continue را کپی کرده‌اید.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'خطا در تکمیل اتصال');
    } finally {
      setSubmittingCallback(false);
    }
  };

  // Reset states and load saved key when provider changes
  useEffect(() => {
    // Load saved API key from cookies for this provider
    const savedKeys = getApiKeysFromCookies();
    const savedKey = savedKeys[provider.name] || '';

    setTempKey(savedKey);
    setApiKey(savedKey);
    setIsEditing(false);
  }, [provider.name]);

  const checkEnvApiKey = useCallback(async () => {
    // Check cache first
    if (providerEnvKeyStatusCache[provider.name] !== undefined) {
      setIsEnvKeySet(providerEnvKeyStatusCache[provider.name]);
      return;
    }

    try {
      const response = await fetch(`/api/check-env-key?provider=${encodeURIComponent(provider.name)}`);
      const data = await response.json();
      const isSet = (data as { isSet: boolean }).isSet;

      // Cache the result
      providerEnvKeyStatusCache[provider.name] = isSet;
      setIsEnvKeySet(isSet);
    } catch (error) {
      console.error('Failed to check environment API key:', error);
      setIsEnvKeySet(false);
    }
  }, [provider.name]);

  useEffect(() => {
    checkEnvApiKey();
  }, [checkEnvApiKey]);

  const handleSave = () => {
    // Save to parent state
    setApiKey(tempKey);

    // Save to cookies & encrypted Electron vault (when running on desktop)
    const currentKeys = getApiKeysFromCookies();
    const newKeys = { ...currentKeys, [provider.name]: tempKey };
    setSecureCookie('apiKeys', JSON.stringify(newKeys));
    void syncDesktopApiKeysToVault(newKeys);

    setIsEditing(false);
  };

  const codexWebGuideModal = !desktop.isDesktop ? (
    <RadixDialog.Root open={codexGuideOpen} onOpenChange={setCodexGuideOpen}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[260]" />
        <RadixDialog.Content
          dir="rtl"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[265] w-[92vw] max-w-lg rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-5 text-sm text-bolt-elements-textPrimary shadow-2xl space-y-4"
        >
          <div className="flex items-center justify-between">
            <RadixDialog.Title className="font-semibold text-base flex items-center gap-2">
              <Terminal className="w-4 h-4 text-purple-500" />
              اتصال مرورگر به اکانت ChatGPT (Codex CLI)
            </RadixDialog.Title>
            <RadixDialog.Close asChild>
              <button
                type="button"
                aria-label="بستن"
                className="p-1.5 rounded-lg text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-2"
              >
                <X className="w-4 h-4" />
              </button>
            </RadixDialog.Close>
          </div>

          {!auth.authenticated && auth.policy.databaseConfigured ? (
            <div className="space-y-3 text-xs">
              <p className="text-bolt-elements-textSecondary leading-relaxed">
                برای اینکه سشن ChatGPT شما به‌صورت امن و اختصاصی روی حساب خودتان ذخیره شود، ابتدا وارد حساب کاربری
                CodeArt شوید و سپس لینک ورود ChatGPT را دریافت کنید:
              </p>
              <div className="flex justify-end gap-2">
                <a
                  href="/login"
                  className="px-4 py-1.5 rounded-lg bg-accent-500 hover:bg-accent-600 text-white font-medium"
                >
                  ورود / ثبت‌نام در سایت
                </a>
              </div>
            </div>
          ) : !webCodex.installed ? (
            <div className="space-y-2 text-xs text-amber-400">
              <p>{webCodex.hintFa}</p>
            </div>
          ) : webCodex.loggedIn ? (
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-between gap-2">
                <span>اکانت ChatGPT شما متصل و آماده است (بدون کسر اعتبار سرور)</span>
                <span className="font-mono text-[11px]">{webCodex.version}</span>
              </div>
              <CodexQuotaBadge
                quota={webCodex.quota}
                loading={webCodex.loading}
                onRefresh={() => void fetchWebCodexStatus()}
              />
              <div className="flex justify-between items-center pt-1">
                <button
                  type="button"
                  onClick={() => void logoutWebCodex().then(() => toast.info('اتصال اکانت ChatGPT قطع شد.'))}
                  className="px-3 py-1.5 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/10"
                >
                  قطع اتصال اکانت
                </button>
                <RadixDialog.Close asChild>
                  <button
                    type="button"
                    className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium"
                  >
                    بستن و ادامه چت
                  </button>
                </RadixDialog.Close>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 text-xs">
              <p className="text-bolt-elements-textSecondary leading-relaxed">
                روی دکمه زیر کلیک کنید تا صفحه ورود رسمی ChatGPT مستقیم در مرورگر باز شود (بدون نیاز به هیچ کد یا
                تنظیمات اضافه). بعد از زدن <strong>Continue</strong> اتصال به‌صورت خودکار کامل می‌شود:
              </p>

              {webCodex.pendingOAuth ? (
                <div className="p-3.5 rounded-xl border border-purple-500/30 bg-purple-500/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-bolt-elements-textSecondary">
                      در انتظار زدن Continue در صفحه OpenAI...
                    </span>
                    <a
                      href={webCodex.pendingOAuth.authUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium"
                    >
                      <span>باز کردن صفحه ورود ChatGPT</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <details className="pt-1 border-t border-purple-500/20 text-[11px] text-bolt-elements-textSecondary">
                    <summary className="cursor-pointer hover:text-bolt-elements-textPrimary">
                      اگر روی سرور ریموت هستید و بعد از Continue صفحه localhost باز نشد اینجا کلیک کنید
                    </summary>
                    <form onSubmit={handleCompleteRemoteCallback} className="mt-2 flex items-center gap-2">
                      <input
                        type="url"
                        dir="ltr"
                        value={callbackInput}
                        onChange={(e) => setCallbackInput(e.target.value)}
                        placeholder="http://localhost:1455/auth/callback?code=..."
                        className="flex-1 px-2.5 py-1.5 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 font-mono text-xs"
                      />
                      <button
                        type="submit"
                        disabled={submittingCallback}
                        className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium disabled:opacity-50"
                      >
                        تکمیل اتصال
                      </button>
                    </form>
                  </details>
                </div>
              ) : (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={webCodex.loading}
                    onClick={() => void handleStartBrowserOAuth()}
                    className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium disabled:opacity-50"
                  >
                    {webCodex.loading ? 'در حال باز کردن صفحه ورود...' : 'ورود مستقیم با مرورگر به ChatGPT'}
                  </button>
                </div>
              )}
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  ) : null;

  if (provider?.name === 'CodexCLI') {
    if (!desktop.isDesktop) {
      return (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-1 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-medium text-bolt-elements-textSecondary">Codex CLI (ChatGPT):</span>
              {webCodex.loggedIn ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-emerald-500 flex items-center gap-1">
                    <div className="i-ph:check-circle-fill w-3.5 h-3.5" />
                    متصل به اکانت ChatGPT شما (بدون کسر اعتبار)
                  </span>
                  <CodexQuotaBadge
                    compact
                    quota={webCodex.quota}
                    loading={webCodex.loading}
                    onRefresh={() => void fetchWebCodexStatus()}
                  />
                </div>
              ) : (
                <span className="text-amber-500 flex items-center gap-1">
                  <div className="i-ph:warning-circle-bold w-3.5 h-3.5" />
                  {auth.authenticated ? 'نیاز به اتصال اکانت ChatGPT' : 'ابتدا وارد حساب سایت شوید'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCodexGuideOpen(true)}
                className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-700 text-white font-medium"
              >
                {webCodex.loggedIn ? 'مدیریت اتصال ChatGPT' : 'اتصال با مرورگر به ChatGPT'}
              </button>
            </div>
          </div>
          {codexWebGuideModal}
        </>
      );
    }

    const ready = Boolean(desktop.codexStatus?.installed && desktop.codexStatus?.loggedIn);

    return (
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-1 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-medium text-bolt-elements-textSecondary">Codex CLI (محلی):</span>
          {ready ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-emerald-500 flex items-center gap-1">
                <div className="i-ph:check-circle-fill w-3.5 h-3.5" />
                متصل و آماده ({desktop.codexStatus?.version})
              </span>
              <CodexQuotaBadge
                compact
                quota={desktop.codexStatus?.quota}
                loading={desktop.checkingCodex}
                onRefresh={() => void refreshCodexCliStatus()}
              />
            </div>
          ) : (
            <span className="text-amber-500 flex items-center gap-1">
              <div className="i-ph:warning-circle-bold w-3.5 h-3.5" />
              {desktop.codexStatus?.installed ? 'نیاز به ورود به ChatGPT' : 'ابزار codex یافت نشد'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {desktop.codexStatus?.installed && !ready && (
            <button
              type="button"
              disabled={desktop.checkingCodex}
              onClick={async () => {
                toast.info('صفحه ورود ChatGPT در مرورگر باز می‌شود...');

                const next = await loginCodexDesktop();

                if (next?.loggedIn) {
                  toast.success('اکانت ChatGPT متصل شد.');
                }
              }}
              className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-700 text-white font-medium disabled:opacity-50"
            >
              ورود با مرورگر
            </button>
          )}
          <button
            type="button"
            onClick={() => void selectLocalProjectFolder()}
            className="px-2.5 py-1 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3 hover:bg-bolt-elements-background-depth-4 text-bolt-elements-textPrimary"
          >
            {desktop.localWorkspaceDir ? 'تغییر پوشه محلی' : 'انتخاب پوشه محلی'}
          </button>
          <button
            type="button"
            onClick={() => document.dispatchEvent(new CustomEvent('open-desktop-modal'))}
            className="text-purple-400 hover:underline"
          >
            تنظیمات Codex
          </button>
        </div>
      </div>
    );
  }

  if (!auth.authenticated && auth.policy.databaseConfigured && !desktop.isDesktop) {
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-1 text-xs">
          <div className="flex items-center gap-2 text-bolt-elements-textSecondary">
            <div className="i-ph:user-circle-duotone w-4 h-4 text-purple-400" />
            <span>برای استفاده از اعتبار حساب یا ثبت کلید API شخصی خودتان، ابتدا وارد شوید:</span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/login"
              className="px-2.5 py-1 rounded bg-accent-500 hover:bg-accent-600 text-white font-medium transition-colors"
            >
              ورود / ثبت‌نام و تنظیم کلید
            </a>
            <button
              type="button"
              onClick={() => setCodexGuideOpen(true)}
              className="px-2.5 py-1 rounded border border-purple-500/40 bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 transition-colors"
            >
              اتصال Codex CLI (دسکتاپ)
            </button>
          </div>
        </div>
        {codexWebGuideModal}
      </>
    );
  }

  if (!canUsePersonalApiKeys) {
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 py-3 px-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-bolt-elements-textSecondary">سرویس {provider?.name}:</span>
            <div className="flex items-center gap-1.5 text-xs text-green-500">
              <div className="i-ph:shield-check-fill w-4 h-4" />
              <span>کلید API به‌صورت خودکار و ایمن توسط سرور CodeArt مدیریت می‌شود</span>
            </div>
          </div>
          {!desktop.isDesktop && (
            <button
              type="button"
              onClick={() => setCodexGuideOpen(true)}
              className="text-xs text-purple-400 hover:underline"
            >
              اتصال Codex CLI (دسکتاپ)
            </button>
          )}
        </div>
        {codexWebGuideModal}
      </>
    );
  }

  return (
    <>
      <div className="flex items-center justify-between py-3 px-1 gap-2">
        <div className="flex items-center gap-2 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-bolt-elements-textSecondary">
              کلید API برای {provider?.name}:
            </span>
            {!isEditing && (
              <div className="flex items-center gap-2">
                {apiKey ? (
                  <>
                    <div className="i-ph:check-circle-fill text-green-500 w-4 h-4" />
                    <span className="text-xs text-green-500">کلید شخصی شما فعال است (بدون کسر اعتبار سرور)</span>
                  </>
                ) : isEnvKeySet ? (
                  <>
                    <div className="i-ph:check-circle-fill text-green-500 w-4 h-4" />
                    <span className="text-xs text-green-500">
                      کلید سرور فعال است (مصرف از اعتبار حساب — یا کلید شخصی وارد کنید)
                    </span>
                  </>
                ) : (
                  <>
                    <div className="i-ph:x-circle-fill text-red-500 w-4 h-4" />
                    <span className="text-xs text-red-500">
                      تنظیم نشده (کلید شخصی وارد کنید یا در پنل مدیریت کلید سرور بگذارید)
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isEditing ? (
            <div className="flex items-center gap-2">
              <input
                type="password"
                dir="ltr"
                value={tempKey}
                placeholder="کلید API را وارد کنید"
                onChange={(e) => setTempKey(e.target.value)}
                className="w-[300px] px-3 py-1.5 text-sm rounded border border-bolt-elements-borderColor 
                        bg-bolt-elements-prompt-background text-bolt-elements-textPrimary 
                        focus:outline-none focus:ring-2 focus:ring-bolt-elements-focus"
              />
              <IconButton
                onClick={handleSave}
                title="ذخیره کلید"
                className="bg-green-500/10 hover:bg-green-500/20 text-green-500"
              >
                <div className="i-ph:check w-4 h-4" />
              </IconButton>
              <IconButton
                onClick={() => setIsEditing(false)}
                title="انصراف"
                className="bg-red-500/10 hover:bg-red-500/20 text-red-500"
              >
                <div className="i-ph:x w-4 h-4" />
              </IconButton>
            </div>
          ) : (
            <>
              {
                <IconButton
                  onClick={() => setIsEditing(true)}
                  title="ویرایش کلید API"
                  className="bg-blue-500/10 hover:bg-blue-500/20 text-blue-500"
                >
                  <div className="i-ph:pencil-simple w-4 h-4" />
                </IconButton>
              }
              {provider?.getApiKeyLink && !apiKey && (
                <IconButton
                  onClick={() => window.open(provider?.getApiKeyLink)}
                  title="دریافت کلید API"
                  className="bg-purple-500/10 hover:bg-purple-500/20 text-purple-500 flex items-center gap-2"
                >
                  <span className="text-xs whitespace-nowrap">{provider?.labelForGetApiKey || 'دریافت کلید API'}</span>
                  <div className={`${provider?.icon || 'i-ph:key'} w-4 h-4`} />
                </IconButton>
              )}
              {!desktop.isDesktop && (
                <button
                  type="button"
                  onClick={() => setCodexGuideOpen(true)}
                  className="px-2 py-1 rounded text-[11px] border border-purple-500/30 bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 whitespace-nowrap"
                  title="نحوه اتصال Codex CLI و اشتراک ChatGPT"
                >
                  Codex CLI
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {codexWebGuideModal}
    </>
  );
};
