import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface CodexQuotaWindowInfo {
  usedPercent: number;
  remainingPercent: number;
  windowSeconds: number;
  resetAfterSeconds?: number;
  resetAt?: number;
}

export interface CodexQuotaSummary {
  planType?: string;
  allowed: boolean;
  limitReached: boolean;
  primaryWindow?: CodexQuotaWindowInfo;
  secondaryWindow?: CodexQuotaWindowInfo;
  fetchedAt: string;
}

export interface CodexModelSummary {
  name: string;
  label: string;
  provider: string;
  maxTokenAllowed: number;
}

export interface CodexStatusInfo {
  installed: boolean;
  version?: string;
  commandPath?: string;
  loggedIn: boolean;
  authMethod?: 'oauth_session' | 'api_key' | 'none';
  quota?: CodexQuotaSummary | null;
  models?: CodexModelSummary[];
  hintFa: string;
}

export interface LocalFileEntry {
  relativePath: string;
  content: string;
  isBinary: boolean;
}

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.cache', '.turbo']);

function execCaptured(
  command: string,
  args: string[],
  options?: { cwd?: string; timeoutMs?: number },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options?.cwd,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let done = false;

    const timer =
      options?.timeoutMs && options.timeoutMs > 0
        ? setTimeout(() => {
            if (!done) {
              done = true;

              try {
                child.kill('SIGTERM');
              } catch {
                /* ignore */
              }
              resolve({ exitCode: 124, stdout, stderr: `${stderr}\nCommand timed out` });
            }
          }, options.timeoutMs)
        : undefined;

    child.stdout?.on('data', (d: Buffer) => {
      stdout += Buffer.from(d).toString('utf8');
    });
    child.stderr?.on('data', (d: Buffer) => {
      stderr += Buffer.from(d).toString('utf8');
    });
    child.on('error', (err) => {
      if (timer) {
        clearTimeout(timer);
      }

      if (!done) {
        done = true;
        resolve({ exitCode: 1, stdout, stderr: err.message });
      }
    });
    child.on('close', (code) => {
      if (timer) {
        clearTimeout(timer);
      }

      if (!done) {
        done = true;
        resolve({ exitCode: code ?? 1, stdout, stderr });
      }
    });
  });
}

export async function checkCodexCliStatus(env: NodeJS.ProcessEnv = process.env): Promise<CodexStatusInfo> {
  const versionRes = await execCaptured('codex', ['--version'], { timeoutMs: 6000 });

  if (versionRes.exitCode !== 0) {
    return {
      installed: false,
      loggedIn: false,
      authMethod: 'none',
      hintFa:
        'ابزار Codex CLI روی سیستم شما نصب نیست. برای نصب در ترمینال دستور `npm install -g @openai/codex` را اجرا کنید و سپس `codex login` بزنید.',
    };
  }

  const version = (versionRes.stdout || versionRes.stderr).trim().split(/\r?\n/)[0]?.trim() || 'installed';

  const whichCmd = process.platform === 'win32' ? 'where' : 'which';
  const pathRes = await execCaptured(whichCmd, ['codex'], { timeoutMs: 4000 });
  const commandPath = pathRes.exitCode === 0 ? pathRes.stdout.trim().split(/\r?\n/)[0]?.trim() : undefined;

  // Check login status via `codex login status` or local ~/.codex/auth.json or OPENAI_API_KEY
  const loginRes = await execCaptured('codex', ['login', 'status'], { timeoutMs: 6000 });
  const loginOut = `${loginRes.stdout}\n${loginRes.stderr}`.toLowerCase();

  let loggedIn =
    loginRes.exitCode === 0 && !loginOut.includes('not logged in') && !loginOut.includes('unauthenticated');

  let authMethod: CodexStatusInfo['authMethod'] = loggedIn ? 'oauth_session' : 'none';

  if (!loggedIn) {
    try {
      const authJsonPath = path.join(os.homedir(), '.codex', 'auth.json');
      const raw = await fs.readFile(authJsonPath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;

      if (Boolean(parsed.tokens || parsed.OPENAI_API_KEY || parsed.access_token)) {
        loggedIn = true;
        authMethod = 'oauth_session';
      }
    } catch {
      /* ignore missing auth.json */
    }
  }

  if (!loggedIn && env.OPENAI_API_KEY?.trim()) {
    loggedIn = true;
    authMethod = 'api_key';
  }

  let quota: CodexQuotaSummary | null = null;
  let models: CodexModelSummary[] | undefined;

  if (loggedIn) {
    try {
      const codexHome = path.join(os.homedir(), '.codex');
      const authRaw = await fs.readFile(path.join(codexHome, 'auth.json'), 'utf8');
      const parsedAuth = JSON.parse(authRaw) as { tokens?: { access_token?: string; account_id?: string } };
      const accessToken = parsedAuth.tokens?.access_token;
      const verMatch = version.match(/(\d+\.\d+\.\d+)/);
      const clientVer = verMatch?.[1] || '0.166.0';

      if (accessToken) {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': `codex-cli/${clientVer}`,
          Accept: 'application/json',
        };

        if (parsedAuth.tokens?.account_id) {
          headers['ChatGPT-Account-Id'] = parsedAuth.tokens.account_id;
        }

        const [usageRes, modelsRes] = await Promise.allSettled([
          fetch('https://chatgpt.com/backend-api/wham/usage', { headers, signal: AbortSignal.timeout(4000) }),
          fetch(`https://chatgpt.com/backend-api/codex/models?client_version=${encodeURIComponent(clientVer)}`, {
            headers,
            signal: AbortSignal.timeout(4000),
          }),
        ]);

        if (usageRes.status === 'fulfilled' && usageRes.value.ok) {
          const uJson = (await usageRes.value.json()) as {
            plan_type?: string;
            rate_limit?: {
              allowed?: boolean;
              limit_reached?: boolean;
              primary_window?: {
                used_percent?: number;
                limit_window_seconds?: number;
                reset_after_seconds?: number;
                reset_at?: number;
              };
              secondary_window?: {
                used_percent?: number;
                limit_window_seconds?: number;
                reset_after_seconds?: number;
                reset_at?: number;
              };
            };
          };

          const toWindow = (w?: {
            used_percent?: number;
            limit_window_seconds?: number;
            reset_after_seconds?: number;
            reset_at?: number;
          }): CodexQuotaWindowInfo | undefined => {
            if (!w) {
              return undefined;
            }

            const used = Math.max(0, Math.min(100, Number(w.used_percent ?? 0)));

            return {
              usedPercent: used,
              remainingPercent: Math.max(0, 100 - used),
              windowSeconds: Number(w.limit_window_seconds ?? 0),
              resetAfterSeconds: w.reset_after_seconds,
              resetAt: w.reset_at,
            };
          };

          quota = {
            planType: uJson.plan_type,
            allowed: uJson.rate_limit?.allowed !== false,
            limitReached: Boolean(uJson.rate_limit?.limit_reached),
            primaryWindow: toWindow(uJson.rate_limit?.primary_window),
            secondaryWindow: toWindow(uJson.rate_limit?.secondary_window),
            fetchedAt: new Date().toISOString(),
          };
        }

        if (modelsRes.status === 'fulfilled' && modelsRes.value.ok) {
          const mJson = (await modelsRes.value.json()) as {
            models?: Array<{ slug?: string; display_name?: string; visibility?: string; context_window?: number }>;
          };

          const parsedList = (mJson.models || [])
            .filter((m) => m.slug && m.visibility !== 'hide')
            .map((m) => ({
              name: m.slug!,
              label: m.display_name || m.slug!,
              provider: 'CodexCLI',
              maxTokenAllowed: Number(m.context_window) || 272000,
            }));

          if (parsedList.length > 0) {
            models = [
              {
                name: 'codex-auto',
                label: 'Codex CLI (مدل پیش‌فرض حساب)',
                provider: 'CodexCLI',
                maxTokenAllowed: parsedList[0].maxTokenAllowed,
              },
              ...parsedList,
            ];
          }
        }
      }
    } catch {
      /* ignore network/telemetry failure cleanly */
    }
  }

  return {
    installed: true,
    version,
    commandPath,
    loggedIn,
    authMethod,
    quota,
    models,
    hintFa: loggedIn
      ? 'ابزار Codex CLI نصب و آماده اجرا روی سیستم شماست.'
      : 'ابزار Codex CLI نصب است اما هنوز وارد حساب آن نشده‌اید. روی «ورود با مرورگر به ChatGPT» کلیک کنید تا پنجره ورود باز شود.',
  };
}

export async function loginCodexCliWithBrowser(): Promise<CodexStatusInfo> {
  await execCaptured('codex', ['login'], { timeoutMs: 180_000 });
  return checkCodexCliStatus(process.env);
}

export async function logoutCodexCli(): Promise<CodexStatusInfo> {
  await execCaptured('codex', ['logout'], { timeoutMs: 8000 });
  return checkCodexCliStatus(process.env);
}

export function resolveSafeLocalPath(rootDir: string, requestedPath: string): string {
  const rootResolved = path.resolve(rootDir);
  const relClean = requestedPath.replace(/\0/g, '').replace(/^[/\\]+/, '');
  const candidate = relClean ? path.resolve(rootResolved, relClean) : rootResolved;

  if (candidate !== rootResolved && !candidate.startsWith(rootResolved + path.sep)) {
    throw new Error(`مسیر خارج از پوشه پروژه محلی مجاز نیست: ${requestedPath}`);
  }

  let rootReal = rootResolved;

  try {
    rootReal = realpathSync(rootResolved);
  } catch {
    rootReal = rootResolved;
  }

  let probe = candidate;

  while (probe && probe !== path.dirname(probe)) {
    try {
      const probeReal = realpathSync(probe);

      if (probeReal !== rootReal && !probeReal.startsWith(rootReal + path.sep)) {
        throw new Error(`مسیر از طریق پیوند نمادین از پوشه پروژه خارج شده است: ${requestedPath}`);
      }

      break;
    } catch (err: unknown) {
      if ((err as { code?: string })?.code !== 'ENOENT') {
        throw err;
      }

      probe = path.dirname(probe);
    }
  }

  return candidate;
}

export async function readLocalWorkspaceSnapshot(rootDir: string, maxFiles = 200): Promise<LocalFileEntry[]> {
  const root = path.resolve(rootDir);
  const files: LocalFileEntry[] = [];

  async function walk(dir: string): Promise<void> {
    if (files.length >= maxFiles) {
      return;
    }

    let entries;

    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (files.length >= maxFiles) {
        break;
      }

      if (entry.isSymbolicLink() || IGNORED_DIRS.has(entry.name)) {
        continue;
      }

      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      try {
        const stat = await fs.stat(full);

        if (stat.size > 512 * 1024) {
          continue;
        }

        const buf = await fs.readFile(full);
        const isBinary = buf.includes(0);
        const rel = path.relative(root, full).replace(/\\/g, '/');

        files.push({
          relativePath: rel,
          content: isBinary ? Buffer.from(buf).toString('base64') : Buffer.from(buf).toString('utf8'),
          isBinary,
        });
      } catch {
        /* skip unreadable file */
      }
    }
  }

  await walk(root);

  return files;
}

export function buildCodexExecArgs(input: {
  prompt?: string;
  model?: string;
  fullAuto?: boolean;
  chatMode?: 'build' | 'discuss';
  useStdin?: boolean;
  workspaceDir?: string;
  bypassSandbox?: boolean;
  imagePaths?: string[];
}): string[] {
  const args = ['exec', '--skip-git-repo-check', '--json'];

  if (input.workspaceDir) {
    args.push('-C', input.workspaceDir);
  }

  if (input.model && input.model !== 'codex-auto' && input.model !== 'auto') {
    args.push('--model', input.model);
  }

  if (Array.isArray(input.imagePaths)) {
    for (const imgPath of input.imagePaths) {
      if (imgPath) {
        args.push('--image', imgPath);
      }
    }
  }

  if (input.chatMode === 'discuss') {
    args.push('-s', 'read-only', '-c', 'approval_policy=never');
  } else if (input.fullAuto !== false) {
    if (input.bypassSandbox) {
      args.push('--dangerously-bypass-approvals-and-sandbox');
    } else {
      args.push('-s', 'workspace-write', '-c', 'approval_policy=never');
    }
  }

  if (input.useStdin || !input.prompt) {
    args.push('-');
  } else {
    args.push(input.prompt);
  }

  return args;
}

export function extractTextFromCodexJsonLine(line: string): {
  kind: 'text' | 'command' | 'file' | 'status' | 'raw';
  text: string;
} | null {
  const trimmed = line.trim();

  if (!trimmed) {
    return null;
  }

  if (!trimmed.startsWith('{')) {
    return { kind: 'raw', text: trimmed };
  }

  try {
    const evt = JSON.parse(trimmed) as Record<string, unknown>;
    const evtType = String(evt.type || '');

    if (evtType === 'item.completed' || evtType === 'item.updated' || evtType === 'message') {
      const item = (evt.item as Record<string, unknown> | undefined) ?? evt;
      const itemType = String(item.type || '');
      const text = typeof item.text === 'string' ? item.text : '';

      if ((itemType === 'agent_message' || itemType === 'assistant_message' || itemType === 'message') && text) {
        return { kind: 'text', text };
      }

      if (itemType === 'command_execution') {
        const cmd = String(item.command || '');
        const out = String(item.aggregated_output || '');

        return { kind: 'command', text: `$ ${cmd}${out ? `\n${out}` : ''}` };
      }

      if (itemType === 'file_change') {
        return { kind: 'file', text: JSON.stringify(item.changes || item) };
      }
    }

    if (typeof evt.message === 'string' && evt.message) {
      return { kind: 'text', text: evt.message };
    }

    if (evtType === 'error' && typeof evt.error === 'string') {
      return { kind: 'status', text: evt.error };
    }

    return null;
  } catch {
    return { kind: 'raw', text: trimmed };
  }
}

const activeCodexProcesses = new Map<string, ChildProcess>();

export function spawnCodexExec(input: {
  requestId: string;
  workspaceDir: string;
  prompt: string;
  model?: string;
  fullAuto?: boolean;
  chatMode?: 'build' | 'discuss';
  imagePaths?: string[];
  onEvent: (event: {
    requestId: string;
    type: 'chunk' | 'log' | 'error' | 'done' | 'progress';
    text?: string;
    exitCode?: number;
    progress?: { label: string; status: 'in-progress' | 'complete'; message: string };
  }) => void;
}): void {
  const safeDir = path.resolve(input.workspaceDir);

  const args = buildCodexExecArgs({
    model: input.model,
    fullAuto: input.fullAuto,
    chatMode: input.chatMode,
    useStdin: true,
    workspaceDir: safeDir,
    bypassSandbox: process.platform === 'win32' || process.env.CODEART_CODEX_BYPASS_SANDBOX !== 'false',
    imagePaths: input.imagePaths,
  });

  const webToolPath = path.resolve(process.cwd(), 'scripts', 'codeart-web.mjs');
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    CODEART_WEB_TOOL: webToolPath,
  };

  const child = spawn('codex', args, {
    cwd: safeDir,
    env: childEnv,
    shell: process.platform === 'win32',
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  if (child.stdin) {
    child.stdin.write(input.prompt, 'utf8');
    child.stdin.end();
  }

  activeCodexProcesses.set(input.requestId, child);
  input.onEvent({
    requestId: input.requestId,
    type: 'progress',
    progress: { label: 'codex-turn', status: 'in-progress', message: 'در حال شروع و بررسی با Codex محلی...' },
  });

  let lineBuf = '';

  child.stdout?.on('data', (chunk: Buffer) => {
    lineBuf += Buffer.from(chunk).toString('utf8');

    const lines = lineBuf.split(/\r?\n/);
    lineBuf = lines.pop() ?? '';

    for (const line of lines) {
      if (line.trim().startsWith('{')) {
        try {
          const rawEvt = JSON.parse(line.trim()) as Record<string, unknown>;
          const rawType = String(rawEvt.type || '');
          const rawItem = (rawEvt.item as Record<string, unknown> | undefined) ?? rawEvt;
          const itemType = String(rawItem.type || '');
          const isDone = rawType === 'item.completed';

          if (rawType === 'item.started' || rawType === 'item.completed') {
            if (itemType === 'file_change') {
              input.onEvent({
                requestId: input.requestId,
                type: 'progress',
                progress: {
                  label: `codex-file-${String(rawItem.id || 'item')}`,
                  status: isDone ? 'complete' : 'in-progress',
                  message: isDone ? 'تغییرات فایل در پروژه محلی اعمال شد' : 'در حال ویرایش فایل در پروژه محلی...',
                },
              });
            } else if (itemType === 'command_execution') {
              const cmd = String(rawItem.command || '').slice(0, 45);
              input.onEvent({
                requestId: input.requestId,
                type: 'progress',
                progress: {
                  label: `codex-cmd-${String(rawItem.id || 'item')}`,
                  status: isDone ? 'complete' : 'in-progress',
                  message: isDone ? `اجرای دستور تکمیل شد: ${cmd}` : `در حال اجرای دستور: ${cmd}`,
                },
              });
            }
          }
        } catch {
          /* ignore */
        }
      }

      const parsed = extractTextFromCodexJsonLine(line);

      if (!parsed) {
        continue;
      }

      if (parsed.kind === 'text') {
        input.onEvent({ requestId: input.requestId, type: 'chunk', text: parsed.text });
      } else {
        input.onEvent({ requestId: input.requestId, type: 'log', text: parsed.text });
      }
    }
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    const msg = Buffer.from(chunk).toString('utf8').trim();

    if (msg) {
      input.onEvent({ requestId: input.requestId, type: 'log', text: msg });
    }
  });

  child.on('error', (error) => {
    activeCodexProcesses.delete(input.requestId);
    input.onEvent({ requestId: input.requestId, type: 'error', text: error.message });
    input.onEvent({ requestId: input.requestId, type: 'done', exitCode: 1 });
  });

  child.on('close', (code) => {
    activeCodexProcesses.delete(input.requestId);

    if (lineBuf.trim()) {
      const parsed = extractTextFromCodexJsonLine(lineBuf);

      if (parsed) {
        input.onEvent({
          requestId: input.requestId,
          type: parsed.kind === 'text' ? 'chunk' : 'log',
          text: parsed.text,
        });
      }
    }

    input.onEvent({ requestId: input.requestId, type: 'done', exitCode: code ?? 0 });
  });
}

export function abortCodexExec(requestId: string): boolean {
  const child = activeCodexProcesses.get(requestId);

  if (!child) {
    return false;
  }

  activeCodexProcesses.delete(requestId);

  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    }

    child.kill('SIGTERM');

    return true;
  } catch {
    return false;
  }
}
