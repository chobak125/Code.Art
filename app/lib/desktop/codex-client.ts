import Cookies from 'js-cookie';
import { atom } from 'nanostores';
import { API_KEYS_UPDATED_EVENT } from '~/lib/api/apiKeys';
import type { ModelInfo } from '~/lib/modules/llm/types';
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

export interface CodexStatusInfo {
  installed: boolean;
  version?: string;
  commandPath?: string;
  loggedIn: boolean;
  authMethod?: 'oauth_session' | 'api_key' | 'none';
  hintFa: string;
}

export interface LocalFileEntry {
  relativePath: string;
  content: string;
  isBinary: boolean;
}

export interface CodexEvent {
  requestId: string;
  type: 'chunk' | 'log' | 'error' | 'done';
  text?: string;
  exitCode?: number;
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
    }) => Promise<{ started: boolean; error?: string }>;
    abort: (requestId: string) => Promise<boolean>;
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
    maxTokenAllowed: 200000,
  },
  {
    name: 'gpt-5.3-codex',
    label: 'GPT-5.3 Codex (اجرای محلی)',
    provider: 'CodexCLI',
    maxTokenAllowed: 200000,
  },
  {
    name: 'gpt-5-codex',
    label: 'GPT-5 Codex (اجرای محلی)',
    provider: 'CodexCLI',
    maxTokenAllowed: 200000,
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
      Cookies.set('apiKeys', JSON.stringify(merged), { expires: 365 });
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

export async function syncLocalWorkspaceToEditor(dir?: string): Promise<number> {
  const bridge = getDesktopBridge();
  const targetDir = dir || desktopStore.get().localWorkspaceDir;

  if (!bridge || !targetDir) {
    return 0;
  }

  const snapshot = await bridge.codex.readSnapshot(targetDir);
  const workbenchStore = await getWorkbenchStore();

  for (const item of snapshot) {
    const fullPath = `${WORK_DIR}/${item.relativePath}`;
    workbenchStore.files.setKey(fullPath, {
      type: 'file',
      content: item.content,
      isBinary: item.isBinary,
      isLocked: false,
    });
  }

  return snapshot.length;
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
  onChunk: (fullText: string) => void;
  onLog?: (line: string) => void;
  signal?: AbortSignal;
}): Promise<{ text: string; exitCode: number }> {
  const bridge = getDesktopBridge();

  if (!bridge) {
    throw new Error('اجرای Codex CLI فقط در اپلیکیشن دسکتاپ CodeArt در دسترس است.');
  }

  const workbenchStore = await getWorkbenchStore();
  const requestId = `codex-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise<{ text: string; exitCode: number }>((resolve, reject) => {
    let textBuffer = '';
    let settled = false;

    const cleanup = bridge.codex.onEvent((evt) => {
      if (evt.requestId !== requestId) {
        return;
      }

      if (evt.type === 'chunk' && evt.text) {
        textBuffer += (textBuffer ? '\n\n' : '') + evt.text;
        input.onChunk(textBuffer);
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

    workbenchStore.toggleTerminal(true);
    workbenchStore.writeToBoltTerminal(`\r\n[Codex CLI] در حال اجرا در ${input.workspaceDir}...\r\n`);

    void bridge.codex
      .runPrompt({
        requestId,
        workspaceDir: input.workspaceDir,
        prompt: input.prompt,
        model: input.model,
        fullAuto: true,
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
  });
}
