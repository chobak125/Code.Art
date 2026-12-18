import { create } from 'zustand';
import { isConnectorEnabledInPlatform } from '~/config/platform';
import { chatId } from '~/lib/persistence/useChatHistory';
import type { MCPConfig, MCPServerTools } from '~/lib/services/mcpService';
import { activeProjectId } from '~/lib/stores/project';

const MCP_SETTINGS_KEY = 'mcp_settings';
const isBrowser = typeof window !== 'undefined';

export type ConnectorId = 'github' | 'gitlab' | 'vercel' | 'netlify' | 'browserUseCloud';

type MCPSettings = {
  mcpConfig: MCPConfig;
  maxLLMSteps: number;
  webSearchEnabled: boolean;
  connectorEnabled: {
    [connector in ConnectorId]: boolean;
  };
  toolEnabled: Record<string, boolean>;
};

const defaultSettings = {
  maxLLMSteps: 5,
  webSearchEnabled: true,
  connectorEnabled: {
    github: false,
    gitlab: false,
    vercel: false,
    netlify: false,
    browserUseCloud: false,
  },
  mcpConfig: {
    mcpServers: {},
  },
  toolEnabled: {},
} satisfies MCPSettings;

type Store = {
  isInitialized: boolean;
  settings: MCPSettings;
  serverTools: MCPServerTools;
  error: string | null;
  isUpdatingConfig: boolean;
};

type Actions = {
  initialize: () => Promise<void>;
  updateSettings: (settings: MCPSettings) => Promise<void>;
  saveSettingsLocally: (settings: MCPSettings) => void;
  setWebSearchEnabled: (enabled: boolean) => void;
  setConnectorEnabled: (connector: keyof MCPSettings['connectorEnabled'], enabled: boolean) => void;
  setToolEnabled: (toolName: string, enabled: boolean) => void;
  checkServersAvailabilities: () => Promise<void>;
};

/**
 * A rejected MCP endpoint keeps the canonical envelope fields on the error.
 *
 * Callers branch on `code`/`action` instead of matching on message text, which
 * is the whole point of the taxonomy in `~/lib/common/canonical-error`.
 */
export type MCPSettingsError = Error & {
  code?: string;
  status?: number;
  action?: string;
};

/**
 * Turns a non-OK MCP response into a readable error.
 *
 * This used to throw `Server responded with 401: `, i.e. a bare status code in
 * an English sentence, while the server had already answered with the Persian
 * reason and a `login` action. The first-run wizard showed that code to the user
 * as if it were the failure itself.
 */
async function toSettingsError(response: Response): Promise<MCPSettingsError> {
  const body = (await response.json().catch(() => null)) as {
    message?: string;
    code?: string;
    action?: string;
    statusCode?: number;
  } | null;

  const error = new Error(
    body?.message || `ذخیره‌سازی تنظیمات MCP با خطا مواجه شد (کد ${response.status}).`,
  ) as MCPSettingsError;

  error.code = body?.code;
  error.status = body?.statusCode ?? response.status;
  error.action = body?.action;

  return error;
}

/**
 * True when the caller simply is not signed in yet.
 *
 * First-run setup runs before authentication, and an unsaved MCP configuration
 * there is a deferral, not a failure the user has to fix right now.
 */
export function isUnauthenticatedError(error: unknown): boolean {
  const candidate = error as { code?: string; status?: number } | undefined;

  return candidate?.code === 'unauthorized' || candidate?.status === 401;
}

export const useMCPStore = create<Store & Actions>((set, get) => ({
  isInitialized: false,
  settings: defaultSettings,
  serverTools: {},
  error: null,
  isUpdatingConfig: false,
  initialize: async () => {
    if (get().isInitialized) {
      return;
    }

    if (isBrowser) {
      const savedConfig = localStorage.getItem(MCP_SETTINGS_KEY);

      if (savedConfig) {
        let settings: MCPSettings | undefined;

        try {
          const savedSettings = JSON.parse(savedConfig) as Partial<MCPSettings>;

          const mergedConnectors = { ...defaultSettings.connectorEnabled, ...savedSettings.connectorEnabled };

          for (const id of Object.keys(mergedConnectors) as ConnectorId[]) {
            if (!isConnectorEnabledInPlatform(id)) {
              mergedConnectors[id] = false;
            }
          }

          settings = {
            ...defaultSettings,
            ...savedSettings,
            connectorEnabled: mergedConnectors,
            toolEnabled: { ...defaultSettings.toolEnabled, ...savedSettings.toolEnabled },
          };

          const serverTools = await updateServerConfig(settings.mcpConfig);
          set(() => ({ settings: settings!, serverTools }));
        } catch (error) {
          /*
           * An anonymous visitor has nothing to sync against yet: keep the locally
           * saved config instead of showing a failure the user cannot act on.
           */
          if (settings && isUnauthenticatedError(error)) {
            set(() => ({ settings }));
          } else {
            console.error('Error applying saved mcp config:', error);
            set(() => ({
              error: error instanceof Error ? error.message : String(error),
            }));
          }
        }
      } else {
        localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(defaultSettings));
      }
    }

    set(() => ({ isInitialized: true }));
  },
  updateSettings: async (newSettings: MCPSettings) => {
    if (get().isUpdatingConfig) {
      return;
    }

    try {
      set(() => ({ isUpdatingConfig: true }));

      const serverTools = await updateServerConfig(newSettings.mcpConfig);

      if (isBrowser) {
        localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(newSettings));
      }

      set(() => ({ settings: newSettings, serverTools }));
    } catch (error) {
      throw error;
    } finally {
      set(() => ({ isUpdatingConfig: false }));
    }
  },
  saveSettingsLocally: (newSettings: MCPSettings) => {
    if (isBrowser) {
      localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(newSettings));
    }

    set(() => ({ settings: newSettings }));
  },
  setWebSearchEnabled: (enabled: boolean) => {
    const settings = { ...get().settings, webSearchEnabled: enabled };

    if (isBrowser) {
      localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(settings));
    }

    set({ settings });
  },
  setConnectorEnabled: (connector, enabled) => {
    const settings = {
      ...get().settings,
      connectorEnabled: { ...get().settings.connectorEnabled, [connector]: enabled },
    };

    if (isBrowser) {
      localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(settings));
    }

    set({ settings });
  },
  setToolEnabled: (toolName, enabled) => {
    const settings = {
      ...get().settings,
      toolEnabled: { ...get().settings.toolEnabled, [toolName]: enabled },
    };

    if (isBrowser) {
      localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(settings));
    }

    set({ settings });
  },
  checkServersAvailabilities: async () => {
    const projectId = activeProjectId.get() || chatId.get() || 'default';

    const response = await fetch(`/api/mcp-check?projectId=${encodeURIComponent(projectId)}`, {
      method: 'GET',
    });

    if (!response.ok) {
      throw await toSettingsError(response);
    }

    const serverTools = (await response.json()) as MCPServerTools;

    set(() => ({ serverTools }));
  },
}));

async function updateServerConfig(config: MCPConfig) {
  const projectId = activeProjectId.get() || chatId.get() || 'default';

  const response = await fetch(`/api/mcp-update-config?projectId=${encodeURIComponent(projectId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });

  if (!response.ok) {
    throw await toSettingsError(response);
  }

  const data = (await response.json()) as MCPServerTools;

  return data;
}
