import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';

const RUN_LIVE_DOCKER = process.env.CODEART_TEST_DOCKER_LIVE === '1';

describe.skipIf(!RUN_LIVE_DOCKER)('Phase 3 Live Docker Sandbox Integration', () => {
  let workspacesDir: string;

  const ownerKey = `live-owner-${Date.now()}`;
  const workspaceId = 'ws-live-1';

  const env = () => ({
    CODEART_RUNTIME_BACKEND: 'docker',
    CODEART_SANDBOX_IMAGE: 'node:22-alpine',
    CODEART_WORKSPACES_DIR: workspacesDir,
    CODEART_SANDBOX_CPU_LIMIT: '0.5',
    CODEART_SANDBOX_MEMORY_LIMIT: '512m',
    CODEART_SANDBOX_PIDS_LIMIT: '64',
    CODEART_MAX_WORKSPACE_MB: '32',
  });

  beforeAll(() => {
    workspacesDir = mkdtempSync(path.join(os.tmpdir(), 'codeart-docker-live-'));
  });

  afterAll(async () => {
    await dockerOrchestrator.removeWorkspaceContainer(ownerKey, workspaceId).catch(() => undefined);
    rmSync(workspacesDir, { recursive: true, force: true });
  });

  it('provisions an isolated container, reads/writes/searches files, executes server & discovers live preview port', async () => {
    const cfgEnv = env();
    const daemonOk = await dockerOrchestrator.isDockerDaemonAvailable();
    expect(daemonOk).toBe(true);

    const record = await dockerOrchestrator.ensureWorkspaceContainer(ownerKey, workspaceId, cfgEnv);
    expect(record.state).toBe('running');
    expect(record.ports.some((p) => p.containerPort === 5173)).toBe(true);

    await dockerOrchestrator.fsWriteFile(
      ownerKey,
      workspaceId,
      'server.mjs',
      `import http from 'node:http';
const s = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<html><body><h1>Hello Docker Sandbox فارسی</h1></body></html>');
});
s.listen(5173, '0.0.0.0', () => console.log('Ready on http://localhost:5173'));`,
      false,
      cfgEnv,
    );

    const readBack = await dockerOrchestrator.fsReadFile(ownerKey, workspaceId, '/home/project/server.mjs', cfgEnv);
    expect(Buffer.from(readBack.contentBase64, 'base64').toString('utf8')).toContain('Hello Docker Sandbox فارسی');

    const entries = await dockerOrchestrator.fsReaddir(ownerKey, workspaceId, '', cfgEnv);
    expect(entries.some((e) => e.name === 'server.mjs' && e.isFile)).toBe(true);

    const searchMatches = await dockerOrchestrator.searchWorkspace(
      ownerKey,
      workspaceId,
      { query: 'Hello Docker Sandbox' },
      cfgEnv,
    );
    expect(searchMatches.length).toBeGreaterThanOrEqual(1);
    expect(searchMatches[0].file).toContain('server.mjs');

    // Start Node server inside container and verify live loopback port probe + HTTP response
    const child = await dockerOrchestrator.spawnExecInContainer({
      ownerKey,
      workspaceId,
      command: 'node',
      args: ['/home/project/server.mjs'],
      env: cfgEnv,
    });

    try {
      let hostPort: number | null = null;

      for (let i = 0; i < 20; i++) {
        const refreshed = await dockerOrchestrator.refreshPorts(ownerKey, workspaceId, cfgEnv);

        if (refreshed.openPorts.includes(5173)) {
          hostPort = refreshed.ports.find((p) => p.containerPort === 5173)?.hostPort ?? null;
          break;
        }

        await new Promise((r) => setTimeout(r, 250));
      }

      expect(hostPort).not.toBeNull();

      const resp = await fetch(`http://127.0.0.1:${hostPort}/`);
      expect(resp.status).toBe(200);

      const html = await resp.text();
      expect(html).toContain('Hello Docker Sandbox فارسی');
    } finally {
      child.kill('SIGTERM');
    }

    // Stop & clean up container while preserving host workspace files
    await dockerOrchestrator.stopWorkspaceContainer(ownerKey, workspaceId);
    expect(dockerOrchestrator.getTrackedWorkspace(ownerKey, workspaceId)?.state).toBe('stopped');
  }, 60_000);
});
