import Cookies from 'js-cookie';
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogDescription, DialogRoot, DialogTitle } from '~/components/ui/Dialog';
import { API_KEYS_UPDATED_EVENT, type ApiKeysUpdatedDetail } from '~/lib/api/apiKeys';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import { getAll, openDatabase } from '~/lib/persistence/db';
import type { MCPConfig } from '~/lib/services/mcpService';
import { isUnauthenticatedError, useMCPStore } from '~/lib/stores/mcp';
import { DEFAULT_AVATARS, DEFAULT_AVATAR, updateProfile } from '~/lib/stores/profile';
import { providersStore, updateProviderSettings } from '~/lib/stores/settings';
import { setTheme, themeStore } from '~/lib/stores/theme';
import { THEMES, type Theme } from '~/types/theme';
import { PROVIDER_LIST } from '~/utils/constants';

const COMPLETED_KEY = 'bolt_onboarding_completed';
const EMPTY_MCP_CONFIG = { mcpServers: {} };

export function FirstRunOnboarding() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<string>(DEFAULT_AVATAR);
  const [providerName, setProviderName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [mcpText, setMcpText] = useState(JSON.stringify(EMPTY_MCP_CONFIG, null, 2));
  const [selectedTheme, setSelectedTheme] = useState<Theme>(() => themeStore.get());

  const [interfaceOptions, setInterfaceOptions] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('bolt_interface_options') || '{}');
      return {
        accentIntensity: typeof saved.accentIntensity === 'number' ? saved.accentIntensity : 50,
        cornerRadius: ['sharp', 'soft', 'round'].includes(saved.cornerRadius) ? saved.cornerRadius : 'soft',
        compactMode: Boolean(saved.compactMode),
        animatedTransitions: saved.animatedTransitions !== false,
      };
    } catch {
      return { accentIntensity: 50, cornerRadius: 'soft', compactMode: false, animatedTransitions: true };
    }
  });

  const [error, setError] = useState('');
  const [deferred, setDeferred] = useState('');
  const [saving, setSaving] = useState(false);

  const initializeMcp = useMCPStore((store) => store.initialize);
  const updateMcpSettings = useMCPStore((store) => store.updateSettings);
  const saveMcpSettingsLocally = useMCPStore((store) => store.saveSettingsLocally);
  const mcpInitialized = useMCPStore((store) => store.isInitialized);
  const stepTitles = useMemo(() => ['پروفایل شما', 'اتصال هوش مصنوعی', 'سرورهای MCP', 'ظاهر برنامه'], []);

  useEffect(() => {
    let active = true;

    const checkFirstRun = async () => {
      if (localStorage.getItem(COMPLETED_KEY)) {
        return;
      }

      try {
        const storedProfile = localStorage.getItem('bolt_profile');
        const profile = storedProfile ? (JSON.parse(storedProfile) as { username?: string }) : undefined;

        const hasExistingSetup = Boolean(
          profile?.username ||
          localStorage.getItem('bolt_theme') ||
          localStorage.getItem('provider_settings') ||
          localStorage.getItem('bolt_user_profile') ||
          Cookies.get('apiKeys'),
        );

        const db = await openDatabase();
        const existingChats = db ? await getAll(db) : [];
        db?.close();

        if (!active) {
          return;
        }

        if (hasExistingSetup || existingChats.length > 0) {
          localStorage.setItem(COMPLETED_KEY, 'true');
          return;
        }

        setOpen(true);
      } catch (err) {
        console.error('Could not check first-run setup state:', err);

        if (active) {
          setOpen(true);
        }
      }
    };
    void checkFirstRun();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (open && !mcpInitialized) {
      void initializeMcp();
    }
  }, [open, mcpInitialized, initializeMcp]);

  const finish = () => {
    localStorage.setItem(COMPLETED_KEY, 'true');
    setOpen(false);
  };

  /*
   * Step 2 is optional and runs before the visitor necessarily has a session.
   * Anything that only means "sign in first" is answered by keeping the JSON in
   * localStorage and moving on; the text is shown again on the next attempt.
   */
  const saveMcpDeferred = (config: MCPConfig) => {
    saveMcpSettingsLocally({ ...useMCPStore.getState().settings, mcpConfig: config });
    setDeferred(
      'پیکربندی MCP روی این مرورگر ذخیره شد؛ پس از ورود به حساب کاربری، از بخش تنظیمات ← سرورهای MCP اعمال می‌شود.',
    );
  };

  const saveApiKey = () => {
    const current = Cookies.get('apiKeys');

    let keys: Record<string, string> = {};

    try {
      keys = current ? (JSON.parse(current) as Record<string, string>) : {};
    } catch {
      keys = {};
    }

    if (providerName && apiKey.trim()) {
      const apiKeys = { ...keys, [providerName]: apiKey.trim() };
      setSecureCookie('apiKeys', JSON.stringify(apiKeys), { expires: 365 });
      window.dispatchEvent(
        new CustomEvent<ApiKeysUpdatedDetail>(API_KEYS_UPDATED_EVENT, { detail: { apiKeys, providerName } }),
      );
    }

    /*
     * Onboarding is an explicit provider selection step. Start with other
     * providers disabled and enable only the selected provider when a key was
     * supplied. Users can enable additional providers later in Settings.
     */
    const currentProviders = providersStore.get();
    Object.keys(currentProviders).forEach((name) => {
      updateProviderSettings(name, { enabled: name === providerName && Boolean(apiKey.trim()) });
    });

    const providerSettings = providersStore.get();
    setSecureCookie(
      'providers',
      JSON.stringify(
        Object.fromEntries(Object.entries(providerSettings).map(([name, provider]) => [name, provider.settings])),
      ),
    );
  };

  const next = async () => {
    setError('');

    if (step === 0 && name.trim()) {
      updateProfile({ username: name.trim(), avatar });
    } else if (step === 0) {
      updateProfile({ avatar });
    }

    if (step === 1) {
      saveApiKey();
    }

    if (step === 2) {
      let config: MCPConfig;

      try {
        config = JSON.parse(mcpText) as MCPConfig;

        if (!config || typeof config.mcpServers !== 'object' || config.mcpServers === null) {
          throw new Error('پیکربندی باید شامل یک شیء mcpServers باشد.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'پیکربندی MCP قابل ذخیره نیست.');

        return;
      }

      const currentSettings = useMCPStore.getState().settings;

      /*
       * Untouched default: there is nothing to push, so no request and no error
       * for a visitor who has not signed in yet.
       */
      if (JSON.stringify(config) === JSON.stringify(currentSettings.mcpConfig)) {
        setDeferred('');
      } else {
        setSaving(true);

        try {
          await updateMcpSettings({ ...currentSettings, mcpConfig: config });
          setDeferred('');
        } catch (err) {
          if (isUnauthenticatedError(err)) {
            saveMcpDeferred(config);
          } else {
            setError(err instanceof Error ? err.message : 'پیکربندی MCP قابل ذخیره نیست.');
            setSaving(false);

            return;
          }
        }

        setSaving(false);
      }
    }

    if (step === 3) {
      setTheme(selectedTheme);
      localStorage.setItem('bolt_interface_options', JSON.stringify(interfaceOptions));

      const root = document.documentElement;
      root.dataset.accentIntensity = String(interfaceOptions.accentIntensity);
      root.style.setProperty('--interface-accent-strength', `${interfaceOptions.accentIntensity}%`);
      root.dataset.cornerRadius = interfaceOptions.cornerRadius;
      root.dataset.compactMode = String(interfaceOptions.compactMode);
      root.dataset.animatedTransitions = String(interfaceOptions.animatedTransitions);
    }

    if (step >= 3) {
      finish();
    } else {
      setStep((current) => current + 1);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <DialogRoot
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setOpen(true);
        }
      }}
    >
      <Dialog
        backdropClassName="!bg-[#09080f]/80 !backdrop-blur-md bg-[radial-gradient(ellipse_at_top,_rgba(91,33,182,0.18),_transparent_55%)]"
        className="w-[min(560px,calc(100vw-2rem))] max-h-[90vh] overflow-y-auto !rounded-xl !border-[#302e39] !bg-[#1b1a22] p-6 !text-[#f4f1fa]"
        showCloseButton={false}
      >
        <div className="mb-5">
          <div className="mb-2 text-xs font-medium text-[#a09baa]">
            مرحله {step + 1} از {stepTitles.length}
          </div>
          <div className="mb-3 flex gap-1" aria-hidden="true">
            {stepTitles.map((title, index) => (
              <span
                key={title}
                className={`h-1 flex-1 rounded-full ${index <= step ? 'bg-[#8b5cf6]' : 'bg-[#393641]'}`}
              />
            ))}
          </div>
          <DialogTitle className="text-xl font-semibold">به CodeArt خوش آمدید</DialogTitle>
          <DialogDescription className="mt-1 text-sm !text-[#a09baa]">
            بیایید فضای کاری شما را آماده کنیم. موارد اختیاری را می‌توانید خالی بگذارید و بعداً در تنظیمات تغییر دهید.
          </DialogDescription>
        </div>

        {step === 0 && (
          <div className="space-y-3">
            <label className="block text-sm font-medium" htmlFor="onboarding-name">
              نام شما چیست؟
            </label>
            <input
              id="onboarding-name"
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="نام یا نام کاربری شما"
              className="w-full rounded-md border border-[#302e39] bg-[#121116] px-3 py-2 text-sm text-[#f4f1fa] outline-none focus:border-[#8b5cf6]"
            />
            <div>
              <span className="mb-2 block text-sm font-medium">انتخاب تصویر پروفایل</span>
              <div className="flex flex-wrap items-center gap-3">
                {DEFAULT_AVATARS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-label={`Use ${preset.name} avatar`}
                    aria-pressed={avatar === preset.src}
                    onClick={() => setAvatar(preset.src)}
                    className={`h-14 w-14 overflow-hidden rounded-full border-2 ${avatar === preset.src ? 'border-[#8b5cf6] ring-2 ring-[#8b5cf6]/40' : 'border-[#393641]'}`}
                  >
                    <img src={preset.src} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
                <label className="flex h-14 cursor-pointer items-center rounded-md border border-dashed border-[#393641] px-3 text-xs text-[#a09baa] hover:bg-[#25232d]">
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];

                      if (!file) {
                        return;
                      }

                      if (!file.type.startsWith('image/')) {
                        setError('لطفاً یک فایل تصویری انتخاب کنید.');
                        return;
                      }

                      if (file.size > 2 * 1024 * 1024) {
                        setError('حجم تصویر باید کمتر از ۲ مگابایت باشد.');
                        return;
                      }

                      const reader = new FileReader();

                      reader.onload = () => {
                        if (typeof reader.result === 'string') {
                          setAvatar(reader.result);
                          setError('');
                        } else {
                          setError('خواندن تصویر ناموفق بود.');
                        }
                      };
                      reader.onerror = () => setError('خواندن تصویر ناموفق بود.');
                      reader.readAsDataURL(file);
                      event.target.value = '';
                    }}
                  />
                  آپلود تصویر
                </label>
                {avatar.startsWith('data:image/') && (
                  <img
                    src={avatar}
                    alt="پیش‌نمایش تصویر پروفایل"
                    className="h-14 w-14 rounded-full border border-[#393641] object-cover"
                  />
                )}
              </div>
              {error && (
                <p role="alert" className="mt-2 text-xs text-red-500">
                  {error}
                </p>
              )}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-3">
            <p className="text-sm text-[#a09baa]">
              سرویس‌دهنده هوش مصنوعی خود را انتخاب کنید و کلید API را وارد نمایید. می‌توانید این مرحله را رد کرده و از
              مدل‌های محلی یا تنظیمات سرور استفاده کنید.
            </p>
            <label className="block text-sm font-medium" htmlFor="onboarding-provider">
              سرویس‌دهنده هوش مصنوعی
            </label>
            <select
              id="onboarding-provider"
              value={providerName}
              onChange={(event) => setProviderName(event.target.value)}
              className="w-full rounded-md border border-[#302e39] bg-[#121116] px-3 py-2 text-sm text-[#f4f1fa]"
            >
              <option value="">فعلاً هیچ‌کدام</option>
              {PROVIDER_LIST.map((provider) => (
                <option key={provider.name} value={provider.name}>
                  {provider.name}
                </option>
              ))}
            </select>
            <label className="block text-sm font-medium" htmlFor="onboarding-api-key">
              کلید API
            </label>
            <input
              id="onboarding-api-key"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="کلید API را وارد کنید"
              className="w-full rounded-md border border-[#302e39] bg-[#121116] px-3 py-2 text-sm text-[#f4f1fa] outline-none focus:border-[#8b5cf6]"
            />
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <p className="text-sm text-[#a09baa]">
              در صورت نیاز، تنظیمات سرورهای MCP را در قالب JSON وارد کنید. این بخش اختیاری است و بعداً در تنظیمات قابل
              تغییر خواهد بود.
            </p>
            <label className="block text-sm font-medium" htmlFor="onboarding-mcp">
              پیکربندی MCP
            </label>
            <textarea
              id="onboarding-mcp"
              dir="ltr"
              spellCheck={false}
              value={mcpText}
              onChange={(event) => setMcpText(event.target.value)}
              rows={9}
              className="w-full resize-y rounded-md border border-[#302e39] bg-[#121116] px-3 py-2 font-mono text-xs text-[#f4f1fa] outline-none focus:border-[#8b5cf6]"
            />
            {error && (
              <p role="alert" className="text-sm text-red-500">
                {error}
              </p>
            )}
            {deferred && !error && (
              <p className="rounded-md bg-[#22212a] p-3 text-xs leading-5 text-[#e5c07b]">{deferred}</p>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="onboarding-theme">
                تم رنگی
              </label>
              <select
                id="onboarding-theme"
                value={selectedTheme}
                onChange={(event) => setSelectedTheme(event.target.value as Theme)}
                className="w-full rounded-md border border-[#302e39] bg-[#121116] px-3 py-2 text-sm text-[#f4f1fa]"
              >
                {(['light', 'dark'] as const).map((mode) => (
                  <optgroup key={mode} label={mode === 'light' ? 'تم‌های روشن' : 'تم‌های تیره'}>
                    {THEMES.filter((theme) => theme.mode === mode).map((theme) => (
                      <option key={theme.id} value={theme.id}>
                        {theme.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="rounded-md bg-[#22212a] p-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  شدت رنگ تاکیدی <span className="text-[#a09baa]">({interfaceOptions.accentIntensity}٪)</span>
                </span>
                <input
                  aria-label="شدت رنگ تاکیدی"
                  type="range"
                  min="0"
                  max="100"
                  value={interfaceOptions.accentIntensity}
                  onChange={(event) =>
                    setInterfaceOptions({ ...interfaceOptions, accentIntensity: Number(event.target.value) })
                  }
                  className="w-1/2 accent-[#8b5cf6]"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-md bg-[#22212a] p-3">
              <span className="text-sm">انحنای گوشه‌ها</span>
              <div className="flex gap-1" role="group" aria-label="انحنای گوشه‌ها">
                {(
                  [
                    ['sharp', 'تیز'],
                    ['soft', 'ملایم'],
                    ['round', 'گرد'],
                  ] as const
                ).map(([radius, radiusLabel]) => (
                  <button
                    key={radius}
                    type="button"
                    aria-pressed={interfaceOptions.cornerRadius === radius}
                    onClick={() => setInterfaceOptions({ ...interfaceOptions, cornerRadius: radius })}
                    className={`appearance-none rounded-md px-2.5 py-1 text-xs ${interfaceOptions.cornerRadius === radius ? 'bg-[#8b5cf6] text-white' : 'bg-[#302e39] text-[#b8b3c2]'}`}
                  >
                    {radiusLabel}
                  </button>
                ))}
              </div>
            </div>

            {(
              [
                ['compactMode', 'حالت فشرده', 'فاصله کمتر در فهرست‌ها و کارت‌ها'],
                ['animatedTransitions', 'انیمیشن‌های نرم', 'جلوه‌های حرکتی هنگام تغییر بخش‌ها'],
              ] as const
            ).map(([key, label, description]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-md bg-[#22212a] p-3"
              >
                <span>
                  <span className="block text-sm">{label}</span>
                  <span className="text-xs text-[#a09baa]">{description}</span>
                </span>
                <input
                  type="checkbox"
                  checked={interfaceOptions[key]}
                  onChange={(event) => setInterfaceOptions({ ...interfaceOptions, [key]: event.target.checked })}
                  className="h-4 w-4 accent-[#8b5cf6]"
                />
              </label>
            ))}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <div className="flex gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((current) => current - 1)}
                className="appearance-none rounded-md border border-[#393641] bg-[#302e39] px-4 py-2 text-sm text-[#eeeaf5] hover:bg-[#3b3846] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b5cf6]"
              >
                قبلی
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void next()}
              className="rounded-md bg-[#8b5cf6] px-4 py-2 text-sm font-medium text-white hover:bg-[#9a6bff] disabled:opacity-60"
            >
              {saving ? 'در حال ذخیره…' : step === 3 ? 'پایان راه‌اندازی' : 'ادامه'}
            </button>
          </div>
        </div>
      </Dialog>
    </DialogRoot>
  );
}
