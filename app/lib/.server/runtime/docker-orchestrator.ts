import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { watch, promises as fs } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  CONTAINER_WORKDIR,
  computeDirectorySizeBytes,
  getWorkspaceDockerBindSource,
  getWorkspaceHostDir,
  resolveRuntimeEnvVar,
  resolveSafeWorkspacePath,
  sanitizeIdSegment,
} from './workspace-paths';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('docker.orchestrator');

export const MANAGED_PREVIEW_PORTS = [5173, 3000, 4173, 8080] as const;

export interface DockerRuntimeConfig {
  mode: 'docker' | 'webcontainer';
  image: string;
  cpus: string;
  memory: string;
  pidsLimit: number;
  maxDiskMb: number;
  idleMinutes: number;
  network: string;
  nonRootUser: string;
  bindIp: string;
}

const BLOCKED_CONTAINER_ENV_EXACT = new Set([
  'DOCKER_HOST',
  'DOCKER_TLS_VERIFY',
  'DOCKER_CERT_PATH',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'BASH_ENV',
  'ENV',
  'NODE_OPTIONS',
  'SESSION_SECRET',
  'PROJECT_DB_ADMIN_URL',
  'ZARINPAL_MERCHANT_ID',
]);

/**
 * Strips host-critical and privilege-escalation environment variables before
 * forwarding workspace `.env` or caller `envVars` into a user sandbox container.
 */
export function filterSafeContainerEnv(
  entries: Record<string, string | number | boolean> | undefined,
): Record<string, string> {
  const safe: Record<string, string> = {};

  if (!entries) {
    return safe;
  }

  for (const [rawKey, rawVal] of Object.entries(entries)) {
    const key = rawKey.trim();

    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) {
      continue;
    }

    const upper = key.toUpperCase();

    if (BLOCKED_CONTAINER_ENV_EXACT.has(upper) || upper.startsWith('CODEART_') || upper.startsWith('ZARINPAL_')) {
      continue;
    }

    safe[key] = String(rawVal);
  }

  return safe;
}

export interface PortMapping {
  containerPort: number;
  hostPort: number;
  previewUrl: string;
}

export interface WorkspaceRuntimeRecord {
  ownerKey: string;
  workspaceId: string;
  containerName: string;
  hostDir: string;
  state: 'running' | 'stopped' | 'creating' | 'uninitialized';
  ports: PortMapping[];
  openPorts: number[];
  lastActivityAt: number;
}

export interface DockerCommandOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type DockerRunnerFn = (
  args: string[],
  options?: { input?: string; timeoutMs?: number },
) => Promise<DockerCommandOutput>;

const IGNORED_WATCH_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', '.cache']);

/**
 * Detects whether a host workspace `node_modules` directory was populated by Windows
 * (`*.cmd`/`.ps1` shims or `*-win32*` native addon bindings) and clears both `node_modules`
 * and `package-lock.json` so Linux sandbox containers install Linux/musl native bindings cleanly
 * (avoids npm optional-dependencies bug #4828 for Rolldown/Vite/Esbuild).
 */
export async function reconcileHostNodeModulesForLinux(hostDir: string): Promise<boolean> {
  const nodeModulesDir = path.join(hostDir, 'node_modules');
  const nmStat = await fs.stat(nodeModulesDir).catch(() => null);

  if (!nmStat?.isDirectory()) {
    return false;
  }

  let hasWindowsArtifacts = false;

  const binEntries = await fs.readdir(path.join(nodeModulesDir, '.bin')).catch(() => []);

  if (binEntries.some((entry) => /\.(cmd|ps1)$/i.test(entry))) {
    hasWindowsArtifacts = true;
  }

  if (!hasWindowsArtifacts) {
    const topEntries = await fs.readdir(nodeModulesDir, { withFileTypes: true }).catch(() => []);

    for (const entry of topEntries) {
      if (!entry.isDirectory()) {
        continue;
      }

      if (/win32/i.test(entry.name)) {
        hasWindowsArtifacts = true;
        break;
      }

      if (entry.name.startsWith('@')) {
        const scopedEntries = await fs.readdir(path.join(nodeModulesDir, entry.name)).catch(() => []);

        if (scopedEntries.some((sub) => /win32/i.test(sub))) {
          hasWindowsArtifacts = true;
          break;
        }
      }
    }
  }

  if (!hasWindowsArtifacts) {
    return false;
  }

  logger.info(
    `Detected Windows-native node_modules in "${hostDir}"; removing node_modules and package-lock.json so Linux container installs native bindings cleanly.`,
  );

  await fs.rm(nodeModulesDir, { recursive: true, force: true }).catch(() => undefined);
  await fs.rm(path.join(hostDir, 'package-lock.json'), { force: true }).catch(() => undefined);

  return true;
}

export function getDockerRuntimeConfig(env?: RuntimeEnv): DockerRuntimeConfig {
  const rawMode = resolveRuntimeEnvVar('CODEART_RUNTIME_BACKEND', env)?.trim().toLowerCase();
  const mode = rawMode === 'docker' ? 'docker' : 'webcontainer';

  return {
    mode,
    image: resolveRuntimeEnvVar('CODEART_SANDBOX_IMAGE', env)?.trim() || 'node:22-alpine',
    cpus: resolveRuntimeEnvVar('CODEART_SANDBOX_CPU_LIMIT', env)?.trim() || '1.0',
    memory: resolveRuntimeEnvVar('CODEART_SANDBOX_MEMORY_LIMIT', env)?.trim() || '1024m',
    pidsLimit: Math.max(32, Number(resolveRuntimeEnvVar('CODEART_SANDBOX_PIDS_LIMIT', env) || 128)),
    maxDiskMb: Math.max(32, Number(resolveRuntimeEnvVar('CODEART_MAX_WORKSPACE_MB', env) || 512)),
    idleMinutes: Math.max(1, Number(resolveRuntimeEnvVar('CODEART_CONTAINER_IDLE_MINUTES', env) || 30)),
    network: resolveRuntimeEnvVar('CODEART_SANDBOX_NETWORK', env)?.trim() || 'bridge',
    nonRootUser: resolveRuntimeEnvVar('CODEART_CONTAINER_UID_GID', env)?.trim() || '1000:1000',
    bindIp: resolveRuntimeEnvVar('CODEART_SANDBOX_BIND_IP', env)?.trim() || '127.0.0.1',
  };
}

export function buildContainerName(ownerKey: string, workspaceId: string): string {
  const hash = createHash('sha256').update(`${ownerKey}:${workspaceId}`).digest('hex').slice(0, 14);

  const safeWs = sanitizeIdSegment(workspaceId, 'ws')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .slice(0, 20);

  return `codeart-ws-${safeWs}-${hash}`;
}

export function buildHardenedDockerRunArgs(input: {
  containerName: string;
  hostDir: string;
  ownerHash: string;
  workspaceId: string;
  config: DockerRuntimeConfig;
}): string[] {
  const args = [
    'run',
    '-d',
    '--name',
    input.containerName,
    '--label',
    'codeart.managed=true',
    '--label',
    `codeart.owner=${input.ownerHash}`,
    '--label',
    `codeart.workspace=${sanitizeIdSegment(input.workspaceId, 'default')}`,
    '--cpus',
    input.config.cpus,
    '--memory',
    input.config.memory,
    '--memory-swap',
    input.config.memory,
    '--pids-limit',
    String(input.config.pidsLimit),
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges:true',
    '--network',
    input.config.network,
    '--add-host',
    'host.docker.internal:host-gateway',
    '--user',
    input.config.nonRootUser,
    '-w',
    CONTAINER_WORKDIR,
    '-e',
    'HOME=/tmp',
    '-e',
    `WORKSPACE=${CONTAINER_WORKDIR}`,
    '-e',
    'NODE_ENV=development',
    '-e',
    'HOST=0.0.0.0',
    '-v',
    `${input.hostDir}:${CONTAINER_WORKDIR}`,
  ];

  const bindIp = input.config.bindIp || '127.0.0.1';

  for (const port of MANAGED_PREVIEW_PORTS) {
    args.push('-p', `${bindIp}::${port}`);
  }

  args.push(input.config.image, 'sh', '-c', "trap 'exit 0' TERM INT; while true; do sleep 60; done");

  return args;
}

async function defaultDockerRunner(
  args: string[],
  options?: { input?: string; timeoutMs?: number },
): Promise<DockerCommandOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer =
      options?.timeoutMs && options.timeoutMs > 0
        ? setTimeout(() => {
            if (!finished) {
              child.kill('SIGKILL');
              reject(new Error(`Docker command timed out: docker ${args[0]}`));
            }
          }, options.timeoutMs)
        : undefined;

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += Buffer.from(chunk).toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += Buffer.from(chunk).toString('utf8');
    });

    child.on('error', (error) => {
      if (timer) {
        clearTimeout(timer);
      }

      if (!finished) {
        finished = true;
        reject(error);
      }
    });

    child.on('close', (code) => {
      if (timer) {
        clearTimeout(timer);
      }

      if (!finished) {
        finished = true;
        resolve({
          stdout,
          stderr,
          exitCode: code ?? 1,
        });
      }
    });

    if (options?.input !== undefined) {
      child.stdin.write(options.input);
    }

    child.stdin.end();
  });
}

function probeLocalTcpPort(port: number, timeoutMs = 150): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();

    let settled = false;

    const finish = (open: boolean) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(open);
      }
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, '127.0.0.1');
  });
}

class DockerWorkspaceOrchestrator extends EventEmitter {
  private readonly _workspaces = new Map<string, WorkspaceRuntimeRecord>();
  private readonly _inFlightStarts = new Map<string, Promise<WorkspaceRuntimeRecord>>();
  private readonly _watchers = new Map<string, ReturnType<typeof watch>>();
  private _runner: DockerRunnerFn = defaultDockerRunner;
  private _sweeperStarted = false;

  setRunnerForTesting(runner: DockerRunnerFn | null): void {
    this._runner = runner ?? defaultDockerRunner;
  }

  private _key(ownerKey: string, workspaceId: string): string {
    return `${ownerKey}::${sanitizeIdSegment(workspaceId, 'default')}`;
  }

  private _startIdleSweeper(env?: RuntimeEnv): void {
    if (this._sweeperStarted || process.env.VITEST) {
      return;
    }

    this._sweeperStarted = true;

    const timer = setInterval(() => {
      const cfg = getDockerRuntimeConfig(env);
      const maxIdleMs = cfg.idleMinutes * 60_000;
      const now = Date.now();

      for (const [key, record] of this._workspaces.entries()) {
        if (record.state === 'running' && now - record.lastActivityAt > maxIdleMs) {
          logger.info(`Stopping idle sandbox container: ${record.containerName}`);
          void this.stopWorkspaceContainer(record.ownerKey, record.workspaceId).catch((err) => {
            logger.warn(`Failed to stop idle container ${key}:`, err);
          });
        }
      }
    }, 60_000);

    timer.unref?.();
  }

  async isDockerDaemonAvailable(): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await this._runner(['version', '--format', '{{.Server.Version}}'], { timeoutMs: 10_000 });

        if (res.exitCode === 0) {
          return true;
        }
      } catch {
        /* retry once */
      }
    }

    return false;
  }

  getTrackedWorkspace(ownerKey: string, workspaceId: string): WorkspaceRuntimeRecord | undefined {
    return this._workspaces.get(this._key(ownerKey, workspaceId));
  }

  listTrackedWorkspaces(): WorkspaceRuntimeRecord[] {
    return Array.from(this._workspaces.values());
  }

  async ensureWorkspaceContainer(
    ownerKey: string,
    workspaceId: string,
    env?: RuntimeEnv,
  ): Promise<WorkspaceRuntimeRecord> {
    this._startIdleSweeper(env);

    const key = this._key(ownerKey, workspaceId);
    const existingPromise = this._inFlightStarts.get(key);

    if (existingPromise) {
      return existingPromise;
    }

    const startPromise = this._doEnsureWorkspaceContainer(ownerKey, workspaceId, env).finally(() => {
      this._inFlightStarts.delete(key);
    });

    this._inFlightStarts.set(key, startPromise);

    return startPromise;
  }

  private async _doEnsureWorkspaceContainer(
    ownerKey: string,
    workspaceId: string,
    env?: RuntimeEnv,
  ): Promise<WorkspaceRuntimeRecord> {
    const config = getDockerRuntimeConfig(env);
    const hostDir = getWorkspaceHostDir(ownerKey, workspaceId, env);
    const containerName = buildContainerName(ownerKey, workspaceId);
    const ownerHash = createHash('sha256').update(ownerKey).digest('hex').slice(0, 16);

    await fs.mkdir(hostDir, { recursive: true });
    await reconcileHostNodeModulesForLinux(hostDir);

    // Ensure non-root UID 1000 inside Linux containers can write to freshly created workspace directory
    if (process.platform !== 'win32') {
      await fs.chmod(hostDir, 0o777).catch(() => undefined);
    }

    const inspectRes = await this._runner(['inspect', '-f', '{{.State.Running}}', containerName], { timeoutMs: 5000 });

    if (inspectRes.exitCode === 0) {
      const isRunning = inspectRes.stdout.trim() === 'true';

      if (!isRunning) {
        const startRes = await this._runner(['start', containerName], { timeoutMs: 15_000 });

        if (startRes.exitCode !== 0) {
          throw new Error(`راه‌اندازی کانتینر پروژه ناموفق بود: ${startRes.stderr || startRes.stdout}`);
        }
      }
    } else {
      const bindSource = getWorkspaceDockerBindSource(ownerKey, workspaceId, env);

      const runArgs = buildHardenedDockerRunArgs({
        containerName,
        hostDir: bindSource,
        ownerHash,
        workspaceId,
        config,
      });

      const runRes = await this._runner(runArgs, { timeoutMs: 30_000 });

      if (runRes.exitCode !== 0) {
        throw new Error(`ایجاد کانتینر ایزوله Docker ناموفق بود: ${runRes.stderr || runRes.stdout}`);
      }
    }

    const ports = await this._readContainerPortMappings(containerName, workspaceId);
    const openPorts = await this._probeOpenPorts(containerName, ports);

    const record: WorkspaceRuntimeRecord = {
      ownerKey,
      workspaceId: sanitizeIdSegment(workspaceId, 'default'),
      containerName,
      hostDir,
      state: 'running',
      ports,
      openPorts,
      lastActivityAt: Date.now(),
    };

    this._workspaces.set(this._key(ownerKey, workspaceId), record);
    this._ensureHostWatcher(record);

    return record;
  }

  private async _readContainerPortMappings(containerName: string, workspaceId: string): Promise<PortMapping[]> {
    const safeWs = sanitizeIdSegment(workspaceId, 'default');
    const portRes = await this._runner(['port', containerName], { timeoutMs: 4000 });

    if (portRes.exitCode !== 0 || !portRes.stdout.trim()) {
      return [];
    }

    const mappings: PortMapping[] = [];

    for (const line of portRes.stdout.split(/\r?\n/)) {
      // Example: 5173/tcp -> 127.0.0.1:54122
      const match = line.match(/^(\d+)\/tcp\s+->\s+[^:]+:(\d+)/);

      if (match) {
        const containerPort = Number(match[1]);
        const hostPort = Number(match[2]);
        mappings.push({
          containerPort,
          hostPort,
          previewUrl: `/preview/${encodeURIComponent(safeWs)}/${containerPort}`,
        });
      }
    }

    return mappings;
  }

  private async _probeOpenPorts(containerName: string, mappings: PortMapping[]): Promise<number[]> {
    if (mappings.length === 0) {
      return [];
    }

    /*
     * Inspect /proc/net/tcp & tcp6 inside the Linux container first so host-side
     * port forwarders (e.g. Windows Docker Desktop) do not cause false positives
     * before a process inside the container binds to the port in LISTEN (0A) state.
     */
    const procRes = await this._runner(
      ['exec', containerName, 'sh', '-c', 'cat /proc/net/tcp /proc/net/tcp6 2>/dev/null'],
      {
        timeoutMs: 3000,
      },
    );

    if (procRes.exitCode === 0) {
      const listeningPorts = new Set<number>();

      for (const rawLine of procRes.stdout.split(/\r?\n/)) {
        const line = rawLine.trim();

        if (!line || line.startsWith('sl')) {
          continue;
        }

        const parts = line.split(/\s+/);

        if (parts.length < 4 || parts[3]?.toUpperCase() !== '0A') {
          continue;
        }

        const localAddr = parts[1] || '';
        const colonIdx = localAddr.lastIndexOf(':');

        if (colonIdx === -1) {
          continue;
        }

        const parsedPort = Number.parseInt(localAddr.slice(colonIdx + 1), 16);

        if (Number.isInteger(parsedPort) && parsedPort > 0) {
          listeningPorts.add(parsedPort);
        }
      }

      return mappings.filter((m) => listeningPorts.has(m.containerPort)).map((m) => m.containerPort);
    }

    const results = await Promise.all(
      mappings.map(async (m) => ({
        containerPort: m.containerPort,
        isOpen: await probeLocalTcpPort(m.hostPort, 120),
      })),
    );

    return results.filter((r) => r.isOpen).map((r) => r.containerPort);
  }

  async refreshPorts(
    ownerKey: string,
    workspaceId: string,
    env?: RuntimeEnv,
  ): Promise<{
    ports: PortMapping[];
    openPorts: number[];
  }> {
    const key = this._key(ownerKey, workspaceId);

    let record = this._workspaces.get(key);

    if (!record) {
      record = await this.ensureWorkspaceContainer(ownerKey, workspaceId, env);
    }

    if (record.ports.length === 0) {
      record.ports = await this._readContainerPortMappings(record.containerName, record.workspaceId);
    }

    const nextOpen = await this._probeOpenPorts(record.containerName, record.ports);
    const prevOpen = new Set(record.openPorts);
    const nextSet = new Set(nextOpen);

    for (const m of record.ports) {
      if (nextSet.has(m.containerPort) && !prevOpen.has(m.containerPort)) {
        this.emit(`workspace:${key}`, {
          type: 'port',
          port: m.containerPort,
          action: 'open',
          url: m.previewUrl,
        });
      } else if (!nextSet.has(m.containerPort) && prevOpen.has(m.containerPort)) {
        this.emit(`workspace:${key}`, {
          type: 'port',
          port: m.containerPort,
          action: 'close',
          url: m.previewUrl,
        });
      }
    }

    record.openPorts = nextOpen;

    return { ports: record.ports, openPorts: nextOpen };
  }

  async resolvePreviewTargetHostPort(
    ownerKey: string,
    workspaceId: string,
    containerPort: number,
    env?: RuntimeEnv,
  ): Promise<number | null> {
    const record = await this.ensureWorkspaceContainer(ownerKey, workspaceId, env);
    record.lastActivityAt = Date.now();

    const found = record.ports.find((p) => p.containerPort === containerPort);

    if (found) {
      return found.hostPort;
    }

    record.ports = await this._readContainerPortMappings(record.containerName, record.workspaceId);

    return record.ports.find((p) => p.containerPort === containerPort)?.hostPort ?? null;
  }

  async stopWorkspaceContainer(ownerKey: string, workspaceId: string): Promise<void> {
    const key = this._key(ownerKey, workspaceId);
    const record = this._workspaces.get(key);
    const containerName = record?.containerName || buildContainerName(ownerKey, workspaceId);

    await this._runner(['stop', '-t', '2', containerName], { timeoutMs: 10_000 }).catch(() => undefined);

    if (record) {
      record.state = 'stopped';
      record.openPorts = [];
      this.emit(`workspace:${key}`, { type: 'container-status', state: 'stopped' });
    }
  }

  async removeWorkspaceContainer(ownerKey: string, workspaceId: string): Promise<void> {
    const key = this._key(ownerKey, workspaceId);
    const record = this._workspaces.get(key);
    const containerName = record?.containerName || buildContainerName(ownerKey, workspaceId);

    const watcher = this._watchers.get(key);

    if (watcher) {
      watcher.close();
      this._watchers.delete(key);
    }

    await this._runner(['rm', '-f', containerName], { timeoutMs: 10_000 }).catch(() => undefined);
    this._workspaces.delete(key);
  }

  touchWorkspace(ownerKey: string, workspaceId: string): void {
    const rec = this._workspaces.get(this._key(ownerKey, workspaceId));

    if (rec) {
      rec.lastActivityAt = Date.now();
    }
  }

  private _ensureHostWatcher(record: WorkspaceRuntimeRecord): void {
    const key = this._key(record.ownerKey, record.workspaceId);

    if (this._watchers.has(key) || process.env.VITEST) {
      return;
    }

    try {
      const watcher = watch(record.hostDir, { recursive: true }, (_eventType, filename) => {
        if (!filename) {
          return;
        }

        const posixRel = filename.replace(/\\/g, '/');

        if (posixRel.split('/').some((seg) => IGNORED_WATCH_DIRS.has(seg))) {
          return;
        }

        record.lastActivityAt = Date.now();

        const fullPath = path.join(record.hostDir, posixRel);
        const containerPath = `${CONTAINER_WORKDIR}/${posixRel}`;

        void fs
          .stat(fullPath)
          .then((stat) => {
            this.emit(`workspace:${key}`, {
              type: 'fs-change',
              fsType: stat.isDirectory() ? 'add_dir' : 'change',
              path: containerPath,
            });
          })
          .catch((err: unknown) => {
            if ((err as { code?: string })?.code === 'ENOENT') {
              this.emit(`workspace:${key}`, {
                type: 'fs-change',
                fsType: 'remove_file',
                path: containerPath,
              });
            }
          });
      });

      this._watchers.set(key, watcher);
    } catch (error) {
      logger.warn('Host recursive watcher unavailable for workspace:', error);
    }
  }

  subscribe(ownerKey: string, workspaceId: string, listener: (event: any) => void): () => void {
    const channel = `workspace:${this._key(ownerKey, workspaceId)}`;
    this.on(channel, listener);

    return () => {
      this.off(channel, listener);
    };
  }

  // ==================== File System Bridge ====================

  async ensureWorkspaceDir(ownerKey: string, workspaceId: string, env?: RuntimeEnv): Promise<string> {
    const hostDir = getWorkspaceHostDir(ownerKey, workspaceId, env);
    await fs.mkdir(hostDir, { recursive: true });
    this.touchWorkspace(ownerKey, workspaceId);

    return hostDir;
  }

  async fsMkdir(
    ownerKey: string,
    workspaceId: string,
    targetPath: string,
    recursive = true,
    env?: RuntimeEnv,
  ): Promise<void> {
    const root = await this.ensureWorkspaceDir(ownerKey, workspaceId, env);
    const resolved = resolveSafeWorkspacePath(root, targetPath);

    await fs.mkdir(resolved.hostPath, { recursive });
  }

  async fsWriteFile(
    ownerKey: string,
    workspaceId: string,
    targetPath: string,
    contentBase64OrUtf8: string,
    isBase64 = false,
    env?: RuntimeEnv,
  ): Promise<void> {
    const root = await this.ensureWorkspaceDir(ownerKey, workspaceId, env);
    const resolved = resolveSafeWorkspacePath(root, targetPath);
    const config = getDockerRuntimeConfig(env);
    const buffer = Buffer.from(contentBase64OrUtf8, isBase64 ? 'base64' : 'utf8');

    const maxBytes = config.maxDiskMb * 1024 * 1024;

    let existingSize = 0;

    try {
      const existingStat = await fs.stat(resolved.hostPath);

      if (existingStat.isFile()) {
        existingSize = existingStat.size;
      }
    } catch {
      /* new file */
    }

    const currentSize = await computeDirectorySizeBytes(root, maxBytes + 1 + existingSize);

    if (currentSize - existingSize + buffer.byteLength > maxBytes) {
      throw new Error(`حجم فضای پروژه از سقف مجاز (${config.maxDiskMb} مگابایت) فراتر رفته است.`);
    }

    await fs.mkdir(path.dirname(resolved.hostPath), { recursive: true });
    await fs.writeFile(resolved.hostPath, buffer);
  }

  async fsReadFile(
    ownerKey: string,
    workspaceId: string,
    targetPath: string,
    env?: RuntimeEnv,
  ): Promise<{ contentBase64: string; size: number }> {
    const root = await this.ensureWorkspaceDir(ownerKey, workspaceId, env);
    const resolved = resolveSafeWorkspacePath(root, targetPath);
    const bytes = await fs.readFile(resolved.hostPath);

    return {
      contentBase64: Buffer.from(bytes).toString('base64'),
      size: bytes.byteLength,
    };
  }

  async fsReaddir(
    ownerKey: string,
    workspaceId: string,
    targetPath: string,
    env?: RuntimeEnv,
  ): Promise<Array<{ name: string; isDirectory: boolean; isFile: boolean }>> {
    const root = await this.ensureWorkspaceDir(ownerKey, workspaceId, env);
    const resolved = resolveSafeWorkspacePath(root, targetPath);
    const entries = await fs.readdir(resolved.hostPath, { withFileTypes: true });

    return entries.map((e) => ({
      name: e.name,
      isDirectory: e.isDirectory(),
      isFile: e.isFile(),
    }));
  }

  async fsRm(
    ownerKey: string,
    workspaceId: string,
    targetPath: string,
    options?: { recursive?: boolean; force?: boolean },
    env?: RuntimeEnv,
  ): Promise<void> {
    const root = await this.ensureWorkspaceDir(ownerKey, workspaceId, env);
    const resolved = resolveSafeWorkspacePath(root, targetPath);

    if (resolved.hostPath === path.resolve(root)) {
      throw new Error('حذف پوشه ریشه پروژه مجاز نیست.');
    }

    await fs.rm(resolved.hostPath, {
      recursive: Boolean(options?.recursive),
      force: Boolean(options?.force),
    });
  }

  async searchWorkspace(
    ownerKey: string,
    workspaceId: string,
    input: { query: string; path?: string; maxResults?: number; caseSensitive?: boolean },
    env?: RuntimeEnv,
  ): Promise<Array<{ file: string; line: number; column: number; text: string }>> {
    const root = await this.ensureWorkspaceDir(ownerKey, workspaceId, env);
    const resolved = resolveSafeWorkspacePath(root, input.path || '');
    const maxResults = Math.min(200, Math.max(1, input.maxResults || 50));

    // Fast path: use ripgrep inside running sandbox container if available
    const tracked = this._workspaces.get(this._key(ownerKey, workspaceId));

    if (tracked && tracked.state === 'running') {
      try {
        const rgArgs = [
          'exec',
          tracked.containerName,
          'rg',
          '--line-number',
          '--column',
          '--no-heading',
          '--max-count',
          String(maxResults),
          ...(input.caseSensitive ? [] : ['-i']),
          '--fixed-strings',
          input.query,
          resolved.containerPath,
        ];

        const rgOut = await this._runner(rgArgs, { timeoutMs: 6000 });

        if (rgOut.exitCode === 0 || rgOut.exitCode === 1) {
          const matches: Array<{ file: string; line: number; column: number; text: string }> = [];

          for (const line of rgOut.stdout.split(/\r?\n/)) {
            if (!line) {
              continue;
            }

            const m = line.match(/^([^:]+):(\d+):(\d+):(.*)$/);

            if (m) {
              matches.push({
                file: m[1],
                line: Number(m[2]),
                column: Number(m[3]),
                text: m[4].slice(0, 300),
              });
            }

            if (matches.length >= maxResults) {
              break;
            }
          }

          return matches;
        }
      } catch {
        /* fallback cleanly to Node search below */
      }
    }

    // Fallback: bounded recursive Node text search on host workspace volume
    const matches: Array<{ file: string; line: number; column: number; text: string }> = [];
    const needle = input.caseSensitive ? input.query : input.query.toLowerCase();

    const walk = async (dir: string): Promise<void> => {
      if (matches.length >= maxResults) {
        return;
      }

      let entries;

      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (matches.length >= maxResults) {
          break;
        }

        if (entry.isSymbolicLink() || IGNORED_WATCH_DIRS.has(entry.name)) {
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

          const raw = await fs.readFile(full);

          if (raw.includes(0)) {
            continue;
          }

          const text = Buffer.from(raw).toString('utf8');
          const lines = text.split(/\r?\n/);

          for (let i = 0; i < lines.length; i++) {
            const lineText = lines[i];
            const hay = input.caseSensitive ? lineText : lineText.toLowerCase();
            const col = hay.indexOf(needle);

            if (col !== -1) {
              const rel = path.relative(root, full).replace(/\\/g, '/');
              matches.push({
                file: `${CONTAINER_WORKDIR}/${rel}`,
                line: i + 1,
                column: col + 1,
                text: lineText.slice(0, 300),
              });

              if (matches.length >= maxResults) {
                break;
              }
            }
          }
        } catch {
          /* skip unreadable file */
        }
      }
    };

    const targetStat = await fs.stat(resolved.hostPath).catch(() => null);

    if (targetStat?.isDirectory()) {
      await walk(resolved.hostPath);
    } else if (targetStat?.isFile()) {
      await walk(path.dirname(resolved.hostPath));
    }

    return matches;
  }

  // ==================== Command & Interactive Shell Spawn ====================

  async spawnExecInContainer(input: {
    ownerKey: string;
    workspaceId: string;
    command: string;
    args?: string[];
    cwd?: string;
    envVars?: Record<string, string | number | boolean>;
    env?: RuntimeEnv;
  }): Promise<ChildProcess> {
    const record = await this.ensureWorkspaceContainer(input.ownerKey, input.workspaceId, input.env);
    record.lastActivityAt = Date.now();
    await reconcileHostNodeModulesForLinux(record.hostDir);

    const resolvedCwd = input.cwd
      ? resolveSafeWorkspacePath(record.hostDir, input.cwd).containerPath
      : CONTAINER_WORKDIR;

    const dockerArgs = ['exec', '-i', '-w', resolvedCwd];
    const dotEnvMap: Record<string, string> = {};

    // Load project workspace .env variables safely into container exec without leaking host env
    try {
      const envRaw = await fs.readFile(path.join(record.hostDir, '.env'), 'utf8');

      for (const rawLine of envRaw.split(/\r?\n/)) {
        const line = rawLine.trim();

        if (!line || line.startsWith('#')) {
          continue;
        }

        const eqIdx = line.indexOf('=');

        if (eqIdx <= 0) {
          continue;
        }

        const key = line.slice(0, eqIdx).trim();

        let val = line.slice(eqIdx + 1).trim();

        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }

        if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) {
          dotEnvMap[key] = val;
        }
      }
    } catch {
      /* .env may not exist yet */
    }

    const mergedSafeEnv = filterSafeContainerEnv({
      ...dotEnvMap,
      ...(input.envVars ?? {}),
    });

    for (const [k, v] of Object.entries(mergedSafeEnv)) {
      dockerArgs.push('-e', `${k}=${v}`);
    }

    dockerArgs.push(record.containerName, input.command, ...(input.args ?? []));

    return spawn('docker', dockerArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
  }
}

export const dockerOrchestrator = new DockerWorkspaceOrchestrator();
