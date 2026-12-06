import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import { getWorkspaceHostDir, resolveRuntimeEnvVar, sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';
import {
  buildCodexExecArgs,
  extractTextFromCodexJsonLine,
  parseCodexDeviceAuthOutput,
} from '~/lib/desktop/codex-protocol';

export interface PendingDeviceAuthInfo {
  verificationUrl: string;
  userCode: string;
  startedAt: string;
}

export interface ServerCodexStatus {
  installed: boolean;
  version?: string;
  loggedIn: boolean;
  pendingDeviceAuth: PendingDeviceAuthInfo | null;
  hintFa: string;
}

interface PendingLoginEntry {
  process: ChildProcess;
  info: PendingDeviceAuthInfo | null;
  timer: ReturnType<typeof setTimeout>;
}

const pendingDeviceLogins = new Map<string, PendingLoginEntry>();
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

export async function getServerCodexStatus(ownerKey: string, env?: RuntimeEnv): Promise<ServerCodexStatus> {
  const codexHome = getUserCodexHomeDir(ownerKey, env);
  await fs.mkdir(codexHome, { recursive: true });

  const versionRes = await runCodexCaptured(['--version'], codexHome, 5000);

  if (versionRes.exitCode !== 0) {
    return {
      installed: false,
      loggedIn: false,
      pendingDeviceAuth: null,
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

  const pending = pendingDeviceLogins.get(ownerKey);

  if (loggedIn && pending) {
    clearTimeout(pending.timer);
    pendingDeviceLogins.delete(ownerKey);
  }

  return {
    installed: true,
    version,
    loggedIn,
    pendingDeviceAuth: loggedIn ? null : (pending?.info ?? null),
    hintFa: loggedIn
      ? 'اکانت ChatGPT شما از طریق Codex CLI متصل و آماده اجرا است (بدون کسر اعتبار سرور).'
      : 'برای اتصال مستقیم به اکانت ChatGPT خودتان، روی دکمه ورود مرورگر کلیک کنید.',
  };
}

export async function startServerCodexDeviceLogin(ownerKey: string, env?: RuntimeEnv): Promise<ServerCodexStatus> {
  const codexHome = getUserCodexHomeDir(ownerKey, env);
  await fs.mkdir(codexHome, { recursive: true });

  const existingStatus = await getServerCodexStatus(ownerKey, env);

  if (!existingStatus.installed || existingStatus.loggedIn) {
    return existingStatus;
  }

  const existingPending = pendingDeviceLogins.get(ownerKey);

  if (existingPending?.info) {
    return existingStatus;
  }

  if (existingPending) {
    clearTimeout(existingPending.timer);

    try {
      existingPending.process.kill('SIGTERM');
    } catch {
      /* ignore */
    }

    pendingDeviceLogins.delete(ownerKey);
  }

  const child = spawn('codex', ['login', '--device-auth'], {
    env: buildSanitizedCodexEnv(codexHome),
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

      pendingDeviceLogins.delete(ownerKey);
    },
    15 * 60 * 1000,
  );

  const entry: PendingLoginEntry = { process: child, info: null, timer };
  pendingDeviceLogins.set(ownerKey, entry);

  let combinedOutput = '';

  const parsedInfo = await new Promise<PendingDeviceAuthInfo | null>((resolve) => {
    let resolved = false;

    const inspectChunk = (buf: Buffer) => {
      combinedOutput += Buffer.from(buf).toString('utf8');

      const parsed = parseCodexDeviceAuthOutput(combinedOutput);

      if (parsed && !resolved) {
        resolved = true;
        entry.info = { ...parsed, startedAt: new Date().toISOString() };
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
      pendingDeviceLogins.delete(ownerKey);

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
    }, 6500);
  });

  const updated = await getServerCodexStatus(ownerKey, env);

  if (parsedInfo && !updated.loggedIn && !updated.pendingDeviceAuth) {
    updated.pendingDeviceAuth = parsedInfo;
  }

  return updated;
}

export async function logoutServerCodex(ownerKey: string, env?: RuntimeEnv): Promise<ServerCodexStatus> {
  const codexHome = getUserCodexHomeDir(ownerKey, env);
  const pending = pendingDeviceLogins.get(ownerKey);

  if (pending) {
    clearTimeout(pending.timer);

    try {
      pending.process.kill('SIGTERM');
    } catch {
      /* ignore */
    }

    pendingDeviceLogins.delete(ownerKey);
  }

  await runCodexCaptured(['logout'], codexHome, 4000).catch(() => undefined);
  await fs.rm(path.join(codexHome, 'auth.json'), { force: true }).catch(() => undefined);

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
