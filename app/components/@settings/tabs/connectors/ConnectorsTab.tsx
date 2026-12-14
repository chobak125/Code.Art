import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import BrowserUseCloudTab from '~/components/@settings/tabs/connectors/BrowserUseCloudTab';
import GitHubTab from '~/components/@settings/tabs/github/GitHubTab';
import GitLabTab from '~/components/@settings/tabs/gitlab/GitLabTab';
import NetlifyTab from '~/components/@settings/tabs/netlify/NetlifyTab';
import ProjectDatabaseTab from '~/components/@settings/tabs/project-db/ProjectDatabaseTab';
import VercelTab from '~/components/@settings/tabs/vercel/VercelTab';
import { Dialog, DialogDescription, DialogRoot, DialogTitle, DialogButton } from '~/components/ui/Dialog';
import { Switch } from '~/components/ui/Switch';
import { isConnectorEnabledInPlatform } from '~/config/platform';
import { activateConnector, type ConnectorActivationId } from '~/lib/services/connectorActivation';
import { useMCPStore, type ConnectorId } from '~/lib/stores/mcp';
import { classNames } from '~/utils/classNames';

type ConnectorType = 'github' | 'gitlab' | 'vercel' | 'netlify' | 'project-db' | 'browser-use-cloud';

interface Connector {
  id: ConnectorType;
  name: string;
  description: string;
  icon: React.ReactNode;
  category: 'source-control' | 'deployment' | 'database' | 'browser-automation';
}

// GitHub icon
const GitHubIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5">
    <path
      fill="currentColor"
      d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"
    />
  </svg>
);

// GitLab icon
const GitLabIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5">
    <path
      fill="currentColor"
      d="M22.65 14.39L12 22.13 1.35 14.39a.84.84 0 0 1-.3-.94l1.22-3.78 2.44-7.51A.42.42 0 0 1 4.82 2a.43.43 0 0 1 .58 0 .42.42 0 0 1 .11.18l2.44 7.49h8.1l2.44-7.51A.42.42 0 0 1 18.6 2a.43.43 0 0 1 .58 0 .42.42 0 0 1 .11.18l2.44 7.51L23 13.45a.84.84 0 0 1-.35.94z"
    />
  </svg>
);

// Vercel icon
const VercelIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5">
    <path fill="currentColor" d="m12 2 10 18H2z" />
  </svg>
);

// Netlify icon
const NetlifyIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5">
    <path
      fill="currentColor"
      d="M16.934 8.519a1.044 1.044 0 0 1 .303-.23l2.349-1.045a.983.983 0 0 1 .905 0c.264.12.49.328.651.599l.518 1.065c.17.35.17.761 0 1.11l-.518 1.065a1.119 1.119 0 0 1-.651.599l-2.35 1.045a1.013 1.013 0 0 1-.904 0l-2.35-1.045a1.119 1.119 0 0 1-.651-.599L13.718 9.02a1.2 1.2 0 0 1 0-1.11l.518-1.065a1.119 1.119 0 0 1 .651-.599l2.35-1.045a.983.983 0 0 1 .697-.061zm-6.051 5.751a1.044 1.044 0 0 1 .303-.23l2.349-1.045a.983.983 0 0 1 .905 0c.264.12.49.328.651.599l.518 1.065c.17.35.17.761 0 1.11l-.518 1.065a1.119 1.119 0 0 1-.651.599l-2.35 1.045a1.013 1.013 0 0 1-.904 0l-2.35-1.045a1.119 1.119 0 0 1-.651-.599l-.518-1.065a1.2 1.2 0 0 1 0-1.11l.518-1.065a1.119 1.119 0 0 1 .651-.599l2.35-1.045a.983.983 0 0 1 .697-.061z"
    />
  </svg>
);

const DatabaseIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6">
    <ellipse cx="12" cy="5.5" rx="7.5" ry="3" />
    <path d="M4.5 5.5v13c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-13" />
    <path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3" />
  </svg>
);

const CONNECTORS: Connector[] = [
  {
    id: 'github',
    name: 'GitHub',
    description: 'اتصال حساب گیت‌هاب برای مدیریت مخازن کد و کنترل نسخه',
    icon: <GitHubIcon />,
    category: 'source-control',
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    description: 'یکپارچه‌سازی با گیت‌لب برای میزبانی کد و پایپ‌لاین‌های CI/CD',
    icon: <GitLabIcon />,
    category: 'source-control',
  },
  {
    id: 'vercel',
    name: 'Vercel',
    description: 'انتشار و مدیریت پروژه‌ها در پلتفرم Vercel',
    icon: <VercelIcon />,
    category: 'deployment',
  },
  {
    id: 'netlify',
    name: 'Netlify',
    description: 'انتشار و مدیریت وب‌سایت‌ها در Netlify',
    icon: <NetlifyIcon />,
    category: 'deployment',
  },
  {
    id: 'project-db',
    name: 'دیتابیس داخلی CodeArt',
    description: 'دیتابیس PostgreSQL ایزوله و اختصاصی برای هر پروژه روی سرور CodeArt',
    icon: <DatabaseIcon />,
    category: 'database',
  },
  {
    id: 'browser-use-cloud',
    name: 'Browser Use Cloud',
    description: 'اجرای خودکار وظایف مرورگر در فضای ابری',
    icon: <div className="i-ph:globe-hemisphere-west w-5 h-5" />,
    category: 'browser-automation',
  },
];

const CATEGORY_LABELS = {
  'source-control': 'کنترل نسخه و سورس‌کد',
  deployment: 'انتشار (Deployment)',
  database: 'دیتابیس و بک‌اند',
  'browser-automation': 'اتوماسیون مرورگر',
};

export default function ConnectorsTab() {
  const [selectedConnector, setSelectedConnector] = useState<ConnectorType | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [credentialConnector, setCredentialConnector] = useState<Connector | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [credentialError, setCredentialError] = useState('');
  const [isActivating, setIsActivating] = useState(false);
  const connectorEnabled = useMCPStore((state) => state.settings.connectorEnabled);
  const isInitialized = useMCPStore((state) => state.isInitialized);
  const initialize = useMCPStore((state) => state.initialize);
  const setConnectorEnabled = useMCPStore((state) => state.setConnectorEnabled);

  useEffect(() => {
    if (!isInitialized) {
      void initialize();
    }
  }, [initialize, isInitialized]);

  const getActivationId = (connector: Connector): ConnectorActivationId | null =>
    connector.id === 'browser-use-cloud' ? 'browserUseCloud' : connector.id === 'project-db' ? null : connector.id;

  const getSettingsId = (connector: Connector): ConnectorId | null =>
    connector.id === 'browser-use-cloud' ? 'browserUseCloud' : connector.id === 'project-db' ? null : connector.id;

  const handleConnectorToggle = async (connector: Connector, enabled: boolean) => {
    const settingsId = getSettingsId(connector);

    if (!settingsId) {
      setSelectedConnector(connector.id);
      return;
    }

    if (!enabled) {
      setConnectorEnabled(settingsId, false);
      toast.info(`${connector.name} غیرفعال شد.`);

      return;
    }

    setIsActivating(true);

    try {
      await activateConnector(getActivationId(connector)!);
      setConnectorEnabled(settingsId, true);
      toast.success(`${connector.name} فعال شد. می‌توانید تنظیمات آن را در همین بخش انجام دهید.`);
    } catch (error) {
      setCredentialConnector(connector);
      setApiKey('');
      setCredentialError(
        error instanceof Error ? error.message : 'برای فعال‌سازی این سرویس، یک کلید API معتبر وارد کنید.',
      );
    } finally {
      setIsActivating(false);
    }
  };

  const handleCredentialSubmit = async () => {
    if (!credentialConnector) {
      return;
    }

    const activationId = getActivationId(credentialConnector);
    const settingsId = getSettingsId(credentialConnector);

    if (!activationId || !settingsId) {
      setCredentialConnector(null);
      return;
    }

    setIsActivating(true);
    setCredentialError('');

    try {
      await activateConnector(activationId, apiKey);
      setConnectorEnabled(settingsId, true);
      toast.success(`${credentialConnector.name} فعال شد. اکنون می‌توانید آن را پیکربندی کنید.`);
      setCredentialConnector(null);
      setApiKey('');
    } catch (error) {
      setCredentialError(
        error instanceof Error
          ? error.message
          : 'اعتبارسنجی این کلید API ناموفق بود. سرویس همچنان غیرفعال باقی می‌ماند.',
      );
    } finally {
      setIsActivating(false);
    }
  };

  const closeCredentialDialog = () => {
    if (!isActivating) {
      if (credentialConnector) {
        toast.info(`تا زمانی که کلید API معتبر وارد نشود، ${credentialConnector.name} غیرفعال می‌ماند.`);
      }

      setCredentialConnector(null);
      setApiKey('');
      setCredentialError('');
    }
  };

  const isPlatformEnabled = (connector: Connector): boolean => {
    if (connector.id === 'project-db') {
      return true;
    }

    const settingsId = connector.id === 'browser-use-cloud' ? 'browserUseCloud' : connector.id;

    return isConnectorEnabledInPlatform(settingsId);
  };

  // Filter out external cloud deployment/browser connectors disabled in v1, keeping the internal database visible
  const visibleConnectors = CONNECTORS.filter(isPlatformEnabled);

  // Group connectors by category
  const connectorsByCategory = visibleConnectors.reduce(
    (acc, connector) => {
      if (!acc[connector.category]) {
        acc[connector.category] = [];
      }

      acc[connector.category].push(connector);

      return acc;
    },
    {} as Record<string, Connector[]>,
  );

  const handleBack = () => {
    setSelectedConnector(null);
  };

  const renderConnectorContent = () => {
    switch (selectedConnector) {
      case 'github':
        return <GitHubTab />;
      case 'gitlab':
        return <GitLabTab />;
      case 'vercel':
        return <VercelTab />;
      case 'netlify':
        return <NetlifyTab />;
      case 'project-db':
        return <ProjectDatabaseTab />;
      case 'browser-use-cloud':
        return <BrowserUseCloudTab />;
      default:
        return null;
    }
  };

  if (selectedConnector) {
    return (
      <div className="space-y-4">
        <button
          onClick={handleBack}
          className="flex appearance-none items-center gap-2 border-0 bg-transparent text-sm text-bolt-elements-textSecondary transition-colors hover:text-bolt-elements-textPrimary"
        >
          <div className="i-ph:arrow-right w-4 h-4" />
          بازگشت به سرویس‌های متصل
        </button>
        {renderConnectorContent()}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <div className="flex items-center gap-3 mb-2">
          <div className="i-ph:plug w-6 h-6 text-bolt-elements-item-contentAccent" />
          <h2 className="text-lg font-medium text-bolt-elements-textPrimary">سرویس‌های متصل</h2>
        </div>
        <p className="text-sm text-bolt-elements-textSecondary">
          ابزارها و سرویس‌های توسعه خود را در یک جا متصل و مدیریت کنید
        </p>
      </motion.div>

      {/* Category Filter */}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => setSelectedCategory(null)}
          className={classNames(
            'appearance-none rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
            selectedCategory === null
              ? 'border-bolt-elements-borderColorActive bg-bolt-elements-item-backgroundAccent text-bolt-elements-item-contentAccent'
              : 'border-bolt-elements-borderColor bg-transparent text-bolt-elements-textSecondary hover:border-bolt-elements-borderColorActive hover:text-bolt-elements-textPrimary',
          )}
        >
          همه
        </button>
        {Object.keys(connectorsByCategory).map((category) => (
          <button
            key={category}
            onClick={() => setSelectedCategory(category)}
            className={classNames(
              'appearance-none rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
              selectedCategory === category
                ? 'border-bolt-elements-borderColorActive bg-bolt-elements-item-backgroundAccent text-bolt-elements-item-contentAccent'
                : 'border-bolt-elements-borderColor bg-transparent text-bolt-elements-textSecondary hover:border-bolt-elements-borderColorActive hover:text-bolt-elements-textPrimary',
            )}
          >
            {CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]}
          </button>
        ))}
      </div>

      {/* Connectors Grid */}
      <div className="space-y-8">
        {Object.entries(connectorsByCategory).map(([category, connectors]) => {
          // Filter by selected category if one is selected
          if (selectedCategory && category !== selectedCategory) {
            return null;
          }

          return (
            <div key={category} className="space-y-4">
              {!selectedCategory && (
                <h3 className="text-sm font-medium text-bolt-elements-textPrimary">
                  {CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]}
                </h3>
              )}
              <div className="space-y-3">
                {connectors.map((connector, index) => {
                  const settingsId = getSettingsId(connector);
                  const platformEnabled = isPlatformEnabled(connector);

                  return (
                    <motion.div
                      key={connector.id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05 }}
                      className={classNames(
                        'group flex w-full items-center gap-4 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-5 py-4 text-start text-bolt-elements-textPrimary transition-colors',
                        platformEnabled
                          ? 'hover:border-bolt-elements-borderColorActive hover:bg-bolt-elements-background-depth-3'
                          : 'opacity-65',
                      )}
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-bolt-elements-background-depth-3 text-bolt-elements-textSecondary">
                        {connector.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-semibold text-bolt-elements-textPrimary">{connector.name}</h4>
                          <span className="rounded-full bg-bolt-elements-background-depth-3 px-2 py-0.5 text-[11px] text-bolt-elements-textSecondary">
                            {CATEGORY_LABELS[connector.category]}
                          </span>
                          {!platformEnabled && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                              غیرفعال (دیتابیس داخلی سرور در راه است)
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-bolt-elements-textSecondary">{connector.description}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-4">
                        {settingsId ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-bolt-elements-textSecondary">
                              {platformEnabled && connectorEnabled[settingsId] ? 'روشن' : 'خاموش'}
                            </span>
                            <Switch
                              checked={platformEnabled && connectorEnabled[settingsId]}
                              disabled={!platformEnabled || !isInitialized || isActivating}
                              aria-label={`${connectorEnabled[settingsId] ? 'خاموش کردن' : 'روشن کردن'} ${connector.name}`}
                              onCheckedChange={(enabled) => void handleConnectorToggle(connector, enabled)}
                            />
                          </div>
                        ) : (
                          <span className="text-xs text-bolt-elements-textSecondary">
                            {connector.id === 'project-db' ? 'قابلیت داخلی — بدون کلید API' : ''}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={!platformEnabled}
                          onClick={() => setSelectedConnector(connector.id)}
                          className="flex items-center gap-2 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3 px-3 py-1.5 text-sm font-medium text-bolt-elements-textSecondary transition-colors hover:border-bolt-elements-borderColorActive hover:bg-bolt-elements-background-depth-1 hover:text-bolt-elements-textPrimary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          پیکربندی <span aria-hidden="true">←</span>
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <DialogRoot open={!!credentialConnector} onOpenChange={(open) => !open && closeCredentialDialog()}>
        {credentialConnector && (
          <Dialog className="max-w-[min(520px,calc(100vw-2rem))] p-6" showCloseButton onClose={closeCredentialDialog}>
            <DialogTitle>فعال‌سازی {credentialConnector.name}</DialogTitle>
            <DialogDescription>
              برای روشن شدن این سرویس، یک کلید API معتبر وارد کنید. در صورت نامعتبر بودن کلید، سرویس خاموش باقی می‌ماند.
              پس از فعال‌سازی می‌توانید سایر تنظیمات را در صفحه پیکربندی انجام دهید.
            </DialogDescription>
            <label className="mt-5 block text-sm font-medium" htmlFor="connector-api-key">
              کلید API برای {credentialConnector.name}
            </label>
            <input
              id="connector-api-key"
              type="password"
              autoComplete="new-password"
              dir="ltr"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="کلید API را اینجا جای‌گذاری کنید"
              className="mt-2 w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textSecondary focus:outline-none focus:ring-2 focus:ring-bolt-elements-borderColorActive"
            />
            {credentialError && (
              <p role="alert" className="mt-2 text-sm text-bolt-elements-icon-error">
                {credentialError}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <DialogButton type="secondary" onClick={closeCredentialDialog} disabled={isActivating}>
                انصراف
              </DialogButton>
              <DialogButton type="primary" onClick={() => void handleCredentialSubmit()} disabled={isActivating}>
                {isActivating ? 'در حال بررسی…' : 'اعتبارسنجی و فعال‌سازی'}
              </DialogButton>
            </div>
          </Dialog>
        )}
      </DialogRoot>
    </div>
  );
}
