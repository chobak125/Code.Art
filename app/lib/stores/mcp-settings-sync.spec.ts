/**
 * MCP settings store: how a rejected save reaches the user.
 *
 * The first-run wizard used to render `Server responded with 401: ` because the
 * store threw a bare status line and threw away the canonical body the server
 * had already produced. An anonymous visitor therefore dead-ended on step 3 of a
 * step that is explicitly optional. These tests pin the replacement behaviour:
 * the server's readable message plus `code`/`status`, and a local-only
 * persistence path the wizard can fall back to.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isUnauthenticatedError, useMCPStore } from '~/lib/stores/mcp';

vi.mock('~/lib/persistence/useChatHistory', () => ({
  chatId: { get: () => 'spec-chat' },
}));

vi.mock('~/lib/stores/project', () => ({
  activeProjectId: { get: () => null },
}));

vi.mock('~/config/platform', () => ({
  isConnectorEnabledInPlatform: () => true,
}));

type MCPSettings = ReturnType<typeof useMCPStore.getState>['settings'];

const PRISTINE = {
  isInitialized: false,
  serverTools: {},
  error: null,
  isUpdatingConfig: false,
} as const;

function settingsWith(overrides: Partial<MCPSettings> = {}): MCPSettings {
  return {
    mcpConfig: { mcpServers: { fetch: { type: 'stdio', command: 'npx', args: ['mcp-server-fetch'] } } },
    maxLLMSteps: 5,
    webSearchEnabled: true,
    connectorEnabled: {
      github: false,
      gitlab: false,
      vercel: false,
      netlify: false,
      browserUseCloud: false,
    },
    toolEnabled: {},
    ...overrides,
  };
}

function response(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 401 ? 'Unauthorized' : 'Error',
    json: async () => body,
  } as unknown as Response;
}

const unauthenticatedBody = {
  error: true,
  code: 'unauthorized',
  message: 'برای دسترسی به این بخش ابتدا وارد حساب کاربری خود شوید.',
  statusCode: 401,
  action: 'login',
};

beforeEach(() => {
  localStorage.clear();
  useMCPStore.setState({ ...PRISTINE, settings: settingsWith({ mcpConfig: { mcpServers: {} } }) });
});

describe('rejected MCP saves', () => {
  it('keeps the canonical message and fields instead of a status code', async () => {
    const fetchMock = vi.fn(async () => response(401, unauthenticatedBody));
    vi.stubGlobal('fetch', fetchMock);

    const error = await useMCPStore
      .getState()
      .updateSettings(settingsWith())
      .then(() => undefined)
      .catch((caught) => caught);

    expect(error.message).toBe('برای دسترسی به این بخش ابتدا وارد حساب کاربری خود شوید.');
    expect(error.code).toBe('unauthorized');
    expect(error.status).toBe(401);
    expect(error.action).toBe('login');
    expect(isUnauthenticatedError(error)).toBe(true);

    /* A rejected sync must not be remembered as if it reached the server. */
    expect(localStorage.getItem('mcp_settings')).toBeNull();
    expect(useMCPStore.getState().isUpdatingConfig).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads a readable fallback when the body carries no message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response(500, null)),
    );

    const error = await useMCPStore
      .getState()
      .updateSettings(settingsWith())
      .catch((caught) => caught);

    expect(error.message).toContain('500');
    expect(isUnauthenticatedError(error)).toBe(false);
  });

  it('classifies only unauthenticated rejections', () => {
    expect(isUnauthenticatedError({ code: 'unauthorized' })).toBe(true);
    expect(isUnauthenticatedError({ status: 401 })).toBe(true);
    expect(isUnauthenticatedError({ code: 'rate_limited', status: 429 })).toBe(false);
    expect(isUnauthenticatedError(undefined)).toBe(false);
    expect(isUnauthenticatedError(new Error('boom'))).toBe(false);
  });
});

describe('local-only persistence', () => {
  it('writes localStorage and the store without any request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const next = settingsWith();
    useMCPStore.getState().saveSettingsLocally(next);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(useMCPStore.getState().settings).toEqual(next);
    expect(JSON.parse(localStorage.getItem('mcp_settings') || 'null')).toEqual(next);
  });

  it('keeps a saved config when the initial sync is rejected as unauthenticated', async () => {
    const saved = settingsWith();
    localStorage.setItem('mcp_settings', JSON.stringify(saved));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response(401, unauthenticatedBody)),
    );

    await useMCPStore.getState().initialize();

    const state = useMCPStore.getState();
    expect(state.settings).toEqual(saved);
    expect(state.error).toBeNull();
    expect(state.isInitialized).toBe(true);
  });

  it('still reports a genuine initial-sync failure', async () => {
    localStorage.setItem('mcp_settings', JSON.stringify(settingsWith()));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response(500, { code: 'provider_unavailable', message: 'سرور در دسترس نیست.' })),
    );

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(vi.fn());
    await useMCPStore.getState().initialize();

    expect(useMCPStore.getState().error).toBe('سرور در دسترس نیست.');
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
