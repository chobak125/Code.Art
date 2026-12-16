import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { RuntimeEnv } from '~/lib/.server/db/client';

/**
 * Phase 8 — the separate runtime of a full-stack release.
 *
 * A full-stack release is **not** a static artifact. It runs as its own
 * process, in its own directory, with its own environment, and it talks to the
 * isolated database of **its own project**.
 *
 * Two rules are absolute:
 *
 * 1. The runtime environment (DSN, runtime token) lives in a server-side file
 *    under `<publishRoot>/_runtime/<slug>/runtime.env`. That directory is never
 *    served by the public gateway, because the gateway only serves
 *    `<publishRoot>/<slug>`.
 * 2. The public descriptor (`descriptor.json`) never contains a credential.
 *    It only carries identifiers and the runtime address.
 */

export type FullstackRuntimeStatus = 'starting' | 'running' | 'stopped' | 'failed';

export interface FullstackRuntimeDescriptor {
  slug: string;
  releaseId: string;
  releaseDir: string;
  entry: string;
  port: number;
  instanceId: string;
  projectId: string;
  status: FullstackRuntimeStatus;
  pid: number | null;
  startedAt: string;
  stoppedAt: string | null;
}

export interface FullstackRuntimeLaunchResult {
  pid: number;
  port: number;
}

export interface FullstackRuntimeLauncher {
  start(input: {
    slug: string;
    releaseDir: string;
    entry: string;
    port: number;
    runtimeEnv: Record<string, string>;
    timeoutMs: number;
  }): Promise<FullstackRuntimeLaunchResult>;
  stop(input: { pid: number }): Promise<void>;
}

const SERVER_ENTRY_CANDIDATES = [
  'server/index.js',
  'server/index.mjs',
  'server.js',
  'server.mjs',
  'index.js',
  'index.mjs',
  'dist/server/index.js',
  'dist/server.js',
];

const DEFAULT_RUNTIME_BASE_PORT = 4300;
const DEFAULT_RUNTIME_PORT_RANGE = 500;

export function getFullstackRuntimeDir(env?: RuntimeEnv): string {
  const configured = process.env.CODEART_PUBLISH_ROOT || (env?.CODEART_PUBLISH_ROOT as string | undefined);

  if (configured) {
    return path.resolve(configured, '_runtime');
  }

  return path.resolve(process.cwd(), '.codeart-published', '_runtime');
}

/**
 * A deterministic port for a slug, so a restart of the same release comes back
 * on the same address.
 */
export function resolveFullstackRuntimePort(slug: string, env?: RuntimeEnv): number {
  const configured = Number(
    env?.CODEART_PUBLISH_RUNTIME_BASE_PORT || process.env.CODEART_PUBLISH_RUNTIME_BASE_PORT || 0,
  );

  const base = Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_RUNTIME_BASE_PORT;
  const hash = createHash('sha256').update(slug).digest('hex');
  const offset = parseInt(hash.slice(0, 4), 16) % DEFAULT_RUNTIME_PORT_RANGE;

  return base + offset;
}

/**
 * Finds the server entry of a full-stack release.
 *
 * A full-stack release must have a runnable server. A static-only artifact is
 * not a full-stack release and is rejected explicitly instead of silently
 * degrading into a static publish.
 */
export async function resolveFullstackServerEntry(releaseDir: string): Promise<string | null> {
  for (const candidate of SERVER_ENTRY_CANDIDATES) {
    const absolute = path.join(releaseDir, candidate);

    try {
      const stat = await fs.stat(absolute);

      if (stat.isFile()) {
        return absolute;
      }
    } catch {
      /* try the next candidate */
    }
  }

  return null;
}

export class FullstackRuntimeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'FullstackRuntimeError';
    this.code = code;
  }
}

export class NodeFullstackRuntimeLauncher implements FullstackRuntimeLauncher {
  private readonly _children = new Map<string, ChildProcess>();

  async start(input: {
    slug: string;
    releaseDir: string;
    entry: string;
    port: number;
    runtimeEnv: Record<string, string>;
    timeoutMs: number;
  }): Promise<FullstackRuntimeLaunchResult> {
    const child = spawn(process.execPath, [input.entry], {
      cwd: input.releaseDir,
      env: {
        ...process.env,
        ...input.runtimeEnv,
        NODE_ENV: 'production',
        PORT: String(input.port),
        HOST: '127.0.0.1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
      windowsHide: true,
    });

    this._children.set(input.slug, child);

    let log = '';

    child.stdout?.on('data', (chunk: Buffer | string) => {
      log = `${log}${chunk.toString()}`.slice(-8000);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      log = `${log}${chunk.toString()}`.slice(-8000);
    });

    const exited = new Promise<never>((_resolve, reject) => {
      child.on('exit', (code) => {
        reject(
          new FullstackRuntimeError(
            'runtime_exited',
            `runtime برنامه با کد ${code ?? 1} خارج شد.\n${log.slice(-1200)}`,
          ),
        );
      });
      child.on('error', (error) => {
        reject(new FullstackRuntimeError('runtime_start_failed', error.message));
      });
    });

    const ready = (async () => {
      const deadline = Date.now() + input.timeoutMs;

      while (Date.now() < deadline) {
        if (await probeFullstackRuntime(input.port)) {
          return;
        }

        await new Promise((r) => setTimeout(r, 250));
      }

      throw new FullstackRuntimeError('runtime_timeout', `runtime برنامه در زمان مجاز آماده نشد.\n${log.slice(-1200)}`);
    })();

    try {
      await Promise.race([ready, exited]);
    } catch (error) {
      this.stop({ pid: child.pid ?? -1 }).catch(() => undefined);
      throw error;
    }

    return { pid: child.pid ?? -1, port: input.port };
  }

  async stop(input: { pid: number }): Promise<void> {
    if (!Number.isFinite(input.pid) || input.pid <= 0) {
      return;
    }

    for (const [slug, child] of this._children.entries()) {
      if (child.pid === input.pid) {
        this._children.delete(slug);
      }
    }

    try {
      process.kill(input.pid, 'SIGTERM');
    } catch {
      /* the process is already gone */
    }

    await new Promise((r) => setTimeout(r, 120));

    try {
      process.kill(input.pid, 'SIGKILL');
    } catch {
      /* the process is already gone */
    }
  }
}

/**
 * A cheap liveness probe of a running full-stack runtime.
 */
export function probeFullstackRuntime(port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/',
        method: 'GET',
        timeout: timeoutMs,
      },
      (response) => {
        response.resume();
        resolve((response.statusCode ?? 500) < 500);
      },
    );

    request.on('timeout', () => {
      request.destroy();
      resolve(false);
    });
    request.on('error', () => resolve(false));
    request.end();
  });
}

export async function writeFullstackRuntimeDescriptor(
  descriptor: FullstackRuntimeDescriptor,
  env?: RuntimeEnv,
): Promise<void> {
  const dir = path.join(getFullstackRuntimeDir(env), descriptor.slug);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'descriptor.json'), JSON.stringify(descriptor, null, 2), 'utf8');
}

export async function readFullstackRuntimeDescriptor(
  slug: string,
  env?: RuntimeEnv,
): Promise<FullstackRuntimeDescriptor | null> {
  try {
    const raw = await fs.readFile(path.join(getFullstackRuntimeDir(env), slug, 'descriptor.json'), 'utf8');

    return JSON.parse(raw) as FullstackRuntimeDescriptor;
  } catch {
    return null;
  }
}

/**
 * Writes the runtime environment of the published app.
 *
 * The file is server-side only and never leaves the server process. It is
 * written with restrictive permissions and lives outside the served directory.
 */
export async function writeFullstackRuntimeEnvFile(
  slug: string,
  runtimeEnv: Record<string, string>,
  env?: RuntimeEnv,
): Promise<string> {
  const dir = path.join(getFullstackRuntimeDir(env), slug);
  await fs.mkdir(dir, { recursive: true });

  const file = path.join(dir, 'runtime.env');

  const content = `${Object.entries(runtimeEnv)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')}\n`;

  await fs.writeFile(file, content, { encoding: 'utf8', mode: 0o600 });

  return file;
}

export async function readFullstackRuntimeEnvFile(slug: string, env?: RuntimeEnv): Promise<Record<string, string>> {
  try {
    const raw = await fs.readFile(path.join(getFullstackRuntimeDir(env), slug, 'runtime.env'), 'utf8');
    const result: Record<string, string> = {};

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();

      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }

      const index = trimmed.indexOf('=');

      if (index <= 0) {
        continue;
      }

      result[trimmed.slice(0, index)] = trimmed.slice(index + 1);
    }

    return result;
  } catch {
    return {};
  }
}

export async function removeFullstackRuntimeFiles(slug: string, env?: RuntimeEnv): Promise<void> {
  await fs.rm(path.join(getFullstackRuntimeDir(env), slug), { recursive: true, force: true }).catch(() => undefined);
}
