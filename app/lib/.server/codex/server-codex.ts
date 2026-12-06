import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  buildCodexFallbackModels,
  fetchCodexAccountTelemetry,
  invalidateCodexTelemetryCache,
  type CodexQuotaInfo,
} from './codex-account-api';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import { getWorkspaceHostDir, resolveRuntimeEnvVar, sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';
import { buildCodexExecArgs, extractTextFromCodexJsonLine, parseCodexOAuthUrl } from '~/lib/desktop/codex-protocol';
import type { ModelInfo } from '~/lib/modules/llm/types';

export interface PendingOAuthInfo {
  authUrl: string;
  startedAt: string;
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
const activeServerCodexRuns = new Map<string, ChildProcess>();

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

function clearAllPendingLoginsExcept(keepOwner?: string) {
  for (const [key, entry] of pendingOAuthLogins.entries()) {
    if (keepOwner && key === keepOwner) {
      continue;
    }

    clearTimeout(entry.timer);

    try {
      entry.process.kill('SIGTERM');
    } catch {
      /* ignore */
    }

    pendingOAuthLogins.delete(key);
  }
}

export async function getServerCodexStatus(ownerKey: string, env?: RuntimeEnv): Promise<ServerCodexStatus> {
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

  return {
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
}

export async function startServerCodexOAuthLogin(ownerKey: string, env?: RuntimeEnv): Promise<ServerCodexStatus> {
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

  // Port 1455 can only hold one OAuth callback listener at a time; clear stale listeners first
  clearAllPendingLoginsExcept();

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

    const status = await getServerCodexStatus(ownerKey, env);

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

  return getServerCodexStatus(ownerKey, env);
}

export async function createWebCodexStream(input: {
  ownerKey: string;
  workspaceId: string;
  prompt: string;
  model?: string;
  env?: RuntimeEnv;
  signal?: AbortSignal;
}): Promise<ReadableStream<Uint8Array>> {
  const codexHome = getUserCodexHomeDir(input.ownerKey, input.env);
  const workspaceDir = getWorkspaceHostDir(input.ownerKey, input.workspaceId, input.env);
  await fs.mkdir(workspaceDir, { recursive: true });
  dockerOrchestrator.touchWorkspace(input.ownerKey, input.workspaceId);

  const runKey = `${input.ownerKey}:${input.workspaceId}:${Date.now()}`;

  const args = buildCodexExecArgs({
    prompt: input.prompt,
    model: input.model,
    fullAuto: true,
  });

  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lineBuf = '';

      const emit = (payload: Record<string, unknown>) => {
        if (closed) {
          return;
        }

        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          closed = true;
        }
      };

      const child = spawn('codex', args, {
        cwd: workspaceDir,
        env: buildSanitizedCodexEnv(codexHome),
        shell: process.platform === 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      activeServerCodexRuns.set(runKey, child);

      child.stdout?.on('data', (chunk: Buffer) => {
        lineBuf += Buffer.from(chunk).toString('utf8');

        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() ?? '';

        for (const line of lines) {
          try {
            const rawJson = JSON.parse(line.trim()) as Record<string, unknown>;

            if (rawJson.type === 'turn.completed' && rawJson.usage && typeof rawJson.usage === 'object') {
              const u = rawJson.usage as Record<string, unknown>;
              emit({
                type: 'usage',
                usage: {
                  promptTokens: Number(u.input_tokens || 0),
                  completionTokens: Number(u.output_tokens || 0),
                  totalTokens:
                    Number(u.input_tokens || 0) + Number(u.output_tokens || 0) || Number(u.total_tokens || 0),
                },
              });
            }
          } catch {
            /* non-JSON line handled below */
          }

          const parsed = extractTextFromCodexJsonLine(line);

          if (!parsed) {
            continue;
          }

          if (parsed.kind === 'text') {
            emit({ type: 'chunk', text: parsed.text });
          } else {
            emit({ type: 'log', text: parsed.text });
          }
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const text = Buffer.from(chunk).toString('utf8').trim();

        if (text) {
          emit({ type: 'log', text });
        }
      });

      child.on('error', (err) => {
        activeServerCodexRuns.delete(runKey);
        emit({ type: 'error', text: err.message });

        if (!closed) {
          closed = true;
          controller.close();
        }
      });

      child.on('close', (code) => {
        activeServerCodexRuns.delete(runKey);
        invalidateCodexTelemetryCache(codexHome);

        if (lineBuf.trim()) {
          const parsed = extractTextFromCodexJsonLine(lineBuf);

          if (parsed?.kind === 'text') {
            emit({ type: 'chunk', text: parsed.text });
          } else if (parsed) {
            emit({ type: 'log', text: parsed.text });
          }
        }

        emit({ type: 'done', exitCode: code ?? 0 });

        if (!closed) {
          closed = true;
          controller.close();
        }
      });

      if (input.signal) {
        input.signal.addEventListener(
          'abort',
          () => {
            try {
              child.kill('SIGTERM');
            } catch {
              /* ignore */
            }
          },
          { once: true },
        );
      }
    },
    cancel() {
      const proc = activeServerCodexRuns.get(runKey);

      if (proc) {
        activeServerCodexRuns.delete(runKey);

        try {
          proc.kill('SIGTERM');
        } catch {
          /* ignore */
        }
      }
    },
  });
}
