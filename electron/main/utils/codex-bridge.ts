import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serializeCanonicalRequest, type CanonicalRequestPayload } from '../../../shared/canonical-request';
import { appendCodexPermissionArgs } from '../../../shared/codex-permission-policy';
import {
  appendExecutionEvent,
  createExecutionRun,
  isTerminalExecutionStatus,
  normalizeAdapterExecutionEvent,
  replayExecutionEvents,
  terminalStatusForReport,
  type AdapterExecutionEvent,
  type ExecutionEvent,
  type ExecutionCompletionReport,
  type ExecutionRunSnapshot,
} from '../../../shared/execution-product-contract';
import {
  createWorkspaceManifest,
  isSecretWorkspacePath,
  normalizeWorkspaceRelativePath,
  type WorkspaceContinuationSnapshot,
  type WorkspaceFileRevision,
} from '../../../shared/workspace-continuation-contract';

export type { CanonicalRequestPayload };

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

export async function readLocalWorkspaceContinuationSnapshot(rootDir: string): Promise<WorkspaceContinuationSnapshot> {
  const root = path.resolve(rootDir);
  const files: LocalFileEntry[] = [];
  const revisions: WorkspaceFileRevision[] = [];

  let totalBytes = 0;
  let complete = true;

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);

    for (const entry of entries) {
      if (files.length >= 250 || totalBytes >= 3 * 1024 * 1024) {
        complete = false;
        return;
      }

      if (entry.isSymbolicLink() || IGNORED_DIRS.has(entry.name)) {
        continue;
      }

      const absolutePath = path.join(dir, entry.name);
      const relativePath = path.relative(root, absolutePath).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        await walk(absolutePath);
        continue;
      }

      if (!entry.isFile() || isSecretWorkspacePath(relativePath)) {
        continue;
      }

      const stat = await fs.stat(absolutePath).catch(() => null);

      if (!stat) {
        continue;
      }

      if (stat.size > 512 * 1024 || totalBytes + stat.size > 3 * 1024 * 1024) {
        complete = false;
        continue;
      }

      const buffer = Buffer.from(await fs.readFile(absolutePath));
      const isBinary = buffer.includes(0);
      totalBytes += buffer.byteLength;
      files.push({
        relativePath,
        content: isBinary ? buffer.toString('base64') : buffer.toString('utf8'),
        isBinary,
      });
      revisions.push({
        relativePath,
        revision: createHash('sha256').update(buffer).digest('hex'),
        size: buffer.byteLength,
        isBinary,
      });
    }
  }

  await walk(root);

  return { files, manifest: createWorkspaceManifest(revisions, complete) };
}

export async function applyLocalWorkspaceContinuation(input: {
  rootDir: string;
  files: LocalFileEntry[];
  deletePaths: string[];
}): Promise<void> {
  const root = path.resolve(input.rootDir);
  const backups = new Map<string, Buffer | null>();
  const touched = [...new Set([...input.files.map((file) => file.relativePath), ...input.deletePaths])];

  for (const relativePath of touched) {
    const normalized = normalizeWorkspaceRelativePath(relativePath);

    if (isSecretWorkspacePath(normalized)) {
      throw new Error(`فایل غیرمجاز در همگام‌سازی: ${relativePath}`);
    }

    const target = resolveSafeLocalPath(root, normalized);
    backups.set(target, await fs.readFile(target).catch(() => null));
  }

  try {
    for (const file of input.files) {
      const target = resolveSafeLocalPath(root, normalizeWorkspaceRelativePath(file.relativePath));
      const buffer = Buffer.from(file.content, file.isBinary ? 'base64' : 'utf8');
      await fs.mkdir(path.dirname(target), { recursive: true });

      const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(temp, buffer);
      await fs.rename(temp, target).catch(async () => {
        await fs.rm(target, { force: true });
        await fs.rename(temp, target);
      });
    }

    for (const relativePath of input.deletePaths) {
      await fs.rm(resolveSafeLocalPath(root, normalizeWorkspaceRelativePath(relativePath)), { force: true });
    }
  } catch (error) {
    await Promise.all(
      [...backups.entries()].map(async ([target, content]) => {
        if (content === null) {
          await fs.rm(target, { force: true });
        } else {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, content);
        }
      }),
    );
    throw error;
  }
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
  canonicalRequest?: CanonicalRequestPayload;
}): string[] {
  const args = ['exec', '--skip-git-repo-check', '--json'];
  const request = input.canonicalRequest;
  const prompt = request?.prompt ?? input.prompt;
  const model = request?.model ?? input.model;
  const chatMode = request?.mode ?? input.chatMode;

  if (input.workspaceDir) {
    args.push('-C', input.workspaceDir);
  }

  if (model && model !== 'codex-auto' && model !== 'auto') {
    args.push('--model', model);
  }

  if (Array.isArray(input.imagePaths)) {
    for (const imgPath of input.imagePaths) {
      if (imgPath) {
        args.push('--image', imgPath);
      }
    }
  }

  if (chatMode === 'discuss' || input.fullAuto !== false) {
    appendCodexPermissionArgs(args, chatMode === 'discuss' ? 'discuss' : 'build');
  }

  if (input.useStdin || !prompt) {
    args.push('-');
  } else {
    args.push(serializeCanonicalRequest({ request: request ?? { version: 1, prompt } }));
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

type CodexCompletionSignal = {
  name: 'agent_plan' | 'agent_complete';
  payload: Record<string, unknown>;
};

function extractCodexCompletionSignal(line: string): CodexCompletionSignal | null {
  const trimmed = line.trim();

  if (!trimmed.startsWith('{')) {
    return null;
  }

  try {
    const event = JSON.parse(trimmed) as Record<string, unknown>;
    const item = (event.item as Record<string, unknown> | undefined) ?? event;
    const name = String(item.name || item.tool_name || event.name || '');

    if (name !== 'agent_plan' && name !== 'agent_complete') {
      return null;
    }

    const rawPayload = item.arguments ?? item.input ?? event.arguments ?? event.input ?? item.output ?? event.output;

    let payload: Record<string, unknown> = {};

    if (typeof rawPayload === 'string') {
      const parsed = JSON.parse(rawPayload) as unknown;

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
      payload = rawPayload as Record<string, unknown>;
    }

    return { name, payload };
  } catch {
    return null;
  }
}

const activeCodexProcesses = new Map<string, { child: ChildProcess; cancel: () => void }>();
const desktopRunSnapshots = new Map<string, ExecutionRunSnapshot>();
const desktopRunWrites = new Map<string, Promise<void>>();

function desktopRunPath(journalDir: string, runId: string): string {
  const safe = runId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'run';
  return path.join(journalDir, `${safe}.json`);
}

async function persistDesktopRun(journalDir: string, snapshot: ExecutionRunSnapshot): Promise<void> {
  const target = desktopRunPath(journalDir, snapshot.run.runId);

  const queued = (desktopRunWrites.get(target) ?? Promise.resolve()).then(async () => {
    await fs.mkdir(journalDir, { recursive: true });

    const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, JSON.stringify(snapshot), 'utf8');

    try {
      await fs.rename(temp, target);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;

      if (code !== 'EPERM' && code !== 'EEXIST') {
        throw error;
      }

      await fs.rm(target, { force: true });
      await fs.rename(temp, target);
    }
  });
  desktopRunWrites.set(
    target,
    queued.catch(() => undefined),
  );
  await queued;
}

async function loadDesktopRun(journalDir: string, runId: string): Promise<ExecutionRunSnapshot | null> {
  const cached = desktopRunSnapshots.get(runId);

  if (cached) {
    return cached;
  }

  try {
    const snapshot = JSON.parse(await fs.readFile(desktopRunPath(journalDir, runId), 'utf8')) as ExecutionRunSnapshot;

    if (snapshot.run.runId !== runId) {
      return null;
    }

    desktopRunSnapshots.set(runId, snapshot);

    return snapshot;
  } catch {
    return null;
  }
}

export async function replayDesktopCodexRun(journalDir: string, runId: string, afterSequence = 0) {
  let snapshot = await loadDesktopRun(journalDir, runId);

  if (!snapshot) {
    return null;
  }

  if (
    !activeCodexProcesses.has(runId) &&
    !isTerminalExecutionStatus(snapshot.run.status) &&
    snapshot.run.status !== 'queued'
  ) {
    const report = {
      outcome: 'interrupted' as const,
      summary: 'The desktop process restarted before completion. Side effects were not replayed.',
      verified: false,
    };
    snapshot = appendExecutionEvent(snapshot, 'completion', report, {
      status: terminalStatusForReport(report),
      report,
    });
    desktopRunSnapshots.set(runId, snapshot);
    await persistDesktopRun(journalDir, snapshot);
  }

  return { run: snapshot.run, events: replayExecutionEvents(snapshot, afterSequence) };
}

export function spawnCodexExec(input: {
  requestId: string;
  workspaceDir: string;
  prompt: string;
  canonicalRequest?: CanonicalRequestPayload;
  model?: string;
  fullAuto?: boolean;
  chatMode?: 'build' | 'discuss';
  imagePaths?: string[];
  journalDir: string;
  onEvent: (event: {
    requestId: string;
    type: AdapterExecutionEvent['type'];
    text?: string;
    exitCode?: number;
    usage?: Record<string, unknown>;
    files?: unknown[];
    progress?: Record<string, unknown>;
    payload?: unknown;
    completion?: ExecutionCompletionReport;
    runId?: string;
    event?: ExecutionEvent;
  }) => void;
}): void {
  const safeDir = path.resolve(input.workspaceDir);

  const args = buildCodexExecArgs({
    model: input.model,
    fullAuto: input.fullAuto,
    chatMode: input.chatMode,
    useStdin: true,
    workspaceDir: safeDir,
    imagePaths: input.imagePaths,
    canonicalRequest: input.canonicalRequest,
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
    // Desktop consumes the same canonical serializer as the other transports.
    const canonicalPrompt = serializeCanonicalRequest({
      request: input.canonicalRequest ?? { version: 1, prompt: input.prompt },
    });

    child.stdin.write(canonicalPrompt, 'utf8');
    child.stdin.end();
  }

  let snapshot: ExecutionRunSnapshot = {
    run: createExecutionRun({
      runId: input.requestId,
      engine: 'desktop-codex',
      ownerKey: 'desktop-local',
      workspaceId: safeDir,
      mode: input.chatMode ?? 'build',
    }),
    events: [],
  };
  desktopRunSnapshots.set(input.requestId, snapshot);
  void persistDesktopRun(input.journalDir, snapshot);

  const emit = (legacy: AdapterExecutionEvent & { requestId?: string }) => {
    const normalized = normalizeAdapterExecutionEvent(legacy);

    const next = appendExecutionEvent(
      snapshot,
      normalized.type,
      normalized.payload,
      normalized.terminal
        ? { status: terminalStatusForReport(normalized.terminal), report: normalized.terminal }
        : undefined,
    );

    if (next === snapshot) {
      return;
    }

    snapshot = next;
    desktopRunSnapshots.set(input.requestId, snapshot);
    void persistDesktopRun(input.journalDir, snapshot);
    input.onEvent({ ...legacy, requestId: input.requestId, runId: input.requestId, event: snapshot.events.at(-1) });
  };

  let agentPlanSeen = false;
  let agentComplete: Record<string, unknown> | null = null;
  let sawFileChange = false;
  let emittedText = false;
  let closed = false;

  activeCodexProcesses.set(input.requestId, { child, cancel: () => emit({ type: 'done', exitCode: 130 }) });
  snapshot = appendExecutionEvent(snapshot, 'run.started', { status: 'running' });
  desktopRunSnapshots.set(input.requestId, snapshot);
  void persistDesktopRun(input.journalDir, snapshot);
  input.onEvent({
    requestId: input.requestId,
    runId: input.requestId,
    type: 'progress',
    progress: { label: 'codex-turn', status: 'in-progress', message: 'در حال شروع و بررسی با Codex محلی...' },
    event: snapshot.events.at(-1),
  });

  const heartbeatTimer = setInterval(() => {
    emit({ type: 'ping' });
  }, 10_000);

  const requestedUnavailableCapabilities = Object.entries(input.canonicalRequest?.capabilities ?? {})
    .filter(([name, enabled]) => enabled && (name === 'browserUseCloud' || name === 'database'))
    .map(([name]) => name);

  if (requestedUnavailableCapabilities.length > 0) {
    const message = `Desktop Codex capability unavailable: ${requestedUnavailableCapabilities.join(', ')}`;
    closed = true;

    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }

    activeCodexProcesses.delete(input.requestId);
    emit({ type: 'error', text: message });
    emit({
      type: 'done',
      exitCode: 1,
      completion: { outcome: 'blocked', summary: message, verified: false },
    });

    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }

    return;
  }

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

          const completionSignal = extractCodexCompletionSignal(line);

          if (completionSignal) {
            if (completionSignal.name === 'agent_plan') {
              agentPlanSeen = true;
            } else {
              agentComplete = completionSignal.payload;
            }

            emit({ type: 'log', text: `${completionSignal.name} evidence recorded` });
          }

          if (rawType === 'item.started' || rawType === 'item.updated' || rawType === 'item.completed') {
            const itemId = String(rawItem.id || 'item');

            if (itemType === 'reasoning') {
              const rawText = String(rawItem.text || rawItem.summary || '')
                .replace(/\s+/g, ' ')
                .trim();

              const summary = rawText.length > 240 ? `${rawText.slice(0, 239)}…` : rawText;

              emit({
                requestId: input.requestId,
                type: isDone
                  ? 'thinking.completed'
                  : rawType === 'item.updated'
                    ? 'thinking.updated'
                    : 'thinking.started',
                payload: { id: `codex-${itemId}`, summary, state: isDone ? 'complete' : 'in-progress' },
              });
            } else if (itemType === 'file_change') {
              sawFileChange = true;
              emit({
                requestId: input.requestId,
                type: isDone ? 'tool.completed' : 'tool.started',
                payload: {
                  toolCallId: `codex-file-${itemId}`,
                  toolName: 'file_change',
                  state: isDone ? 'complete' : 'in-progress',
                  summary: isDone ? 'تغییرات فایل در پروژه محلی اعمال شد' : 'در حال ویرایش فایل در پروژه محلی...',
                },
              });
            } else if (itemType === 'command_execution') {
              const cmd = String(rawItem.command || '').slice(0, 45);
              emit({
                requestId: input.requestId,
                type: isDone ? 'tool.completed' : 'tool.started',
                payload: {
                  toolCallId: `codex-cmd-${itemId}`,
                  toolName: 'command_execution',
                  state: isDone ? 'complete' : 'in-progress',
                  summary: isDone ? `اجرای دستور تکمیل شد: ${cmd}` : `در حال اجرای دستور: ${cmd}`,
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
        emittedText = true;
        emit({ type: 'chunk', text: parsed.text });
      } else {
        emit({ type: 'log', text: parsed.text });
      }
    }
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    const msg = Buffer.from(chunk).toString('utf8').trim();

    if (msg) {
      emit({ type: 'log', text: msg });
    }
  });

  child.on('error', (error) => {
    if (closed) {
      return;
    }

    closed = true;

    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }

    activeCodexProcesses.delete(input.requestId);
    emit({ type: 'error', text: error.message });
    emit({ type: 'done', exitCode: 1 });
  });

  child.on('close', async (code) => {
    if (closed) {
      return;
    }

    closed = true;

    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }

    activeCodexProcesses.delete(input.requestId);

    if (lineBuf.trim()) {
      const parsed = extractTextFromCodexJsonLine(lineBuf);

      if (parsed) {
        if (parsed.kind === 'text') {
          emittedText = true;
        }

        emit({
          type: parsed.kind === 'text' ? 'chunk' : 'log',
          text: parsed.text,
        });
      }
    }

    const exitCode = code ?? 0;
    const explicitCompleted = agentComplete?.completed === true || agentComplete?.outcome === 'complete';
    const explicitBlocked = agentComplete?.blocked === true || agentComplete?.outcome === 'blocked';
    const verified = input.chatMode === 'discuss' ? exitCode === 0 : agentPlanSeen && explicitCompleted;
    const outcome = exitCode !== 0 ? 'failed' : explicitBlocked ? 'blocked' : verified ? 'complete' : 'blocked';

    const summary =
      outcome === 'complete'
        ? 'Desktop Codex execution completed with canonical plan and verification evidence.'
        : outcome === 'blocked'
          ? 'Desktop Codex execution was blocked because canonical completion evidence was not provided.'
          : `Desktop Codex exited with code ${exitCode}.`;

    if (input.chatMode !== 'discuss' && !emittedText && !sawFileChange && exitCode !== 0) {
      emit({ type: 'error', text: summary });
    }

    if (input.chatMode !== 'discuss' && (exitCode === 0 || emittedText || sawFileChange)) {
      const files = await readLocalWorkspaceSnapshot(safeDir, 250);

      if (files.length > 0) {
        emit({ type: 'files', files });
      }
    }

    emit({
      type: 'done',
      exitCode: outcome === 'complete' ? exitCode : 1,
      completion: { outcome, summary, verified },
    });
  });
}

export function abortCodexExec(requestId: string): boolean {
  const active = activeCodexProcesses.get(requestId);

  if (!active) {
    return false;
  }

  activeCodexProcesses.delete(requestId);
  active.cancel();

  const child = active.child;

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
