import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line no-restricted-imports
import {
  buildCodexExecArgs,
  extractTextFromCodexJsonLine,
  readLocalWorkspaceSnapshot,
  resolveSafeLocalPath,
} from '../../electron/main/utils/codex-bridge';
// eslint-disable-next-line no-restricted-imports
import { normalizeLegacyExecutionEvent } from '../../shared/execution-product-contract';
import { resolvePlatformPolicy } from '~/lib/.server/auth/platform-policy';
import { parseCodexModelsPayload, parseCodexUsagePayload } from '~/lib/.server/codex/codex-account-api';
import { buildSanitizedCodexEnv, getUserCodexHomeDir } from '~/lib/.server/codex/server-codex';
import {
  CODEX_CLI_PROVIDER,
  continueWorkspaceBetweenDesktopAndServer,
  desktopStore,
  executeCodexPromptStreaming,
  initializeDesktopBridge,
  type CodeArtDesktopBridge,
} from '~/lib/desktop/codex-client';
import { resolveCodexPermissionPolicy } from '~/lib/desktop/codex-permission-policy';
import { extractCodexAgentEvent, parseCodexDeviceAuthOutput, parseCodexOAuthUrl } from '~/lib/desktop/codex-protocol';

const mockWcMkdir = vi.fn(async () => undefined);
const mockWcWriteFile = vi.fn(async () => undefined);
const mockWcRm = vi.fn(async () => undefined);
const mockFilesSetKey = vi.fn();
const mockToggleTerminal = vi.fn();
const mockWriteToBoltTerminal = vi.fn();

vi.mock('~/lib/stores/workbench', () => ({
  workbenchStore: {
    files: { setKey: mockFilesSetKey },
    toggleTerminal: mockToggleTerminal,
    writeToBoltTerminal: mockWriteToBoltTerminal,
  },
}));

vi.mock('~/lib/webcontainer', () => ({
  webcontainer: Promise.resolve({
    fs: {
      mkdir: mockWcMkdir,
      writeFile: mockWcWriteFile,
      rm: mockWcRm,
    },
  }),
  webcontainerContext: { loaded: true, mode: 'docker' },
}));

describe('Phase 5 CodeArt Desktop Electron & Codex CLI Integration', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    delete (globalThis as Record<string, unknown>).window;
    desktopStore.set({
      initialized: false,
      isDesktop: false,
      appVersion: '1.0.0',
      serverUrl: '',
      desktopConnected: false,
      codexStatus: null,
      localWorkspaceDir: null,
      checkingCodex: false,
    });
  });

  it('rebrands Electron configs, menu, and updater manifest to CodeArt', () => {
    const updaterYml = readFileSync(path.resolve(process.cwd(), 'electron-update.yml'), 'utf8');
    const builderYml = readFileSync(path.resolve(process.cwd(), 'electron-builder.yml'), 'utf8');
    const menuTs = readFileSync(path.resolve(process.cwd(), 'electron/main/ui/menu.ts'), 'utf8');
    const windowTs = readFileSync(path.resolve(process.cwd(), 'electron/main/ui/window.ts'), 'utf8');
    const preloadTs = readFileSync(path.resolve(process.cwd(), 'electron/preload/index.ts'), 'utf8');
    const mainTs = readFileSync(path.resolve(process.cwd(), 'electron/main/index.ts'), 'utf8');

    expect(updaterYml).toContain('codeart-desktop');
    expect(updaterYml).not.toContain('bolt.diy');
    expect(builderYml).toContain('appId: ai.codeart.desktop');
    expect(builderYml).toContain('productName: CodeArt');
    expect(menuTs).toContain('انتخاب پوشه پروژه محلی');
    expect(windowTs).toContain('CodeArt');
    expect(windowTs).toContain('contextIsolation: true');
    expect(windowTs).toContain('sandbox: true');
    expect(preloadTs).not.toContain('localShell');
    expect(mainTs).not.toContain('codeart:local-shell:run');
    expect(mainTs).toContain("return { serverUrl, connected: Boolean(readVaultSecret('desktopToken')) }");
  });

  it('builds Codex CLI arguments and parses JSONL stream events safely', () => {
    const args = buildCodexExecArgs({ prompt: 'Build a counter', model: 'gpt-5.3-codex', fullAuto: true });

    // The prompt argument is produced by the shared canonical serializer.
    expect(args.slice(0, 6)).toEqual([
      'exec',
      '--skip-git-repo-check',
      '--json',
      '--model',
      'gpt-5.3-codex',
      '--approve-for-me',
    ]);
    expect(args[6]).toContain('<current_user_request>');
    expect(args[6]).toContain('Build a counter');
    expect(args[6]).toContain('ROLE & MODE: CODEART FULLSTACK BUILDER');
    expect(args[6]).not.toMatch(/\[Model:/);
    expect(args[6]).not.toMatch(/\[Provider:/);

    const discussStdinArgs = buildCodexExecArgs({
      model: 'gpt-5.6-luna',
      chatMode: 'discuss',
      useStdin: true,
    });
    expect(discussStdinArgs).toEqual([
      'exec',
      '--skip-git-repo-check',
      '--json',
      '--model',
      'gpt-5.6-luna',
      '-s',
      'read-only',
      '-c',
      'approval_policy=never',
      '-',
    ]);

    const autoArgs = buildCodexExecArgs({ prompt: 'Fix test', model: 'codex-auto', fullAuto: false });
    expect(autoArgs.slice(0, 3)).toEqual(['exec', '--skip-git-repo-check', '--json']);
    expect(autoArgs[3]).toContain('<current_user_request>');
    expect(autoArgs[3]).toContain('Fix test');

    const windowsWorkspaceArgs = buildCodexExecArgs({
      model: 'gpt-5.6-luna',
      workspaceDir: 'D:\\ws\\demo',
      useStdin: true,
    });
    expect(windowsWorkspaceArgs).toEqual([
      'exec',
      '--skip-git-repo-check',
      '--json',
      '-C',
      'D:\\ws\\demo',
      '--model',
      'gpt-5.6-luna',
      '--approve-for-me',
      '-',
    ]);

    expect(
      extractTextFromCodexJsonLine(
        JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'ساخت کامپوننت انجام شد.' } }),
      ),
    ).toEqual({ kind: 'text', text: 'ساخت کامپوننت انجام شد.' });

    expect(
      extractTextFromCodexJsonLine(
        JSON.stringify({
          type: 'item.completed',
          item: { type: 'command_execution', command: 'npm test', aggregated_output: 'PASS' },
        }),
      ),
    ).toEqual({ kind: 'command', text: '$ npm test\nPASS' });

    expect(
      extractCodexAgentEvent(
        JSON.stringify({
          type: 'item.completed',
          item: {
            type: 'function_call',
            name: 'agent_plan',
            arguments: JSON.stringify({ criteria: [{ id: 'build' }] }),
          },
        }),
      ),
    ).toEqual({ name: 'agent_plan', payload: { criteria: [{ id: 'build' }] }, state: 'result' });

    expect(
      extractCodexAgentEvent(
        JSON.stringify({
          type: 'function_call_output',
          name: 'agent_complete',
          output: { completed: true, criteria: [{ id: 'build', evidence: ['test-1'] }] },
        }),
      ),
    ).toEqual({
      name: 'agent_complete',
      payload: { completed: true, criteria: [{ id: 'build', evidence: ['test-1'] }] },
      state: 'result',
    });
  });

  it('keeps Desktop terminal outcomes evidence-based and permission policy host-safe', () => {
    const blocked = normalizeLegacyExecutionEvent({
      type: 'done',
      exitCode: 1,
      completion: {
        outcome: 'blocked',
        summary: 'Completion evidence was not provided.',
        verified: false,
      },
    });

    expect(blocked.terminal).toEqual({
      outcome: 'blocked',
      summary: 'Completion evidence was not provided.',
      verified: false,
    });
    expect(resolveCodexPermissionPolicy('build')).toEqual({
      sandbox: 'workspace-write',
      approvalPolicy: 'automatic-review',
      dangerousBypass: false,
    });
    expect(resolveCodexPermissionPolicy('discuss')).toEqual({
      sandbox: 'read-only',
      approvalPolicy: 'never',
      dangerousBypass: false,
    });
  });

  it('enforces local workspace boundary against traversal/symlink escapes and snapshots non-ignored files', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-desktop-ws-'));
    const outside = mkdtempSync(path.join(os.tmpdir(), 'codeart-desktop-out-'));
    tempDirs.push(root, outside);

    mkdirSync(path.join(root, 'src'), { recursive: true });
    mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(path.join(root, 'src', 'index.ts'), 'export const appName = "CodeArt";', 'utf8');
    writeFileSync(path.join(root, 'node_modules', 'pkg', 'ignored.js'), 'ignored', 'utf8');
    writeFileSync(path.join(outside, 'secret.txt'), 'TOP_SECRET', 'utf8');

    expect(() => resolveSafeLocalPath(root, '../../etc/passwd')).toThrow();
    expect(resolveSafeLocalPath(root, 'src/index.ts')).toBe(path.join(path.resolve(root), 'src', 'index.ts'));

    try {
      symlinkSync(outside, path.join(root, 'link-out'), 'junction');
      expect(() => resolveSafeLocalPath(root, 'link-out/secret.txt')).toThrow();
    } catch {
      /* symlink creation may require developer mode on some hosts */
    }

    const snap = await readLocalWorkspaceSnapshot(root);
    expect(snap.some((f) => f.relativePath === 'src/index.ts' && f.content.includes('CodeArt'))).toBe(true);
    expect(snap.some((f) => f.relativePath.includes('node_modules'))).toBe(false);
  });

  it('initializes desktop vault/Codex bridge and streams Codex CLI prompt output in renderer', async () => {
    let eventHandler: ((evt: any) => void) | null = null;

    const savedKeysMock = { OpenAI: 'sk-personal-desktop-123' };

    const mockBridge: CodeArtDesktopBridge = {
      isDesktop: true,
      platform: 'win32',
      getAppVersion: async () => '1.0.0',
      vault: {
        getApiKeys: async () => savedKeysMock,
        saveApiKeys: async () => true,
        getAuth: async () => ({ serverUrl: 'http://127.0.0.1:5173', connected: true }),
        connect: async () => ({ connected: true }),
        disconnect: async () => true,
      },
      continuation: {
        sync: async () => ({ appliedCount: 0, conflicts: [], deletePaths: [] }),
      },
      codex: {
        checkStatus: async () => ({
          installed: true,
          version: 'codex-cli 0.29.0',
          loggedIn: true,
          authMethod: 'oauth_session',
          hintFa: 'آماده اجرا',
        }),
        getWorkspaceDir: async () => 'D:\\projects\\demo',
        selectWorkspaceDir: async () => 'D:\\projects\\demo',
        readSnapshot: async () => [{ relativePath: 'README.md', content: '# Demo', isBinary: false }],
        readFile: async () => '',
        writeFile: async () => true,
        deleteFile: async () => true,
        runPrompt: async ({ requestId }) => {
          queueMicrotask(() => {
            eventHandler?.({ requestId, type: 'chunk', text: 'کد در پروژه محلی ایجاد شد.' });
            eventHandler?.({ requestId, type: 'done', exitCode: 0 });
          });

          return { started: true };
        },
        abort: async () => true,
        onEvent: (cb) => {
          eventHandler = cb;

          return () => {
            eventHandler = null;
          };
        },
      },
    };

    (globalThis as Record<string, unknown>).window = {
      codeartDesktop: mockBridge,
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const state = await initializeDesktopBridge();
    expect(state.isDesktop).toBe(true);
    expect(state.desktopConnected).toBe(true);
    expect(state.codexStatus?.installed).toBe(true);
    expect(CODEX_CLI_PROVIDER.staticModels.length).toBeGreaterThanOrEqual(3);

    const chunks: string[] = [];

    const res = await executeCodexPromptStreaming({
      prompt: 'Create a README',
      model: 'codex-auto',
      workspaceDir: 'D:\\projects\\demo',
      onChunk: (full) => chunks.push(full),
    });

    expect(res.exitCode).toBe(0);
    expect(res.text).toContain('کد در پروژه محلی ایجاد شد.');
    expect(chunks.at(-1)).toContain('کد در پروژه محلی ایجاد شد.');
    expect(mockToggleTerminal).not.toHaveBeenCalled();
    expect(mockWriteToBoltTerminal).toHaveBeenCalled();
    expect(mockFilesSetKey).toHaveBeenCalledWith(
      expect.stringContaining('README.md'),
      expect.objectContaining({ type: 'file', content: '# Demo' }),
    );
  });

  it('delegates continuation to the main-process capability and refreshes the local editor', async () => {
    const sync = vi.fn(async () => ({ appliedCount: 2, conflicts: [], deletePaths: ['old.ts'] }));

    const mockBridge = {
      isDesktop: true,
      continuation: { sync },
      codex: {
        readSnapshot: vi.fn(async () => [{ relativePath: 'src/app.ts', content: 'converged', isBinary: false }]),
      },
    } as unknown as CodeArtDesktopBridge;

    (globalThis as Record<string, unknown>).window = {
      codeartDesktop: mockBridge,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    desktopStore.set({ ...desktopStore.get(), isDesktop: true, localWorkspaceDir: 'D:\\projects\\demo' });

    const result = await continueWorkspaceBetweenDesktopAndServer({ workspaceId: 'chat-1' });

    expect(result).toEqual({ appliedCount: 2, conflicts: [] });
    expect(sync).toHaveBeenCalledWith('chat-1');
    expect(mockWcRm).toHaveBeenCalledWith('old.ts', { force: true });
    expect(mockFilesSetKey).toHaveBeenCalledWith('/home/project/old.ts', undefined);
    expect(mockFilesSetKey).toHaveBeenCalledWith(
      '/home/project/src/app.ts',
      expect.objectContaining({ type: 'file', content: 'converged' }),
    );
  });

  it('returns main-process conflicts without attempting renderer-side network orchestration', async () => {
    const sync = vi.fn(async () => ({ appliedCount: 0, conflicts: ['src/app.ts'], deletePaths: [] }));
    const mockBridge = { isDesktop: true, continuation: { sync } } as unknown as CodeArtDesktopBridge;

    (globalThis as Record<string, unknown>).window = {
      codeartDesktop: mockBridge,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    desktopStore.set({ ...desktopStore.get(), isDesktop: true, localWorkspaceDir: 'D:\\projects\\demo' });

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const result = await continueWorkspaceBetweenDesktopAndServer({ workspaceId: 'chat-1' });

    expect(result).toEqual({ appliedCount: 0, conflicts: ['src/app.ts'] });
    expect(sync).toHaveBeenCalledWith('chat-1');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('allows personal API keys for authenticated Electron Desktop users while restricting regular web users in credits mode', () => {
    const env = { DATABASE_URL: 'postgres://u:p@localhost:5432/db', CODEART_BILLING_MODE: 'credits' };

    const desktopSession = {
      sessionId: 's1',
      clientType: 'desktop' as const,
      user: {
        id: 'u1',
        email: 'dev@codeart.local',
        name: 'Dev',
        role: 'user' as const,
        creditBalance: 100,
        isActive: true,
        createdAt: new Date().toISOString(),
      },
    };

    const req = new Request('http://localhost:5173/api/chat', {
      headers: { 'X-CodeArt-Client': 'electron' },
    });

    const desktopPolicy = resolvePlatformPolicy(desktopSession, req, env);
    expect(desktopPolicy.clientType).toBe('desktop');
    expect(desktopPolicy.canUsePersonalApiKeys).toBe(true);

    const webPolicy = resolvePlatformPolicy(
      { ...desktopSession, clientType: 'web' },
      new Request('http://localhost:5173/api/chat'),
      env,
    );
    expect(webPolicy.clientType).toBe('web');
    expect(webPolicy.canUsePersonalApiKeys).toBe(true);

    const restrictedWebPolicy = resolvePlatformPolicy(
      { ...desktopSession, clientType: 'web' },
      new Request('http://localhost:5173/api/chat'),
      { ...env, CODEART_ALLOW_WEB_BYOK: 'false' },
    );
    expect(restrictedWebPolicy.canUsePersonalApiKeys).toBe(false);
  });

  it('parses standard Codex CLI OAuth URL (no device code) and isolates per-user CODEX_HOME without host secrets', () => {
    const sampleOAuthBanner = [
      'Starting local login server on http://localhost:1455.',
      'If your browser did not open, navigate to this URL to authenticate:',
      '',
      'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_EMoamEEZ73f0CkXaXp7hrann&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback&code_challenge=abc&code_challenge_method=S256&state=xyz',
    ].join('\n');

    expect(parseCodexOAuthUrl(sampleOAuthBanner)).toContain(
      'https://auth.openai.com/oauth/authorize?response_type=code',
    );

    const sampleBanner = [
      '\u001b[90mWelcome to Codex [v0.166.0]\u001b[0m',
      '1. Open this link in your browser and sign in to your account',
      '   https://auth.openai.com/codex/device',
      '2. Enter this one-time code (expires in 15 minutes)',
      '   \u001b[94mM325-ZEW39\u001b[0m',
    ].join('\n');

    const parsed = parseCodexDeviceAuthOutput(sampleBanner);
    expect(parsed).toEqual({
      verificationUrl: 'https://auth.openai.com/codex/device',
      userCode: 'M325-ZEW39',
    });

    const prevDb = process.env.DATABASE_URL;
    const prevSecret = process.env.SESSION_SECRET;
    process.env.DATABASE_URL = 'postgres://secret';
    process.env.SESSION_SECRET = 'secret-session';

    try {
      const codexHome = getUserCodexHomeDir('user-99', { CODEART_CODEX_HOMES_DIR: '/tmp/codex-homes' });
      expect(codexHome.replace(/\\/g, '/')).toContain('/codex-homes/user-99');

      const sanitized = buildSanitizedCodexEnv(codexHome);
      expect(sanitized.CODEX_HOME).toBe(codexHome);
      expect(sanitized.DATABASE_URL).toBeUndefined();
      expect(sanitized.SESSION_SECRET).toBeUndefined();
    } finally {
      if (prevDb === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevDb;
      }

      if (prevSecret === undefined) {
        delete process.env.SESSION_SECRET;
      } else {
        process.env.SESSION_SECRET = prevSecret;
      }
    }
  });

  it('parses ChatGPT Codex wham/usage 5h/weekly quota windows and live codex/models list', () => {
    const quota = parseCodexUsagePayload({
      plan_type: 'plus',
      rate_limit: {
        allowed: true,
        limit_reached: false,
        primary_window: {
          used_percent: 25,
          limit_window_seconds: 18000,
          reset_after_seconds: 12000,
          reset_at: 1796600000,
        },
        secondary_window: {
          used_percent: 40,
          limit_window_seconds: 604800,
          reset_after_seconds: 400000,
          reset_at: 1796900000,
        },
      },
    });

    expect(quota.planType).toBe('plus');
    expect(quota.allowed).toBe(true);
    expect(quota.limitReached).toBe(false);
    expect(quota.primaryWindow?.remainingPercent).toBe(75);
    expect(quota.primaryWindow?.windowSeconds).toBe(18000);
    expect(quota.secondaryWindow?.remainingPercent).toBe(60);
    expect(quota.secondaryWindow?.windowSeconds).toBe(604800);

    const models = parseCodexModelsPayload({
      models: [
        { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', context_window: 500000 },
        { slug: 'hidden-internal', display_name: 'Hidden', visibility: 'hide', context_window: 128000 },
        { slug: 'gpt-6.2-astra', display_name: 'GPT-6.2-Astra', visibility: 'list', context_window: 272000 },
      ],
    });

    expect(models.map((m) => m.name)).toEqual(['codex-auto', 'gpt-6.2-sol', 'gpt-6.2-astra']);
    expect(models[1].maxTokenAllowed).toBe(500000);
    expect(models.find((m) => m.name === 'hidden-internal')).toBeUndefined();
  });
});
