import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildCodexFallbackModels,
  fetchCodexAccountTelemetry,
  invalidateCodexTelemetryCache,
  type CodexQuotaInfo,
} from './codex-account-api';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import {
  CanonicalExecutionCore,
  describeCompletionEvidenceProblems,
  findCompletionEvidenceProblems,
} from '~/lib/.server/orchestration/canonical-execution-core';
import { createExecutionJournal, ExecutionRunJournal, loadExecutionRun } from '~/lib/.server/orchestration/run-journal';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import { getWorkspaceHostDir, resolveRuntimeEnvVar, sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';
import {
  buildCodexExecArgs,
  extractCodexAgentEvent,
  extractCodexProgressFromJsonLine,
  extractTextFromCodexJsonLine,
  parseCodexOAuthUrl,
} from '~/lib/desktop/codex-protocol';
import type { ModelInfo } from '~/lib/modules/llm/types';
import {
  normalizeExecutionUsage,
  replayExecutionEvents,
  type ExecutionEvent,
} from '~/lib/orchestrator/execution-product-contract';

export interface PendingOAuthInfo {
  authUrl: string;
  startedAt: string;
}

/**
 * Phase 13 — normalizes the `agent_complete` criteria payload into the strict
 * `{ id, evidence }` shape the canonical evidence gate consumes. Malformed
 * entries are dropped instead of being trusted.
 */
export function normalizeAgentCompleteCriteria(
  payload: Record<string, unknown> | null | undefined,
): Array<{ id: string; evidence: string[] }> {
  const raw = payload?.criteria;

  if (!Array.isArray(raw)) {
    return [];
  }

  const normalized: Array<{ id: string; evidence: string[] }> = [];
  const seen = new Set<string>();

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const record = entry as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.trim() : '';

    if (!id || seen.has(id)) {
      continue;
    }

    seen.add(id);

    const evidence = Array.isArray(record.evidence)
      ? record.evidence
          .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
          .map((value) => value.trim())
      : [];

    normalized.push({ id, evidence: [...new Set(evidence)] });
  }

  return normalized;
}

/**
 * Phase 13 — Codex `command_execution` items are journaled as canonical tool
 * events so criterion evidence ids can resolve against real, successful tool
 * evidence instead of model self-declaration.
 */
export function extractCodexCommandExecutionEvent(
  line: string,
): { callId: string; command: string; exitCode: number | null } | null {
  const trimmed = line.trim();

  if (!trimmed.startsWith('{')) {
    return null;
  }

  try {
    const event = JSON.parse(trimmed) as Record<string, unknown>;
    const msg = (event.msg as Record<string, unknown> | undefined) ?? undefined;

    const item =
      (event.item as Record<string, unknown> | undefined) ??
      (msg?.item as Record<string, unknown> | undefined) ??
      event;

    if (String(item.type || '') !== 'command_execution') {
      return null;
    }

    const callId =
      typeof item.id === 'string' && item.id ? item.id : typeof event.id === 'string' && event.id ? event.id : null;

    if (!callId) {
      return null;
    }

    return {
      callId,
      command: typeof item.command === 'string' ? item.command : '',
      exitCode: typeof item.exit_code === 'number' ? item.exit_code : null,
    };
  } catch {
    return null;
  }
}

export interface ServerCodexStatus {
  installed: boolean;
  version?: string;
  loggedIn: boolean;
  pendingOAuth: PendingOAuthInfo | null;
  quota: CodexQuotaInfo | null;
  models: ModelInfo[];
  hintFa: string;
}

interface PendingLoginEntry {
  process: ChildProcess;
  info: PendingOAuthInfo | null;
  timer: ReturnType<typeof setTimeout>;
}

const pendingOAuthLogins = new Map<string, PendingLoginEntry>();
const activeServerCodexRuns = new Map<string, { ownerKey: string; process: ChildProcess }>();

const SAFE_ENV_KEYS = [
  'PATH',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'TMP',
  'TEMP',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'SystemRoot',
  'COMSPEC',
  'ProgramFiles',
  'ProgramData',
];

export function getUserCodexHomeDir(ownerKey: string, env?: RuntimeEnv): string {
  const customRoot = resolveRuntimeEnvVar('CODEART_CODEX_HOMES_DIR', env)?.trim();
  const baseRoot = path.resolve(customRoot || path.join(process.cwd(), 'data', 'codex-homes'));
  const safeOwner = sanitizeIdSegment(ownerKey, 'local');

  return path.join(baseRoot, safeOwner);
}

export function buildSanitizedCodexEnv(codexHome: string): NodeJS.ProcessEnv {
  const cleanEnv: NodeJS.ProcessEnv = {
    CODEX_HOME: codexHome,
  };

  for (const key of SAFE_ENV_KEYS) {
    const val = process.env[key];

    if (typeof val === 'string') {
      cleanEnv[key] = val;
    }
  }

  cleanEnv.CODEART_WEB_TOOL = path.resolve(process.cwd(), 'scripts', 'codeart-web.mjs');

  return cleanEnv;
}

function runCodexCaptured(
  args: string[],
  codexHome: string,
  timeoutMs = 6000,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn('codex', args, {
      env: buildSanitizedCodexEnv(codexHome),
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let done = false;

    const timer = setTimeout(() => {
      if (!done) {
        done = true;

        try {
          child.kill('SIGTERM');
        } catch {
          /* ignore */
        }

        resolve({ exitCode: 124, stdout, stderr: `${stderr}\nTimed out` });
      }
    }, timeoutMs);

    child.stdout?.on('data', (d: Buffer) => {
      stdout += Buffer.from(d).toString('utf8');
    });
    child.stderr?.on('data', (d: Buffer) => {
      stderr += Buffer.from(d).toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);

      if (!done) {
        done = true;
        resolve({ exitCode: 1, stdout, stderr: err.message });
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);

      if (!done) {
        done = true;
        resolve({ exitCode: code ?? 1, stdout, stderr });
      }
    });
  });
}

async function hasSavedCodexAuthJson(codexHome: string): Promise<boolean> {
  try {
    const raw = await fs.readFile(path.join(codexHome, 'auth.json'), 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    return Boolean(parsed.tokens || parsed.OPENAI_API_KEY || parsed.access_token);
  } catch {
    return false;
  }
}

const codexStatusCache = new Map<string, { expiresAt: number; status: ServerCodexStatus }>();
const CODEX_STATUS_CACHE_TTL_MS = 30_000;

export function invalidateServerCodexStatusCache(ownerKey?: string): void {
  if (ownerKey) {
    codexStatusCache.delete(ownerKey);
  } else {
    codexStatusCache.clear();
  }
}

export async function getServerCodexStatus(
  ownerKey: string,
  env?: RuntimeEnv,
  options?: { bypassCache?: boolean },
): Promise<ServerCodexStatus> {
  if (!options?.bypassCache && !pendingOAuthLogins.has(ownerKey)) {
    const cached = codexStatusCache.get(ownerKey);

    if (cached && cached.expiresAt > Date.now()) {
      return cached.status;
    }
  }

  const codexHome = getUserCodexHomeDir(ownerKey, env);
  await fs.mkdir(codexHome, { recursive: true });

  const versionRes = await runCodexCaptured(['--version'], codexHome, 5000);

  if (versionRes.exitCode !== 0) {
    return {
      installed: false,
      loggedIn: false,
      pendingOAuth: null,
      quota: null,
      models: buildCodexFallbackModels(),
      hintFa: 'ابزار Codex CLI روی سرور نصب نیست. در صورت نیاز مدیر سیستم می‌تواند `@openai/codex` را نصب کند.',
    };
  }

  const version = (versionRes.stdout || versionRes.stderr).trim().split(/\r?\n/)[0]?.trim() || 'installed';

  let loggedIn = await hasSavedCodexAuthJson(codexHome);

  if (!loggedIn) {
    const statusRes = await runCodexCaptured(['login', 'status'], codexHome, 5000);
    const out = `${statusRes.stdout}\n${statusRes.stderr}`.toLowerCase();
    loggedIn = statusRes.exitCode === 0 && !out.includes('not logged in') && !out.includes('unauthenticated');
  }

  const pending = pendingOAuthLogins.get(ownerKey);

  if (loggedIn && pending) {
    clearTimeout(pending.timer);
    pendingOAuthLogins.delete(ownerKey);
  }

  const telemetry = loggedIn
    ? await fetchCodexAccountTelemetry(codexHome, version)
    : { quota: null, models: buildCodexFallbackModels() };

  const statusResult: ServerCodexStatus = {
    installed: true,
    version,
    loggedIn,
    pendingOAuth: loggedIn ? null : (pending?.info ?? null),
    quota: telemetry.quota,
    models: telemetry.models,
    hintFa: loggedIn
      ? 'اکانت ChatGPT شما از طریق Codex CLI متصل و آماده اجرا است (بدون کسر اعتبار سرور).'
      : 'برای اتصال مستقیم به اکانت ChatGPT خودتان، روی دکمه ورود مرورگر کلیک کنید.',
  };

  if (loggedIn) {
    codexStatusCache.set(ownerKey, {
      expiresAt: Date.now() + CODEX_STATUS_CACHE_TTL_MS,
      status: statusResult,
    });
  }

  return statusResult;
}

export async function startServerCodexOAuthLogin(ownerKey: string, env?: RuntimeEnv): Promise<ServerCodexStatus> {
  invalidateServerCodexStatusCache(ownerKey);

  const codexHome = getUserCodexHomeDir(ownerKey, env);
  await fs.mkdir(codexHome, { recursive: true });

  const existingStatus = await getServerCodexStatus(ownerKey, env);

  if (!existingStatus.installed || existingStatus.loggedIn) {
    return existingStatus;
  }

  const existingPending = pendingOAuthLogins.get(ownerKey);

  if (existingPending?.info) {
    return existingStatus;
  }

  /*
   * Port 1455 can only hold one OAuth callback listener at a time.
   * Never kill another active user's in-progress login (started < 90s ago); clean up only stale listeners.
   */
  const nowMs = Date.now();

  for (const [otherOwner, entry] of pendingOAuthLogins.entries()) {
    if (otherOwner === ownerKey) {
      continue;
    }

    const startedMs = entry.info?.startedAt ? Date.parse(entry.info.startedAt) : 0;
    const ageMs = startedMs > 0 ? nowMs - startedMs : 999_999;

    if (ageMs < 90_000) {
      return {
        ...existingStatus,
        hintFa: 'کاربر دیگری در حال تکمیل ورود Codex CLI است. لطفاً چند ثانیه صبر کرده و دوباره تلاش کنید.',
      };
    }

    clearTimeout(entry.timer);

    try {
      entry.process.kill('SIGTERM');
    } catch {
      /* ignore */
    }

    pendingOAuthLogins.delete(otherOwner);
  }

  // Set BROWSER=true on Linux/macOS so codex CLI prints the OAuth URL without needing xdg-open
  const spawnEnv = buildSanitizedCodexEnv(codexHome);

  if (process.platform !== 'win32') {
    spawnEnv.BROWSER = 'true';
  }

  const child = spawn('codex', ['login'], {
    env: spawnEnv,
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const timer = setTimeout(
    () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }

      pendingOAuthLogins.delete(ownerKey);
    },
    10 * 60 * 1000,
  );

  const entry: PendingLoginEntry = { process: child, info: null, timer };
  pendingOAuthLogins.set(ownerKey, entry);

  let combinedOutput = '';

  const parsedInfo = await new Promise<PendingOAuthInfo | null>((resolve) => {
    let resolved = false;

    const inspectChunk = (buf: Buffer) => {
      combinedOutput += Buffer.from(buf).toString('utf8');

      const authUrl = parseCodexOAuthUrl(combinedOutput);

      if (authUrl && !resolved) {
        resolved = true;
        entry.info = { authUrl, startedAt: new Date().toISOString() };
        resolve(entry.info);
      }
    };

    child.stdout?.on('data', inspectChunk);
    child.stderr?.on('data', inspectChunk);

    child.on('error', () => {
      if (!resolved) {
        resolved = true;
        resolve(null);
      }
    });

    child.on('close', () => {
      clearTimeout(timer);
      pendingOAuthLogins.delete(ownerKey);

      if (!resolved) {
        resolved = true;
        resolve(null);
      }
    });

    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        resolve(entry.info);
      }
    }, 6000);
  });

  const updated = await getServerCodexStatus(ownerKey, env);

  if (parsedInfo && !updated.loggedIn && !updated.pendingOAuth) {
    updated.pendingOAuth = parsedInfo;
  }

  return updated;
}

/**
 * Allows completing Codex OAuth when the user runs against a remote CodeArt server
 * by forwarding the redirected `http://localhost:1455/auth/callback?...` URL to
 * the server's active `codex login` loopback listener.
 */
export async function completeServerCodexOAuthCallback(
  ownerKey: string,
  callbackUrl: string,
  env?: RuntimeEnv,
): Promise<ServerCodexStatus> {
  let parsed: URL;

  try {
    parsed = new URL(callbackUrl.trim());
  } catch {
    throw new Error('آدرس بازگشتی (Callback URL) معتبر نیست.');
  }

  const isValidHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';

  if (
    !isValidHost ||
    parsed.port !== '1455' ||
    parsed.pathname !== '/auth/callback' ||
    !parsed.searchParams.get('code')
  ) {
    throw new Error('آدرس باید از نوع `http://localhost:1455/auth/callback?code=...` باشد.');
  }

  const localCallback = `http://127.0.0.1:1455/auth/callback${parsed.search}`;

  try {
    await fetch(localCallback, { method: 'GET', redirect: 'manual' });
  } catch {
    throw new Error('اتصال به شنونده موقت OAuth روی سرور برقرار نشد؛ لطفاً دوباره لینک ورود جدید بگیرید.');
  }

  // Wait briefly for `codex login` to exchange authorization code and flush auth.json
  for (let i = 0; i < 10; i++) {
    invalidateCodexTelemetryCache(getUserCodexHomeDir(ownerKey, env));
    invalidateServerCodexStatusCache(ownerKey);

    const status = await getServerCodexStatus(ownerKey, env, { bypassCache: true });

    if (status.loggedIn) {
      return status;
    }

    await new Promise((r) => setTimeout(r, 300));
  }

  return getServerCodexStatus(ownerKey, env);
}

export async function logoutServerCodex(ownerKey: string, env?: RuntimeEnv): Promise<ServerCodexStatus> {
  const codexHome = getUserCodexHomeDir(ownerKey, env);
  const pending = pendingOAuthLogins.get(ownerKey);

  if (pending) {
    clearTimeout(pending.timer);

    try {
      pending.process.kill('SIGTERM');
    } catch {
      /* ignore */
    }

    pendingOAuthLogins.delete(ownerKey);
  }

  await runCodexCaptured(['logout'], codexHome, 4000).catch(() => undefined);
  await fs.rm(path.join(codexHome, 'auth.json'), { force: true }).catch(() => undefined);
  invalidateCodexTelemetryCache(codexHome);
  invalidateServerCodexStatusCache(ownerKey);

  return getServerCodexStatus(ownerKey, env, { bypassCache: true });
}

function terminateChildProcessTree(child: ChildProcess): void {
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    }

    child.kill('SIGTERM');
  } catch {
    /* ignore */
  }
}

const CODEX_SNAPSHOT_IGNORES = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.vite', '.cache']);

async function seedWorkspaceFilesIfPresent(
  workspaceDir: string,
  filesSnapshot?: Array<{ relativePath: string; content: string }>,
): Promise<void> {
  if (!Array.isArray(filesSnapshot) || filesSnapshot.length === 0) {
    return;
  }

  const rootResolved = path.resolve(workspaceDir);

  for (const entry of filesSnapshot.slice(0, 120)) {
    const cleanRel = entry.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');

    if (!cleanRel || cleanRel.includes('..') || path.isAbsolute(cleanRel)) {
      continue;
    }

    const absTarget = path.resolve(rootResolved, cleanRel);

    if (!absTarget.startsWith(rootResolved + path.sep)) {
      continue;
    }

    await fs.mkdir(path.dirname(absTarget), { recursive: true });
    await fs.writeFile(absTarget, entry.content, 'utf8');
  }
}

export async function readWorkspaceFilesSnapshot(
  workspaceDir: string,
): Promise<Array<{ relativePath: string; content: string; isBinary: boolean }>> {
  const rootResolved = path.resolve(workspaceDir);
  const results: Array<{ relativePath: string; content: string; isBinary: boolean }> = [];

  let totalBytes = 0;

  async function walk(currentDir: string) {
    if (results.length >= 250 || totalBytes >= 3 * 1024 * 1024) {
      return;
    }

    const entries = await fs.readdir(currentDir, { withFileTypes: true }).catch(() => []);

    for (const entry of entries) {
      if (results.length >= 250 || totalBytes >= 3 * 1024 * 1024) {
        return;
      }

      if (CODEX_SNAPSHOT_IGNORES.has(entry.name)) {
        continue;
      }

      const absPath = path.join(currentDir, entry.name);
      const rel = path.relative(rootResolved, absPath).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        await walk(absPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      try {
        const stat = await fs.stat(absPath);

        if (stat.size > 512 * 1024) {
          continue;
        }

        const rawBuf = await fs.readFile(absPath);
        const nodeBuf = Buffer.from(rawBuf);
        const isBinary = nodeBuf.includes(0);
        const content = isBinary ? nodeBuf.toString('base64') : nodeBuf.toString('utf8');
        totalBytes += content.length;
        results.push({ relativePath: rel, content, isBinary });
      } catch {
        /* skip unreadable file */
      }
    }
  }

  await walk(rootResolved);

  return results;
}

export async function createWebCodexStream(input: {
  ownerKey: string;
  workspaceId: string;
  prompt: string;
  model?: string;
  provider?: string;
  capabilities?: Record<string, boolean>;
  chatMode?: 'build' | 'discuss';
  filesSnapshot?: Array<{ relativePath: string; content: string }>;
  images?: Array<{ label: string; dataUrl: string }>;
  env?: RuntimeEnv;
  signal?: AbortSignal;
  runId?: string;
  afterSequence?: number;
}): Promise<ReadableStream<Uint8Array>> {
  const codexHome = getUserCodexHomeDir(input.ownerKey, input.env);
  const workspaceDir = getWorkspaceHostDir(input.ownerKey, input.workspaceId, input.env);
  await fs.mkdir(workspaceDir, { recursive: true });
  dockerOrchestrator.touchWorkspace(input.ownerKey, input.workspaceId);

  if (input.chatMode !== 'discuss' && input.filesSnapshot?.length) {
    await seedWorkspaceFilesIfPresent(workspaceDir, input.filesSnapshot);
  }

  const savedImagePaths: string[] = [];

  if (Array.isArray(input.images) && input.images.length > 0) {
    const auditDir = path.join(workspaceDir, '.codeart', 'audit');
    await fs.mkdir(auditDir, { recursive: true });

    for (let i = 0; i < Math.min(input.images.length, 4); i++) {
      const img = input.images[i];
      const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i.exec(img.dataUrl || '');

      if (!match) {
        continue;
      }

      const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      const safeLabel = (img.label || `screenshot-${i + 1}.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const targetImgPath = path.join(auditDir, safeLabel.endsWith(`.${ext}`) ? safeLabel : `${safeLabel}.${ext}`);
      await fs.writeFile(targetImgPath, Buffer.from(match[2], 'base64'));
      savedImagePaths.push(targetImgPath);
    }
  }

  const existingRun = input.runId ? await loadExecutionRun(input.ownerKey, input.runId, input.env) : null;

  if (existingRun) {
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        for (const event of replayExecutionEvents(existingRun, input.afterSequence ?? 0)) {
          controller.enqueue(
            encoder.encode(`${JSON.stringify({ type: 'contract', runId: existingRun.run.runId, event })}\n`),
          );
        }
        controller.close();
      },
    });
  }

  const initialJournal = await createExecutionJournal({
    runId: input.runId,
    ownerKey: input.ownerKey,
    workspaceId: input.workspaceId,
    engine: 'web-codex',
    mode: input.chatMode ?? 'build',
    env: input.env,
  });

  const journal = new ExecutionRunJournal(initialJournal, input.env);
  const core = new CanonicalExecutionCore(journal);
  const runKey = journal.snapshot.run.runId;

  const args = buildCodexExecArgs({
    model: input.model,
    fullAuto: input.chatMode !== 'discuss',
    chatMode: input.chatMode || 'build',
    useStdin: true,
    workspaceDir,
    imagePaths: savedImagePaths.length > 0 ? savedImagePaths : undefined,
  });

  const baselineContents = new Map<string, string>();

  if (input.chatMode !== 'discuss') {
    const initialSnap = await readWorkspaceFilesSnapshot(workspaceDir).catch(() => []);

    for (const f of initialSnap) {
      if (!f.isBinary) {
        baselineContents.set(f.relativePath, f.content);
      }
    }
  }

  const computeCompactFileDiff = (beforeText: string, afterText: string) => {
    const beforeLines = beforeText ? beforeText.split(/\r?\n/) : [];
    const afterLines = afterText ? afterText.split(/\r?\n/) : [];
    const beforeSet = new Map<string, number>();

    for (const l of beforeLines) {
      beforeSet.set(l, (beforeSet.get(l) ?? 0) + 1);
    }

    const afterSet = new Map<string, number>();

    for (const l of afterLines) {
      afterSet.set(l, (afterSet.get(l) ?? 0) + 1);
    }

    const removedPreview: string[] = [];
    const addedPreview: string[] = [];

    let removed = 0;
    let added = 0;

    for (const l of beforeLines) {
      const remaining = afterSet.get(l) ?? 0;

      if (remaining > 0) {
        afterSet.set(l, remaining - 1);
      } else {
        removed++;

        if (removedPreview.length < 18) {
          removedPreview.push(`- ${l}`);
        }
      }
    }

    for (const l of afterLines) {
      const remaining = beforeSet.get(l) ?? 0;

      if (remaining > 0) {
        beforeSet.set(l, remaining - 1);
      } else {
        added++;

        if (addedPreview.length < 24) {
          addedPreview.push(`+ ${l}`);
        }
      }
    }

    return {
      added,
      removed,
      preview: [...removedPreview, ...addedPreview].join('\n'),
    };
  };

  const encoder = new TextEncoder();

  let stopHeartbeat: (() => void) | null = null;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lineBuf = '';
      let emittedTextChunks = 0;
      let agentPlanSeen = false;
      let agentComplete: Record<string, unknown> | null = null;

      /** Phase 13 — criterion ids recorded by agent_plan; completion must report every one. */
      let agentPlanCriteriaIds: string[] = [];

      /** Phase 13 — command executions already journaled as tool evidence. */
      const journaledCommandCallIds = new Set<string>();

      const diagnosticsTail: string[] = [];

      const recordDiagnostic = (msg: string) => {
        const clean = msg.trim();

        if (!clean) {
          return;
        }

        diagnosticsTail.push(clean);

        if (diagnosticsTail.length > 8) {
          diagnosticsTail.shift();
        }
      };

      const emitRaw = (payload: Record<string, unknown>) => {
        if (closed) {
          return;
        }

        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          closed = true;
        }
      };

      const emit = (type: ExecutionEvent['type'], payload: unknown, legacy?: Record<string, unknown>) => {
        void journal.append(type, payload).then((event) => {
          if (!event || closed) {
            return;
          }

          emitRaw({ ...(legacy ?? {}), runId: runKey, event });
        });
      };

      const child = spawn('codex', args, {
        cwd: workspaceDir,
        env: buildSanitizedCodexEnv(codexHome),
        shell: process.platform === 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });

      if (child.stdin) {
        child.stdin.write(input.prompt, 'utf8');
        child.stdin.end();
      }

      activeServerCodexRuns.set(runKey, { ownerKey: input.ownerKey, process: child });

      let sawFileChange = false;
      let syncInFlight = false;

      const heartbeatTimer = setInterval(() => {
        emitRaw({ type: 'ping', runId: runKey });
      }, 10_000);
      stopHeartbeat = () => clearInterval(heartbeatTimer);
      void core.start();
      emitRaw({
        type: 'progress',
        runId: runKey,
        progress: {
          label: 'codex-turn',
          status: 'in-progress',
          message: 'در حال ارسال درخواست و راه‌اندازی Codex...',
        },
      });

      const unavailableCapabilities = Object.entries(input.capabilities ?? {})
        .filter(([name, enabled]) => enabled && (name === 'browserUseCloud' || name === 'database'))
        .map(([name]) => name);

      if (unavailableCapabilities.length > 0) {
        void (async () => {
          const message = `Codex Web capability unavailable: ${unavailableCapabilities.join(', ')}`;
          const errorEvent = await journal.append('error', { code: 'capability_unavailable', message });

          if (errorEvent) {
            emitRaw({ type: 'error', code: 'capability_unavailable', text: message, runId: runKey, event: errorEvent });
          }

          await core.complete({ outcome: 'blocked', summary: message, verified: false });

          const completionEvent = journal.snapshot.events.at(-1);

          if (completionEvent) {
            emitRaw({ type: 'done', exitCode: 1, runId: runKey, event: completionEvent });
          }

          closed = true;
          controller.close();
        })();
        return;
      }

      const pushLiveFilesSnapshot = () => {
        if (input.chatMode === 'discuss' || syncInFlight || closed) {
          return;
        }

        syncInFlight = true;
        void readWorkspaceFilesSnapshot(workspaceDir)
          .then((files) => {
            if (files.length > 0 && !closed) {
              for (const f of files) {
                if (f.isBinary) {
                  continue;
                }

                const prev = baselineContents.get(f.relativePath);

                if (prev !== f.content) {
                  const diff = computeCompactFileDiff(prev ?? '', f.content);
                  baselineContents.set(f.relativePath, f.content);

                  if (diff.added > 0 || diff.removed > 0) {
                    emit(
                      'progress',
                      {
                        label: `file-diff-${f.relativePath}`,
                        status: 'complete',
                        kind: 'edit',
                        filePath: f.relativePath,
                        addedLines: diff.added,
                        removedLines: diff.removed,
                        diffPreview: diff.preview,
                        message: prev === undefined ? `ساخت فایل ${f.relativePath}` : `ویرایش فایل ${f.relativePath}`,
                      },
                      {
                        type: 'progress',
                        progress: {
                          label: `file-diff-${f.relativePath}`,
                          status: 'complete',
                          kind: 'edit',
                          filePath: f.relativePath,
                          addedLines: diff.added,
                          removedLines: diff.removed,
                          diffPreview: diff.preview,
                          message: prev === undefined ? `ساخت فایل ${f.relativePath}` : `ویرایش فایل ${f.relativePath}`,
                        },
                      },
                    );
                  }
                }
              }

              emit('files.snapshot', { files }, { type: 'files', files });
            }
          })
          .finally(() => {
            syncInFlight = false;
          });
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        lineBuf += Buffer.from(chunk).toString('utf8');

        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() ?? '';

        for (const line of lines) {
          const agentEvent = extractCodexAgentEvent(line);

          if (agentEvent) {
            if (agentEvent.name === 'agent_plan') {
              agentPlanSeen = true;
              agentPlanCriteriaIds = Array.isArray(agentEvent.payload.criteria)
                ? agentEvent.payload.criteria
                    .map((criterion) =>
                      criterion &&
                      typeof criterion === 'object' &&
                      typeof (criterion as { id?: unknown }).id === 'string'
                        ? (criterion as { id: string }).id.trim()
                        : '',
                    )
                    .filter((id) => id.length > 0)
                : [];
              emit('tool.completed', {
                toolCallId: 'agent_plan',
                toolName: 'agent_plan',
                state: 'complete',
                summary: 'Codex execution plan recorded.',
              });
              void core.transition('plan', agentEvent.payload);
            } else if (agentEvent.name === 'agent_complete') {
              agentComplete = agentEvent.payload;
              emit('tool.completed', {
                toolCallId: 'agent_complete',
                toolName: 'agent_complete',
                state: 'complete',
                summary: typeof agentEvent.payload.summary === 'string' ? agentEvent.payload.summary : undefined,
              });
              emit('verification.completed', {
                /*
                 * Phase 13 — blocked is a failed verification result, never
                 * `unavailable`; only a genuinely unrunnable audit is unavailable.
                 */
                state: agentEvent.payload.completed === true ? 'passed' : 'failed',
                criteria: agentEvent.payload.criteria ?? [],
                summary: agentEvent.payload.summary ?? 'Codex verification report received.',
              });
              void core.transition('verify', agentEvent.payload);
            }
          }

          /*
           * Phase 13 — journal finished Codex command executions as canonical
           * tool evidence so criterion evidence ids resolve against real events.
           */
          const commandExecution = extractCodexCommandExecutionEvent(line);

          if (
            commandExecution &&
            commandExecution.exitCode !== null &&
            !journaledCommandCallIds.has(commandExecution.callId)
          ) {
            journaledCommandCallIds.add(commandExecution.callId);
            emit('tool.completed', {
              toolCallId: commandExecution.callId,
              toolName: 'codex_command',
              state: commandExecution.exitCode === 0 ? 'complete' : 'error',
              summary: `$ ${commandExecution.command}`.slice(0, 240),
            });
          }

          const progress = extractCodexProgressFromJsonLine(line);

          if (progress) {
            emit(
              'progress',
              {
                label: progress.label,
                status: progress.status,
                message: progress.message,
                kind: progress.kind,
                filePath: progress.filePath,
                addedLines: progress.addedLines,
                removedLines: progress.removedLines,
                diffPreview: progress.diffPreview,
                detail: progress.detail,
              },
              {
                type: 'progress',
                progress: {
                  label: progress.label,
                  status: progress.status,
                  message: progress.message,
                  kind: progress.kind,
                  filePath: progress.filePath,
                  addedLines: progress.addedLines,
                  removedLines: progress.removedLines,
                  diffPreview: progress.diffPreview,
                  detail: progress.detail,
                },
              },
            );

            if (progress.fileChanged) {
              sawFileChange = true;
              pushLiveFilesSnapshot();
            }
          }

          try {
            const rawJson = JSON.parse(line.trim()) as Record<string, unknown>;

            if (rawJson.type === 'turn.completed' && rawJson.usage && typeof rawJson.usage === 'object') {
              const u = rawJson.usage as Record<string, unknown>;

              const usage = normalizeExecutionUsage({
                promptTokens: Number(u.input_tokens || 0),
                completionTokens: Number(u.output_tokens || 0),
                totalTokens: Number(u.input_tokens || 0) + Number(u.output_tokens || 0) || Number(u.total_tokens || 0),
              });
              emit('usage', usage, { type: 'usage', usage });
            }
          } catch {
            /* non-JSON line handled below */
          }

          const parsed = extractTextFromCodexJsonLine(line);

          if (!parsed) {
            continue;
          }

          if (parsed.kind === 'text') {
            emittedTextChunks += 1;
            emit('text.delta', { text: parsed.text }, { type: 'chunk', text: parsed.text });
          } else {
            if (parsed.kind === 'file') {
              sawFileChange = true;
            }

            if (parsed.kind === 'status' || parsed.kind === 'raw') {
              recordDiagnostic(parsed.text);
            }

            emit('log', { text: parsed.text }, { type: 'log', text: parsed.text });
          }
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const text = Buffer.from(chunk).toString('utf8').trim();

        if (text) {
          recordDiagnostic(text);
          emit('log', { text }, { type: 'log', text });
        }
      });

      child.on('error', (err) => {
        void (async () => {
          clearInterval(heartbeatTimer);
          activeServerCodexRuns.delete(runKey);

          const errorEvent = await journal.append('error', { message: err.message });

          if (errorEvent) {
            emitRaw({ type: 'error', text: err.message, runId: runKey, event: errorEvent });
          }

          await core.complete({ outcome: 'failed', summary: err.message, verified: false });

          const completionEvent = journal.snapshot.events.at(-1);

          if (completionEvent) {
            emitRaw({ type: 'done', exitCode: 1, runId: runKey, event: completionEvent });
          }

          if (!closed) {
            closed = true;
            controller.close();
          }
        })();
      });

      child.on('close', (code) => {
        clearInterval(heartbeatTimer);

        void (async () => {
          activeServerCodexRuns.delete(runKey);
          invalidateCodexTelemetryCache(codexHome);

          if (lineBuf.trim()) {
            const parsed = extractTextFromCodexJsonLine(lineBuf);

            if (parsed?.kind === 'text') {
              emittedTextChunks += 1;
              emit('text.delta', { text: parsed.text }, { type: 'chunk', text: parsed.text });
            } else if (parsed) {
              if (parsed.kind === 'status' || parsed.kind === 'raw') {
                recordDiagnostic(parsed.text);
              }

              emit('log', { text: parsed.text }, { type: 'log', text: parsed.text });
            }
          }

          const exitCode = code ?? 0;

          if (exitCode !== 0 && emittedTextChunks === 0 && !sawFileChange) {
            emit(
              'error',
              { message: diagnosticsTail.join('\n') || `فرآیند Codex CLI با کد خطای ${exitCode} متوقف شد.` },
              {
                type: 'error',
                text: diagnosticsTail.join('\n') || `فرآیند Codex CLI با کد خطای ${exitCode} متوقف شد.`,
              },
            );
          } else if (input.chatMode !== 'discuss' && (exitCode === 0 || emittedTextChunks > 0 || sawFileChange)) {
            const files = await readWorkspaceFilesSnapshot(workspaceDir);

            if (files.length > 0) {
              emit('files.snapshot', { files }, { type: 'files', files });
            }
          }

          const explicitCompleted = agentComplete?.completed === true || agentComplete?.outcome === 'complete';
          const explicitBlocked = agentComplete?.blocked === true || agentComplete?.outcome === 'blocked';
          const completionCriteria = normalizeAgentCompleteCriteria(agentComplete);

          let verified: boolean;
          let evidenceGaps = '';

          if (input.chatMode === 'discuss') {
            verified = exitCode === 0;
          } else if (explicitCompleted && agentPlanSeen) {
            /*
             * Phase 13 — per-criterion verification events are journaled before
             * the terminal gate so the core can validate them against real tool
             * evidence instead of trusting the model's self-declaration.
             */
            for (const criterion of completionCriteria) {
              await journal.append('verification.completed', {
                criterionId: criterion.id,
                state: 'passed',
                evidence: criterion.evidence,
                summary: `Codex reported criterion ${criterion.id} as passed.`,
              });
            }

            const reportedIds = new Set(completionCriteria.map((criterion) => criterion.id));
            const missingCriteria = agentPlanCriteriaIds.filter((id) => !reportedIds.has(id));
            const evidenceProblems = findCompletionEvidenceProblems(completionCriteria, journal.snapshot);

            verified = missingCriteria.length === 0 && evidenceProblems.length === 0;
            evidenceGaps = [
              ...missingCriteria.map((id) => `planned criterion ${id} was never reported`),
              ...(evidenceProblems.length > 0
                ? [`criterion evidence failed validation (${describeCompletionEvidenceProblems(evidenceProblems)})`]
                : []),
            ].join('; ');
          } else {
            verified = false;
            evidenceGaps = explicitCompleted
              ? 'no canonical agent plan was recorded'
              : 'no explicit canonical completion report was provided';
          }

          const outcome = exitCode !== 0 ? 'failed' : explicitBlocked ? 'blocked' : verified ? 'complete' : 'blocked';

          const summary =
            outcome === 'complete'
              ? 'Codex execution completed with canonical plan and verification evidence.'
              : outcome === 'blocked'
                ? `Codex execution was blocked because canonical completion evidence was not provided.${evidenceGaps ? ` ${evidenceGaps}.` : ''}`
                : `Codex executor exited with code ${exitCode}.`;
          await core.complete({
            outcome,
            summary,
            verified,
            criteria: completionCriteria.length > 0 ? completionCriteria : undefined,
          });

          const completionEvent = journal.snapshot.events.at(-1);

          if (completionEvent) {
            emitRaw({
              type: 'done',
              exitCode: outcome === 'complete' ? exitCode : 1,
              runId: runKey,
              event: completionEvent,
            });
          }

          if (!closed) {
            closed = true;
            controller.close();
          }
        })();
      });

      if (input.signal) {
        input.signal.addEventListener(
          'abort',
          () => {
            void core.complete({
              outcome: 'cancelled',
              summary: 'Execution was cancelled by the client request signal.',
              verified: false,
            });
            terminateChildProcessTree(child);
          },
          { once: true },
        );
      }
    },
    cancel() {
      stopHeartbeat?.();

      const proc = activeServerCodexRuns.get(runKey);

      if (proc) {
        activeServerCodexRuns.delete(runKey);
        terminateChildProcessTree(proc.process);
        void core.complete({
          outcome: 'cancelled',
          summary: 'Execution stream was cancelled by the client.',
          verified: false,
        });
      }
    },
  });
}

export async function cancelServerCodexRun(ownerKey: string, runId: string, env?: RuntimeEnv): Promise<boolean> {
  const active = activeServerCodexRuns.get(runId);

  if (!active || active.ownerKey !== ownerKey) {
    return false;
  }

  activeServerCodexRuns.delete(runId);
  terminateChildProcessTree(active.process);

  const snapshot = await loadExecutionRun(ownerKey, runId, env);

  if (snapshot) {
    await new ExecutionRunJournal(snapshot, env).finish({
      outcome: 'cancelled',
      summary: 'Execution was cancelled by the user.',
      verified: false,
    });
  }

  return true;
}

/**
 * Runs a fast, bounded, read-only Codex CLI text completion (e.g. for dynamic next-step suggestions
 * or prompt enhancement when the user is connected purely via Codex CLI without separate API keys).
 */
export async function runServerCodexQuickCompletion(input: {
  ownerKey: string;
  prompt: string;
  model?: string;
  env?: RuntimeEnv;
  timeoutMs?: number;
  retries?: number;
  onProgress?: (evt: {
    label: string;
    kind: 'thinking' | 'command' | 'info';
    status: 'in-progress' | 'complete';
    message: string;
    detail?: string;
  }) => void;
}): Promise<string | null> {
  const maxRetries = Math.max(0, input.retries ?? 1);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const attemptResult = await runServerCodexQuickCompletionOnce(input);

    if (attemptResult) {
      return attemptResult;
    }

    if (attempt < maxRetries) {
      await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
    }
  }

  return null;
}

async function runServerCodexQuickCompletionOnce(input: {
  ownerKey: string;
  prompt: string;
  model?: string;
  env?: RuntimeEnv;
  timeoutMs?: number;
  onProgress?: (evt: {
    label: string;
    kind: 'thinking' | 'command' | 'info';
    status: 'in-progress' | 'complete';
    message: string;
    detail?: string;
  }) => void;
}): Promise<string | null> {
  const codexHome = getUserCodexHomeDir(input.ownerKey, input.env);
  const timeoutMs = input.timeoutMs ?? 60_000;

  /*
   * Run quick completions in an isolated empty scratch directory so Codex NEVER wastes minutes
   * inspecting the CodeArt host repository (`process.cwd()`)!
   */
  const scratchDir = path.join(os.tmpdir(), 'codeart-codex-scratch');
  await fs.mkdir(scratchDir, { recursive: true }).catch(() => undefined);

  const args = buildCodexExecArgs({
    model: input.model === 'auto' ? 'codex-auto' : input.model,
    chatMode: 'discuss',
    useStdin: true,
    workspaceDir: scratchDir,
  });

  return new Promise((resolve) => {
    let settled = false;
    let lineBuf = '';

    const chunks: string[] = [];

    const child = spawn('codex', args, {
      cwd: scratchDir,
      env: buildSanitizedCodexEnv(codexHome),
      shell: process.platform === 'win32',
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });

    const finish = (value: string | null) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }
    };

    const timer = setTimeout(() => {
      terminateChildProcessTree(child);

      // Do NOT return a tiny 1-line intermediate commentary stub on timeout
      const joined = chunks.join('\n\n').trim();
      finish(joined.length >= 200 ? joined : null);
    }, timeoutMs);

    if (child.stdin) {
      child.stdin.write(input.prompt, 'utf8');
      child.stdin.end();
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      lineBuf += Buffer.from(chunk).toString('utf8');

      const lines = lineBuf.split(/\r?\n/);
      lineBuf = lines.pop() ?? '';

      for (const line of lines) {
        const progressEvt = extractCodexProgressFromJsonLine(line);

        if (progressEvt && input.onProgress) {
          input.onProgress({
            label: progressEvt.label,
            kind: progressEvt.kind === 'command' ? 'command' : progressEvt.kind === 'thinking' ? 'thinking' : 'info',
            status: progressEvt.status,
            message: progressEvt.message,
            detail: progressEvt.detail,
          });
        }

        const parsed = extractTextFromCodexJsonLine(line);

        if (parsed?.kind === 'text') {
          chunks.push(parsed.text);
        }
      }
    });

    child.on('error', () => finish(null));
    child.on('close', () => {
      if (lineBuf.trim()) {
        const parsed = extractTextFromCodexJsonLine(lineBuf);

        if (parsed?.kind === 'text') {
          chunks.push(parsed.text);
        }
      }

      /*
       * Codex emits brief commentary messages before tool calls and the complete final answer as the last message.
       * Prefer the final substantial message when multiple messages were emitted.
       */
      const lastChunk = chunks[chunks.length - 1]?.trim() || '';
      const full = lastChunk.length >= 160 ? lastChunk : chunks.join('\n\n').trim();
      finish(full || null);
    });
  });
}
