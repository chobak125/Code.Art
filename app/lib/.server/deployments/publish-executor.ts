import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { resolveRuntimeEnvVar } from '~/lib/.server/runtime/workspace-paths';

export interface PublishCommandResult {
  exitCode: number;
  log: string;
}

export interface PublishBuildExecutor {
  run(snapshotDir: string, command: string[], timeoutMs: number, env?: RuntimeEnv): Promise<PublishCommandResult>;
}

export function buildIsolatedPublishDockerArgs(snapshotDir: string, command: string[], env?: RuntimeEnv): string[] {
  const image = resolveRuntimeEnvVar('CODEART_SANDBOX_IMAGE', env)?.trim() || 'codeart-sandbox:latest';
  const cpus = resolveRuntimeEnvVar('CODEART_SANDBOX_CPU_LIMIT', env)?.trim() || '1.0';
  const memory = resolveRuntimeEnvVar('CODEART_SANDBOX_MEMORY_LIMIT', env)?.trim() || '1024m';
  const pids = resolveRuntimeEnvVar('CODEART_SANDBOX_PIDS_LIMIT', env)?.trim() || '128';
  const network = resolveRuntimeEnvVar('CODEART_PUBLISH_BUILD_NETWORK', env)?.trim() || 'bridge';
  const mountSource = path.resolve(snapshotDir);

  return [
    'run',
    '--rm',
    '--init',
    '--cpus',
    cpus,
    '--memory',
    memory,
    '--memory-swap',
    memory,
    '--pids-limit',
    pids,
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges:true',
    '--network',
    network,
    '--user',
    '1000:1000',
    '--workdir',
    '/workspace',
    '--env',
    'CI=true',
    '--env',
    'HOME=/tmp',
    '--env',
    'NODE_ENV=production',
    '--mount',
    `type=bind,source=${mountSource},target=/workspace`,
    image,
    ...command,
  ];
}

export class DockerPublishBuildExecutor implements PublishBuildExecutor {
  run(snapshotDir: string, command: string[], timeoutMs: number, env?: RuntimeEnv): Promise<PublishCommandResult> {
    return new Promise((resolve) => {
      const args = buildIsolatedPublishDockerArgs(snapshotDir, command, env);
      const containerName = `codeart-publish-${randomUUID()}`;
      args.splice(1, 0, '--name', containerName);

      const child = spawn('docker', args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: process.env,
      });

      let log = '';
      let settled = false;
      let timingOut = false;

      const append = (chunk: Buffer | string) => {
        log += chunk.toString();

        if (log.length > 24_000) {
          log = log.slice(-24_000);
        }
      };
      child.stdout?.on('data', append);
      child.stderr?.on('data', append);

      const finish = (result: PublishCommandResult) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      const removeContainer = () =>
        new Promise<void>((done) => {
          const cleanup = spawn('docker', ['rm', '-f', containerName], {
            stdio: 'ignore',
            windowsHide: true,
            env: process.env,
          });
          cleanup.on('close', () => done());
          cleanup.on('error', () => done());
        });
      const timer = setTimeout(() => {
        timingOut = true;

        try {
          child.kill('SIGKILL');
        } catch {
          // Process may already have exited.
        }
        void removeContainer().finally(() =>
          finish({ exitCode: 124, log: `${log}\n[Timeout after ${Math.round(timeoutMs / 1000)}s]` }),
        );
      }, timeoutMs);

      child.on('close', (code) => {
        if (!timingOut) {
          finish({ exitCode: code ?? 1, log });
        }
      });
      child.on('error', (error) => {
        if (timingOut) {
          return;
        }

        void removeContainer().finally(() => finish({ exitCode: 1, log: `${log}\n${error.message}` }));
      });
    });
  }
}
