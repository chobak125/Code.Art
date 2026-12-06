import { useStore } from '@nanostores/react';
import Cookies from 'js-cookie';
import React, { useState, useEffect, useCallback } from 'react';
import { IconButton } from '~/components/ui/IconButton';
import { desktopStore, selectLocalProjectFolder, syncDesktopApiKeysToVault } from '~/lib/desktop/codex-client';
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
  const canUsePersonalApiKeys = auth.policy.canUsePersonalApiKeys || desktop.isDesktop;
  const [isEditing, setIsEditing] = useState(false);
  const [tempKey, setTempKey] = useState(apiKey);
  const [isEnvKeySet, setIsEnvKeySet] = useState(false);

  useEffect(() => {
    void refreshAuthSession();
  }, []);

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
    Cookies.set('apiKeys', JSON.stringify(newKeys));
    void syncDesktopApiKeysToVault(newKeys);

    setIsEditing(false);
  };

  if (provider?.name === 'CodexCLI') {
    const ready = Boolean(desktop.codexStatus?.installed && desktop.codexStatus?.loggedIn);

    return (
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-1 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-medium text-bolt-elements-textSecondary">Codex CLI محلی:</span>
          {ready ? (
            <span className="text-emerald-500 flex items-center gap-1">
              <div className="i-ph:check-circle-fill w-3.5 h-3.5" />
              متصل و آماده ({desktop.codexStatus?.version})
            </span>
          ) : (
            <span className="text-amber-500 flex items-center gap-1">
              <div className="i-ph:warning-circle-bold w-3.5 h-3.5" />
              {desktop.codexStatus?.installed ? 'نیاز به ورود (codex login)' : 'ابزار codex یافت نشد'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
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

  if (!canUsePersonalApiKeys) {
    return (
      <div className="flex items-center justify-between py-3 px-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-bolt-elements-textSecondary">سرویس {provider?.name}:</span>
          <div className="flex items-center gap-1.5 text-xs text-green-500">
            <div className="i-ph:shield-check-fill w-4 h-4" />
            <span>کلید API به‌صورت خودکار و ایمن توسط سرور CodeArt مدیریت می‌شود</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between py-3 px-1">
      <div className="flex items-center gap-2 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-bolt-elements-textSecondary">کلید API برای {provider?.name}:</span>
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
          </>
        )}
      </div>
    </div>
  );
};
