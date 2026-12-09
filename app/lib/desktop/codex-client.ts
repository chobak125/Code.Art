import Cookies from 'js-cookie';
import { atom } from 'nanostores';
import { API_KEYS_UPDATED_EVENT } from '~/lib/api/apiKeys';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import type { ModelInfo } from '~/lib/modules/llm/types';
import {
  createExecutionRunId,
  isTerminalExecutionStatus,
  type ExecutionEvent,
  type ExecutionRunDescriptor,
} from '~/lib/orchestrator/execution-product-contract';
import type { ProviderInfo } from '~/types/model';
import { WORK_DIR } from '~/utils/constants';

let cachedWorkbenchStore: (typeof import('~/lib/stores/workbench'))['workbenchStore'] | null = null;

async function getWorkbenchStore() {
  if (!cachedWorkbenchStore) {
    const mod = await import('~/lib/stores/workbench');
    cachedWorkbenchStore = mod.workbenchStore;
  }

  return cachedWorkbenchStore;
}

export interface CodexQuotaWindow {
  usedPercent: number;
  remainingPercent: number;
  windowSeconds: number;
  resetAfterSeconds?: number;
  resetAt?: number;
}

export interface CodexQuotaInfo {
  planType?: string;
  allowed: boolean;
  limitReached: boolean;
  primaryWindow?: CodexQuotaWindow;
  secondaryWindow?: CodexQuotaWindow;
  fetchedAt: string;
}

export interface CodexUsagePayload {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CodexStatusInfo {
  installed: boolean;
  version?: string;
  commandPath?: string;
  loggedIn: boolean;
  authMethod?: 'oauth_session' | 'api_key' | 'none';
  quota?: CodexQuotaInfo | null;
  models?: ModelInfo[];
  hintFa: string;
}

export interface LocalFileEntry {
  relativePath: string;
  content: string;
  isBinary: boolean;
}

export interface CodexProgressInfo {
  label: string;
  status: 'in-progress' | 'complete';
  message: string;
  kind?: 'thinking' | 'read' | 'edit' | 'command' | 'audit' | 'info';
  filePath?: string;
  addedLines?: number;
  removedLines?: number;
  diffPreview?: string;
  detail?: string;
}

export interface CodexEvent {
  requestId?: string;
  type: 'chunk' | 'log' | 'error' | 'done' | 'usage' | 'files' | 'progress' | 'ping';
  text?: string;
  exitCode?: number;
  usage?: CodexUsagePayload;
  files?: LocalFileEntry[];
  progress?: CodexProgressInfo;
  runId?: string;
  event?: ExecutionEvent;
}

export interface CodeArtDesktopBridge {
  isDesktop: boolean;
  platform: string;
  getAppVersion: () => Promise<string>;
  vault: {
    getApiKeys: () => Promise<Record<string, string>>;
    saveApiKeys: (keys: Record<string, string>) => Promise<boolean>;
    getAuth: () => Promise<{ serverUrl: string; token: string | null }>;
    saveAuth: (payload: { serverUrl?: string; token?: string | null }) => Promise<boolean>;
  };
  codex: {
    checkStatus: () => Promise<CodexStatusInfo>;
    login?: () => Promise<CodexStatusInfo>;
    logout?: () => Promise<CodexStatusInfo>;
    getWorkspaceDir: () => Promise<string | null>;
    setWorkspaceDir: (dir: string | null) => Promise<boolean>;
    selectWorkspaceDir: () => Promise<string | null>;
    readSnapshot: (dir: string) => Promise<LocalFileEntry[]>;
    readFile: (workspaceDir: string, relativePath: string) => Promise<string>;
    writeFile: (workspaceDir: string, relativePath: string, content: string) => Promise<boolean>;
    runPrompt: (payload: {
      requestId: string;
      workspaceDir: string;
      prompt: string;
      model?: string;
      fullAuto?: boolean;
      chatMode?: 'build' | 'discuss';
      images?: Array<{ label: string; dataUrl: string }>;
    }) => Promise<{ started: boolean; error?: string }>;
    abort: (requestId: string) => Promise<boolean>;
    replay?: (
      runId: string,
      afterSequence?: number,
    ) => Promise<{ run: ExecutionRunDescriptor; events: ExecutionEvent[] } | null>;
    onEvent: (callback: (event: CodexEvent) => void) => () => void;
  };
  localShell: {
    runCommand: (payload: {
      processId: string;
      workspaceDir: string;
      command: string;
    }) => Promise<{ started: boolean }>;
    stopCommand: (processId: string) => Promise<boolean>;
    onEvent: (
      callback: (event: {
        processId: string;
        type: 'stdout' | 'stderr' | 'exit';
        data?: string;
        code?: number;
      }) => void,
    ) => () => void;
  };
  onMenuEvent?: (channel: 'select-workspace' | 'about', callback: () => void) => () => void;
}

export const CODEX_CLI_MODELS: ModelInfo[] = [
  {
    name: 'codex-auto',
    label: 'Codex CLI (مدل پیش‌فرض سیستم)',
    provider: 'CodexCLI',
    maxTokenAllowed: 272000,
  },
  {
    name: 'gpt-6.2-sol',
    label: 'GPT-6.2-Sol',
    provider: 'CodexCLI',
    maxTokenAllowed: 500000,
  },
  {
    name: 'gpt-6.2-astra',
    label: 'GPT-6.2-Astra',
    provider: 'CodexCLI',
    maxTokenAllowed: 272000,
  },
  {
    name: 'gpt-6.1-terra',
    label: 'GPT-6.1 Terra',
    provider: 'CodexCLI',
    maxTokenAllowed: 500000,
  },
  {
    name: 'gpt-6.1-sol',
    label: 'GPT-6.1-Sol',
    provider: 'CodexCLI',
    maxTokenAllowed: 500000,
  },
  {
    name: 'gpt-6-astra',
    label: 'GPT-6-Astra',
    provider: 'CodexCLI',
    maxTokenAllowed: 272000,
  },
  {
    name: 'gpt-6-sol',
    label: 'GPT-6-Sol',
    provider: 'CodexCLI',
    maxTokenAllowed: 272000,
  },
  {
    name: 'gpt-6-luna',
    label: 'GPT-6-Luna',
    provider: 'CodexCLI',
    maxTokenAllowed: 272000,
  },
  {
    name: 'gpt-5.3-codex',
    label: 'GPT-5.3 Codex (اجرای محلی)',
    provider: 'CodexCLI',
    maxTokenAllowed: 272000,
  },
  {
    name: 'gpt-5-codex',
    label: 'GPT-5 Codex (اجرای محلی)',
    provider: 'CodexCLI',
    maxTokenAllowed: 272000,
  },
  {
    name: 'o3',
    label: 'o3 Codex (تحلیل عمیق محلی)',
    provider: 'CodexCLI',
    maxTokenAllowed: 200000,
  },
];

export const CODEX_CLI_PROVIDER: ProviderInfo = {
  name: 'CodexCLI',
  staticModels: CODEX_CLI_MODELS,
  getApiKeyLink: 'https://platform.openai.com/docs/codex',
  labelForGetApiKey: 'راهنمای Codex CLI',
  icon: 'i-ph:terminal-window',
};

export interface DesktopClientState {
  initialized: boolean;
  isDesktop: boolean;
  appVersion: string;
  serverUrl: string;
  desktopToken: string | null;
  codexStatus: CodexStatusInfo | null;
  localWorkspaceDir: string | null;
  checkingCodex: boolean;
}

export interface WebCodexState {
  loaded: boolean;
  loading: boolean;
  installed: boolean;
  version?: string;
  loggedIn: boolean;
  pendingOAuth: {
    authUrl: string;
    startedAt: string;
  } | null;
  quota: CodexQuotaInfo | null;
  models: ModelInfo[];
  hintFa: string;
}

export const webCodexStore = atom<WebCodexState>({
  loaded: false,
  loading: false,
  installed: true,
  loggedIn: false,
  pendingOAuth: null,
  quota: null,
  models: CODEX_CLI_MODELS,
  hintFa: 'برای اتصال مستقیم به اکانت ChatGPT خودتان از طریق مرورگر کلیک کنید.',
});

export const desktopStore = atom<DesktopClientState>({
  initialized: false,
  isDesktop: false,
  appVersion: '1.0.0',
  serverUrl: '',
  desktopToken: null,
  codexStatus: null,
  localWorkspaceDir: null,
  checkingCodex: false,
});

export function getDesktopBridge(): CodeArtDesktopBridge | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const candidate = (window as unknown as { codeartDesktop?: CodeArtDesktopBridge }).codeartDesktop;

  return candidate?.isDesktop ? candidate : null;
}

export function isDesktopClient(): boolean {
  return Boolean(getDesktopBridge()) || (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent));
}

let desktopFetchInstalled = false;

/**
 * Ensures all same-origin `/api/*` fetches inside Electron Desktop attach the
 * desktop client header and active desktop Bearer token automatically.
 */
export function installDesktopApiFetchInterceptor(): void {
  if (desktopFetchInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }

  const originalFetch = window.fetch.bind(window);
  desktopFetchInstalled = true;

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isRelativeApi = rawUrl.startsWith('/api/') || rawUrl.startsWith(`${window.location.origin}/api/`);

    if (!isRelativeApi || !isDesktopClient()) {
      return originalFetch(input, init);
    }

    const desktop = desktopStore.get();
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));

    if (!headers.has('X-CodeArt-Client')) {
      headers.set('X-CodeArt-Client', 'electron');
    }

    if (desktop.desktopToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${desktop.desktopToken}`);
    }

    return originalFetch(input, { ...init, headers });
  }) as typeof window.fetch;
}

export async function initializeDesktopBridge(): Promise<DesktopClientState> {
  const bridge = getDesktopBridge();

  if (!bridge) {
    const next: DesktopClientState = {
      ...desktopStore.get(),
      initialized: true,
      isDesktop: false,
    };
    desktopStore.set(next);

    return next;
  }

  installDesktopApiFetchInterceptor();

  try {
    const [version, savedKeys, savedAuth, savedDir, codexStatus] = await Promise.all([
      bridge.getAppVersion().catch(() => '1.0.0'),
      bridge.vault.getApiKeys().catch(() => ({})),
      bridge.vault.getAuth().catch(() => ({ serverUrl: '', token: null })),
      bridge.codex.getWorkspaceDir().catch(() => null),
      bridge.codex.checkStatus().catch(() => null),
    ]);

    if (savedKeys && Object.keys(savedKeys).length > 0) {
      let existingCookieKeys: Record<string, string> = {};

      try {
        const raw = Cookies.get('apiKeys');

        if (raw) {
          existingCookieKeys = JSON.parse(raw) as Record<string, string>;
        }
      } catch {
        existingCookieKeys = {};
      }

      const merged = { ...savedKeys, ...existingCookieKeys };
      setSecureCookie('apiKeys', JSON.stringify(merged), { expires: 365 });
      window.dispatchEvent(new CustomEvent(API_KEYS_UPDATED_EVENT, { detail: { apiKeys: merged, providerName: '' } }));
    }

    const next: DesktopClientState = {
      initialized: true,
      isDesktop: true,
      appVersion: version,
      serverUrl: savedAuth.serverUrl || '',
      desktopToken: savedAuth.token || null,
      codexStatus,
      localWorkspaceDir: savedDir,
      checkingCodex: false,
    };
    desktopStore.set(next);

    return next;
  } catch {
    const next: DesktopClientState = {
      ...desktopStore.get(),
      initialized: true,
      isDesktop: true,
    };
    desktopStore.set(next);

    return next;
  }
}

export async function refreshCodexCliStatus(): Promise<CodexStatusInfo | null> {
  const bridge = getDesktopBridge();

  if (!bridge) {
    return null;
  }

  desktopStore.set({ ...desktopStore.get(), checkingCodex: true });

  try {
    const status = await bridge.codex.checkStatus();
    desktopStore.set({ ...desktopStore.get(), codexStatus: status, checkingCodex: false });

    return status;
  } catch {
    desktopStore.set({ ...desktopStore.get(), checkingCodex: false });
    return null;
  }
}

export async function syncDesktopApiKeysToVault(keys: Record<string, string>): Promise<void> {
  const bridge = getDesktopBridge();

  if (!bridge) {
    return;
  }

  await bridge.vault.saveApiKeys(keys).catch(() => undefined);
}

export async function saveDesktopAuthConfig(serverUrl: string, token: string | null): Promise<void> {
  const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
  const bridge = getDesktopBridge();

  if (bridge) {
    await bridge.vault.saveAuth({ serverUrl: cleanUrl, token });
  }

  desktopStore.set({
    ...desktopStore.get(),
    serverUrl: cleanUrl,
    desktopToken: token,
  });
}

export async function selectLocalProjectFolder(): Promise<string | null> {
  const bridge = getDesktopBridge();

  if (!bridge) {
    return null;
  }

  const chosen = await bridge.codex.selectWorkspaceDir();

  if (chosen) {
    desktopStore.set({ ...desktopStore.get(), localWorkspaceDir: chosen });
    await syncLocalWorkspaceToEditor(chosen);
  }

  return chosen;
}

async function applyEntriesToEditorAndWebContainer(entries: LocalFileEntry[]): Promise<number> {
  if (entries.length === 0) {
    return 0;
  }

  const workbenchStore = await getWorkbenchStore();
  const { webcontainer } = await import('~/lib/webcontainer');
  const wc = await webcontainer.catch(() => null);
  const createdDirs = new Set<string>();

  for (const item of entries) {
    const cleanRel = item.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const fullPath = `${WORK_DIR}/${cleanRel}`;

    workbenchStore.files.setKey(fullPath, {
      type: 'file',
      content: item.content,
      isBinary: item.isBinary,
      isLocked: false,
    });

    if (wc && !item.isBinary) {
      const parts = cleanRel.split('/');
      parts.pop();

      const parentDir = parts.join('/');

      if (parentDir && !createdDirs.has(parentDir)) {
        await wc.fs.mkdir(parentDir, { recursive: true }).catch(() => undefined);
        createdDirs.add(parentDir);
      }

      await wc.fs.writeFile(cleanRel, item.content).catch(() => undefined);
    }
  }

  return entries.length;
}

export async function syncServerWorkspaceToEditor(workspaceId?: string): Promise<number> {
  if (typeof window === 'undefined' || (globalThis as Record<string, unknown>).__vitest_worker__) {
    return 0;
  }

  const targetId = (workspaceId || 'default').trim() || 'default';

  try {
    const res = await fetch(`/api/runtime/workspace?workspaceId=${encodeURIComponent(targetId)}&snapshot=1`, {
      credentials: 'same-origin',
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(5000) : undefined,
    });

    if (!res.ok) {
      return 0;
    }

    const data = (await res.json()) as { files?: LocalFileEntry[] };

    if (!Array.isArray(data.files) || data.files.length === 0) {
      return 0;
    }

    return applyEntriesToEditorAndWebContainer(data.files);
  } catch {
    return 0;
  }
}

export async function syncLocalWorkspaceToEditor(dir?: string): Promise<number> {
  const bridge = getDesktopBridge();
  const targetDir = dir || desktopStore.get().localWorkspaceDir;

  if (!bridge || !targetDir) {
    return 0;
  }

  const snapshot = await bridge.codex.readSnapshot(targetDir);

  return applyEntriesToEditorAndWebContainer(snapshot);
}

function isLocalSecretFile(relativePath: string): boolean {
  const baseName = relativePath.split('/').pop() || relativePath;
  return baseName === '.env' || baseName.startsWith('.env.');
}

/**
 * Optionally pushes non-binary, non-secret local workspace files to the active
 * cloud/Docker workspace so a user can continue work seamlessly on the server.
 */
export async function syncLocalWorkspaceToServer(dir?: string): Promise<number> {
  const bridge = getDesktopBridge();
  const targetDir = dir || desktopStore.get().localWorkspaceDir;

  if (!bridge || !targetDir) {
    return 0;
  }

  const snapshot = await bridge.codex.readSnapshot(targetDir);
  const { webcontainer } = await import('~/lib/webcontainer');
  const wc = await webcontainer;
  const createdDirs = new Set<string>();

  let uploadedCount = 0;

  for (const item of snapshot) {
    if (item.isBinary || isLocalSecretFile(item.relativePath)) {
      continue;
    }

    const parts = item.relativePath.split('/');
    parts.pop();

    const parentDir = parts.join('/');

    if (parentDir && !createdDirs.has(parentDir)) {
      await wc.fs.mkdir(parentDir, { recursive: true });
      createdDirs.add(parentDir);
    }

    await wc.fs.writeFile(item.relativePath, item.content);
    uploadedCount += 1;
  }

  return uploadedCount;
}

export async function executeCodexPromptStreaming(input: {
  prompt: string;
  model?: string;
  workspaceDir: string;
  chatMode?: 'build' | 'discuss';
  images?: Array<{ label: string; dataUrl: string }>;
  onChunk: (fullText: string) => void;
  onLog?: (line: string) => void;
  onProgress?: (progress: CodexProgressInfo) => void;
  signal?: AbortSignal;
}): Promise<{ text: string; exitCode: number }> {
  const bridge = getDesktopBridge();

  if (!bridge) {
    throw new Error('اجرای Codex CLI فقط در اپلیکیشن دسکتاپ CodeArt در دسترس است.');
  }

  const workbenchStore = await getWorkbenchStore();
  const requestId = `codex-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise<{ text: string; exitCode: number }>((resolve, reject) => {
    void (async () => {
      let textBuffer = '';
      let settled = false;

      const cleanup = bridge.codex.onEvent((evt) => {
        if (evt.requestId !== requestId) {
          return;
        }

        if (evt.type === 'chunk' && evt.text) {
          textBuffer += (textBuffer ? '\n\n' : '') + evt.text;
          input.onChunk(textBuffer);
        } else if (evt.type === 'progress' && evt.progress) {
          input.onProgress?.(evt.progress);
        } else if (evt.type === 'log' && evt.text) {
          input.onLog?.(evt.text);
          workbenchStore.writeToBoltTerminal(`${evt.text}\r\n`);
        } else if (evt.type === 'error' && evt.text) {
          if (!settled) {
            settled = true;
            cleanup();
            reject(new Error(evt.text));
          }
        } else if (evt.type === 'done') {
          if (!settled) {
            settled = true;
            cleanup();

            const code = evt.exitCode ?? 0;

            if (code !== 0 && !textBuffer.trim()) {
              reject(new Error(`فرآیند Codex CLI با کد ${code} متوقف شد.`));
              return;
            }

            void refreshCodexCliStatus();

            void syncLocalWorkspaceToEditor(input.workspaceDir).finally(() => {
              resolve({
                text: textBuffer.trim() || 'دستورات در پوشه محلی اجرا شدند.',
                exitCode: code,
              });
            });
          }
        }
      });

      if (input.signal) {
        input.signal.addEventListener(
          'abort',
          () => {
            void bridge.codex.abort(requestId);

            if (!settled) {
              settled = true;
              cleanup();
              resolve({ text: textBuffer.trim() || 'اجرای دستور توسط کاربر متوقف شد.', exitCode: 130 });
            }
          },
          { once: true },
        );
      }

      workbenchStore.writeToBoltTerminal(`\r\n[Codex CLI] در حال اجرا در ${input.workspaceDir}...\r\n`);

      void bridge.codex
        .runPrompt({
          requestId,
          workspaceDir: input.workspaceDir,
          prompt: input.prompt,
          model: input.model,
          fullAuto: input.chatMode !== 'discuss',
          chatMode: input.chatMode || 'build',
          images: input.images,
        })
        .then((res) => {
          if (!res.started && !settled) {
            settled = true;
            cleanup();
            reject(new Error(res.error || 'شروع فرآیند Codex CLI ناموفق بود.'));
          }
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            cleanup();
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
    })();
  });
}

export async function loginCodexDesktop(): Promise<CodexStatusInfo | null> {
  const bridge = getDesktopBridge();

  if (!bridge?.codex.login) {
    return null;
  }

  desktopStore.set({ ...desktopStore.get(), checkingCodex: true });

  try {
    const status = await bridge.codex.login();
    desktopStore.set({ ...desktopStore.get(), codexStatus: status, checkingCodex: false });

    return status;
  } catch {
    desktopStore.set({ ...desktopStore.get(), checkingCodex: false });
    return null;
  }
}

export async function logoutCodexDesktop(): Promise<CodexStatusInfo | null> {
  const bridge = getDesktopBridge();

  if (!bridge?.codex.logout) {
    return null;
  }

  const status = await bridge.codex.logout();
  desktopStore.set({ ...desktopStore.get(), codexStatus: status });

  return status;
}

function applyWebCodexPayload(data: Partial<WebCodexState>): WebCodexState {
  const models = Array.isArray(data.models) && data.models.length > 0 ? data.models : CODEX_CLI_MODELS;

  const next: WebCodexState = {
    loaded: true,
    loading: false,
    installed: Boolean(data.installed),
    version: data.version,
    loggedIn: Boolean(data.loggedIn),
    pendingOAuth: data.pendingOAuth ?? null,
    quota: data.quota ?? null,
    models,
    hintFa: data.hintFa || '',
  };

  webCodexStore.set(next);

  return next;
}

export async function fetchWebCodexStatus(): Promise<WebCodexState> {
  webCodexStore.set({ ...webCodexStore.get(), loading: true });

  try {
    const res = await fetch('/api/codex', { credentials: 'same-origin' });
    const data = (await res.json()) as Partial<WebCodexState> & { error?: boolean; message?: string };

    if (!res.ok) {
      const next: WebCodexState = {
        ...webCodexStore.get(),
        loaded: true,
        loading: false,
        hintFa: data.message || 'خطا در بررسی وضعیت Codex CLI',
      };
      webCodexStore.set(next);

      return next;
    }

    return applyWebCodexPayload(data);
  } catch {
    const next: WebCodexState = {
      ...webCodexStore.get(),
      loaded: true,
      loading: false,
      hintFa: 'خطا در برقراری ارتباط با سرور برای بررسی وضعیت Codex CLI',
    };
    webCodexStore.set(next);

    return next;
  }
}

export async function startWebCodexOAuthLogin(): Promise<WebCodexState> {
  webCodexStore.set({ ...webCodexStore.get(), loading: true });

  try {
    const res = await fetch('/api/codex', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'start_login' }),
    });

    const data = (await res.json()) as Partial<WebCodexState> & { message?: string };

    if (!res.ok) {
      const next: WebCodexState = {
        ...webCodexStore.get(),
        loaded: true,
        loading: false,
        hintFa: data.message || 'شروع ورود مرورگر به ChatGPT ناموفق بود.',
      };
      webCodexStore.set(next);

      return next;
    }

    return applyWebCodexPayload(data);
  } catch {
    const next: WebCodexState = {
      ...webCodexStore.get(),
      loaded: true,
      loading: false,
      hintFa: 'خطا در ارتباط با سرور هنگام دریافت لینک ورود ChatGPT.',
    };
    webCodexStore.set(next);

    return next;
  }
}

export async function completeWebCodexCallback(callbackUrl: string): Promise<WebCodexState> {
  webCodexStore.set({ ...webCodexStore.get(), loading: true });

  try {
    const res = await fetch('/api/codex', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'complete_callback', callbackUrl }),
    });

    const data = (await res.json()) as Partial<WebCodexState> & { error?: boolean; message?: string };

    if (!res.ok || data.error) {
      webCodexStore.set({ ...webCodexStore.get(), loading: false });
      throw new Error(data.message || 'تکمیل اتصال OAuth ناموفق بود.');
    }

    return applyWebCodexPayload(data);
  } catch (err) {
    webCodexStore.set({ ...webCodexStore.get(), loading: false });
    throw err;
  }
}

export async function logoutWebCodex(): Promise<WebCodexState> {
  const res = await fetch('/api/codex', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'logout' }),
  });

  if (!res.ok) {
    return webCodexStore.get();
  }

  const data = (await res.json()) as Partial<WebCodexState>;

  return applyWebCodexPayload({ ...data, pendingOAuth: null });
}

export async function executeWebCodexPromptStreaming(input: {
  prompt: string;
  model?: string;
  workspaceId?: string;
  projectId?: string;
  chatMode?: 'build' | 'discuss';
  conversationHistory?: Array<{ role: string; text: string }>;
  rulesSkills?: unknown[];
  internalDbActive?: boolean;
  webSearchEnabled?: boolean;
  images?: Array<{ label: string; dataUrl: string }>;
  onChunk: (fullText: string) => void;
  onProgress?: (progress: CodexProgressInfo) => void;
  onUsage?: (usage: CodexUsagePayload) => void;
  signal?: AbortSignal;
}): Promise<{ text: string; exitCode: number; usage?: CodexUsagePayload; syncedCount?: number }> {
  const workbenchStore = await getWorkbenchStore();
  workbenchStore.writeToBoltTerminal('\r\n[Codex CLI] در حال پردازش با اکانت ChatGPT شما...\r\n');

  const filesSnapshot: Array<{ relativePath: string; content: string }> = [];

  if (input.chatMode !== 'discuss') {
    const fileMap = workbenchStore.files.get();

    for (const [fullPath, dirent] of Object.entries(fileMap)) {
      if (!dirent || dirent.type !== 'file' || dirent.isBinary || !dirent.content) {
        continue;
      }

      const rel = fullPath.startsWith(`${WORK_DIR}/`)
        ? fullPath.slice(WORK_DIR.length + 1)
        : fullPath.replace(/^\/+/, '');

      if (!rel || rel.startsWith('node_modules/') || filesSnapshot.length >= 100) {
        continue;
      }

      if (dirent.content.length <= 200_000) {
        filesSnapshot.push({ relativePath: rel, content: dirent.content });
      }
    }
  }

  let response: Response;

  const runId = createExecutionRunId('web-codex');

  try {
    response = await fetch('/api/codex/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      signal: input.signal,
      body: JSON.stringify({
        runId,
        prompt: input.prompt,
        model: input.model || 'codex-auto',
        workspaceId: input.workspaceId || 'default',
        projectId: input.projectId || input.workspaceId || 'default',
        chatMode: input.chatMode || 'build',
        conversationHistory: input.conversationHistory,
        rulesSkills: input.rulesSkills,
        internalDbActive: input.internalDbActive,
        webSearchEnabled: input.webSearchEnabled,
        images: input.images,
        filesSnapshot: filesSnapshot.length > 0 ? filesSnapshot : undefined,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { text: 'اجرای Codex CLI توسط کاربر متوقف شد.', exitCode: 130 };
    }

    throw err;
  }

  if (!response.ok || !response.body) {
    const err = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(err.message || 'خطا در اجرای Codex CLI روی سرور');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let lineBuffer = '';
  let textBuffer = '';
  let exitCode = 0;
  let sawDone = false;
  let syncedCount = 0;
  let lastUsage: CodexUsagePayload | undefined;
  let lastSequence = 0;

  const applyContractEvent = async (event: ExecutionEvent) => {
    lastSequence = Math.max(lastSequence, event.sequence);

    const payload = (event.payload ?? {}) as Record<string, any>;

    if (event.type === 'text.delta' && typeof payload.text === 'string') {
      textBuffer += (textBuffer ? '\n\n' : '') + payload.text;
      input.onChunk(textBuffer);
    } else if (event.type === 'progress') {
      input.onProgress?.(payload as CodexProgressInfo);
    } else if (event.type === 'usage') {
      lastUsage = payload as CodexUsagePayload;
      input.onUsage?.(lastUsage);
    } else if (event.type === 'files.snapshot' && Array.isArray(payload.files)) {
      syncedCount = await applyEntriesToEditorAndWebContainer(payload.files as LocalFileEntry[]);
    } else if (event.type === 'log' && typeof payload.text === 'string') {
      workbenchStore.writeToBoltTerminal(`${payload.text}\r\n`);
    } else if (event.type === 'completion') {
      sawDone = true;
      exitCode = payload.outcome === 'complete' ? 0 : payload.outcome === 'cancelled' ? 130 : 1;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();

      if (done) {
        break;
      }

      lineBuffer += decoder.decode(value, { stream: true });

      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const trimmed = rawLine.trim();

        if (!trimmed) {
          continue;
        }

        try {
          const evt = JSON.parse(trimmed) as CodexEvent;

          if (evt.event) {
            lastSequence = Math.max(lastSequence, evt.event.sequence);
          }

          if (evt.type === 'ping') {
            continue;
          } else if (evt.type === 'chunk' && evt.text) {
            textBuffer += (textBuffer ? '\n\n' : '') + evt.text;
            input.onChunk(textBuffer);
          } else if (evt.type === 'progress' && evt.progress) {
            input.onProgress?.(evt.progress);
          } else if (evt.type === 'usage' && evt.usage) {
            lastUsage = evt.usage;
            input.onUsage?.(evt.usage);
          } else if (evt.type === 'files' && Array.isArray(evt.files)) {
            syncedCount = await applyEntriesToEditorAndWebContainer(evt.files);
          } else if (evt.type === 'log' && evt.text) {
            workbenchStore.writeToBoltTerminal(`${evt.text}\r\n`);
          } else if (evt.type === 'error' && evt.text) {
            throw new Error(evt.text);
          } else if (evt.type === 'done') {
            sawDone = true;
            exitCode = evt.exitCode ?? 0;
          }
        } catch (e) {
          if (e instanceof Error && !e.message.includes('JSON')) {
            throw e;
          }
        }
      }
    }
  } catch (err) {
    if ((err instanceof DOMException && err.name === 'AbortError') || input.signal?.aborted) {
      const recovered = await syncServerWorkspaceToEditor(input.workspaceId);
      return {
        text: textBuffer.trim()
          ? `${textBuffer.trim()}\n\n[توسط کاربر متوقف شد]`
          : recovered > 0
            ? `اجرای Codex CLI توسط کاربر متوقف شد (${recovered.toLocaleString('fa-IR')} فایل همگام‌سازی شد).`
            : 'اجرای Codex CLI توسط کاربر متوقف شد.',
        exitCode: 130,
        usage: lastUsage,
        syncedCount: recovered || syncedCount,
      };
    }

    throw err;
  } finally {
    void fetchWebCodexStatus();
  }

  if (!sawDone) {
    for (let attempt = 0; attempt < 1200 && !sawDone && !input.signal?.aborted; attempt++) {
      const replayResponse = await fetch(`/api/runs/${encodeURIComponent(runId)}?after=${lastSequence}`, {
        credentials: 'same-origin',
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(5000) : undefined,
      }).catch(() => null);

      if (replayResponse?.ok) {
        const replay = (await replayResponse.json()) as { run: ExecutionRunDescriptor; events: ExecutionEvent[] };

        for (const event of replay.events) {
          await applyContractEvent(event);
        }

        if (isTerminalExecutionStatus(replay.run.status)) {
          sawDone = true;
        }
      }

      if (!sawDone) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    if (!sawDone) {
      const recovered = await syncServerWorkspaceToEditor(input.workspaceId);
      throw new Error(
        recovered > 0
          ? `ارتباط استریم پیش از پیام نهایی قطع شد اما ${recovered.toLocaleString('fa-IR')} فایل ساخته‌شده در پروژه ذخیره و بازیابی شدند.`
          : 'ارتباط استریم Codex CLI پیش از پایان پاسخ قطع شد. لطفاً دوباره امتحان کنید.',
      );
    }
  }

  if (exitCode !== 0 && !textBuffer.trim()) {
    throw new Error(`اجرای Codex CLI با کد خطای ${exitCode} متوقف شد.`);
  }

  if (!textBuffer.trim() && syncedCount === 0) {
    throw new Error('پاسخی از Codex CLI دریافت نشد. لطفاً مدل یا وضعیت اتصال ChatGPT را بررسی کنید.');
  }

  return {
    text:
      textBuffer.trim() ||
      `تغییرات Codex CLI با موفقیت روی ${syncedCount.toLocaleString('fa-IR')} فایل پروژه اعمال شد.`,
    exitCode,
    usage: lastUsage,
    syncedCount,
  };
}
