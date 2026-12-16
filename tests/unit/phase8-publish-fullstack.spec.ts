import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbBackend, setDbBackendForTesting } from '~/lib/.server/db/client';
import type { DbBackend, DbQueryResult } from '~/lib/.server/db/types';

const mocks = vi.hoisted(() => ({
  instance: null as Record<string, unknown> | null,
  runtimeToken: 'runtime-token-canary',
  queries: [] as string[],
}));

vi.mock('~/lib/.server/runtime/project-db-tenant', () => ({
  executeInstanceSql: async () => ({ rows: [], rowCount: 0, fields: [] }),
  ProjectSqlError: class ProjectSqlError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

vi.mock('~/lib/.server/runtime/project-db-provisioning', () => ({
  buildInstanceRuntimeDsn: async () => 'postgres://tenant_user:tenant_pass@127.0.0.1:5432/ca_app_test',
}));

vi.mock('~/lib/.server/runtime/project-db-registry', () => ({
  ProjectDatabaseRegistry: class ProjectDatabaseRegistry {
    async findByProject() {
      return mocks.instance;
    }

    async readSecrets() {
      return { dbPassword: 'tenant_pass', runtimeToken: mocks.runtimeToken };
    }
  },
}));

import { PUBLISH_DATABASE_REFERENCE_FILE } from '~/lib/.server/deployments/publish-database';
import { publishWorkspaceApp } from '~/lib/.server/deployments/publish-manager';

function createStubBackend(): DbBackend {
  const query = async <T = Record<string, unknown>>(text: string): Promise<DbQueryResult<T>> => {
    mocks.queries.push(text);

    return { rows: [], rowCount: 0, fields: [] } as DbQueryResult<T>;
  };

  return {
    query,
    withTransaction: async <T>(fn: (tx: DbBackend) => Promise<T>) => fn(createStubBackend()),
    close: async () => undefined,
  } as unknown as DbBackend;
}

describe('Phase 8: full-stack publish bound to the project database', () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    mocks.queries = [];
    mocks.instance = {
      id: 'inst-phase8',
      ownerKey: 'owner-phase8',
      projectId: 'ws-phase8',
      dbName: 'ca_app_phase8',
      dbUser: 'ca_user_phase8',
      dbSchema: 'app_phase8',
      engineVersion: '16',
      contractVersion: 1,
      status: 'ready',
      quota: {},
      migrationState: {},
      lastError: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      readyAt: new Date().toISOString(),
      suspendedAt: null,
      destroyedAt: null,
    };
    setDbBackendForTesting(createStubBackend());
  });

  afterEach(async () => {
    await resetDbBackend();
    mocks.instance = null;

    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('publishes a full-stack release into its own runtime and binds it to the project database', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-phase8-fullstack-'));
    tempDirs.push(tmp);

    const publishRoot = path.join(tmp, 'published');

    const env = {
      CODEART_PUBLISH_ROOT: publishRoot,
      CODEART_PUBLISH_DOMAIN: 'apps.test',
      CODEART_WORKSPACES_DIR: path.join(tmp, 'workspaces'),
    };

    const started: Array<{ slug: string; port: number; entry: string; runtimeEnv: Record<string, string> }> = [];
    const stopped: number[] = [];

    const launcher = {
      async start(input: { slug: string; port: number; entry: string; runtimeEnv: Record<string, string> }) {
        started.push({
          slug: input.slug,
          port: input.port,
          entry: input.entry,
          runtimeEnv: input.runtimeEnv,
        });

        return { pid: 4242, port: input.port };
      },
      async stop(input: { pid: number }) {
        stopped.push(input.pid);
      },
    };

    const deployed = await publishWorkspaceApp({
      ownerKey: 'owner-phase8',
      workspaceId: 'ws-phase8',
      requestedSlug: 'phase8-app',
      deployMode: 'fullstack',
      filesSnapshot: [
        { relativePath: 'index.html', content: '<html><body>phase8</body></html>' },
        { relativePath: 'server/index.js', content: 'console.log("server")' },
      ],
      env,
      runtimeLauncher: launcher,
    });

    expect(deployed.deployMode).toBe('fullstack');
    expect(deployed.databaseInstanceId).toBe('inst-phase8');
    expect(deployed.healthStatus).toBe('healthy');
    expect(deployed.runtimePort).toBeGreaterThan(0);

    expect(started).toHaveLength(1);
    expect(started[0].slug).toBe('phase8-app');
    expect(started[0].entry).toContain('server');

    // The runtime environment carries the credential; the published artifact does not.
    expect(started[0].runtimeEnv.DATABASE_URL).toContain('ca_app_test');
    expect(started[0].runtimeEnv.CODEART_DB_PROJECT_TOKEN).toBe('runtime-token-canary');

    const publishedFiles = await fs.readdir(path.join(publishRoot, 'phase8-app'));
    expect(publishedFiles).toContain('index.html');
    expect(publishedFiles).not.toContain(PUBLISH_DATABASE_REFERENCE_FILE);

    const runtimeEnvRaw = await fs.readFile(path.join(publishRoot, '_runtime', 'phase8-app', 'runtime.env'), 'utf8');
    expect(runtimeEnvRaw).toContain('CODEART_DB_PROJECT_TOKEN=runtime-token-canary');

    const descriptor = JSON.parse(
      await fs.readFile(path.join(publishRoot, '_runtime', 'phase8-app', 'descriptor.json'), 'utf8'),
    ) as Record<string, unknown>;

    expect(descriptor.instanceId).toBe('inst-phase8');
    expect(descriptor.status).toBe('running');
    expect(descriptor.port).toBe(deployed.runtimePort);
    expect(JSON.stringify(descriptor)).not.toContain('runtime-token-canary');
  });

  it('blocks the release when the project has no isolated database', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-phase8-nodb-'));
    tempDirs.push(tmp);

    const publishRoot = path.join(tmp, 'published');
    mocks.instance = null;

    await expect(
      publishWorkspaceApp({
        ownerKey: 'owner-phase8',
        workspaceId: 'ws-phase8',
        requestedSlug: 'phase8-nodb',
        deployMode: 'fullstack',
        filesSnapshot: [{ relativePath: 'index.html', content: '<html></html>' }],
        env: {
          CODEART_PUBLISH_ROOT: publishRoot,
          CODEART_PUBLISH_DOMAIN: 'apps.test',
          CODEART_WORKSPACES_DIR: path.join(tmp, 'workspaces'),
        },
        runtimeLauncher: {
          async start() {
            return { pid: 1, port: 1 };
          },
          async stop() {
            /* nothing to stop */
          },
        },
      }),
    ).rejects.toThrow(/دیتابیس داخلی اختصاصی ندارد/);

    await expect(fs.access(path.join(publishRoot, 'phase8-nodb'))).rejects.toThrow();
  });

  it('keeps the static contract free of any database binding', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-phase8-static-'));
    tempDirs.push(tmp);

    const publishRoot = path.join(tmp, 'published');

    const deployed = await publishWorkspaceApp({
      ownerKey: 'owner-phase8',
      workspaceId: 'ws-phase8',
      requestedSlug: 'phase8-static',
      deployMode: 'static',
      filesSnapshot: [{ relativePath: 'index.html', content: '<html>static</html>' }],
      env: {
        CODEART_PUBLISH_ROOT: publishRoot,
        CODEART_PUBLISH_DOMAIN: 'apps.test',
        CODEART_WORKSPACES_DIR: path.join(tmp, 'workspaces'),
      },
    });

    expect(deployed.deployMode).toBe('static');
    expect(deployed.databaseInstanceId ?? null).toBeNull();
    expect(deployed.runtimePort ?? null).toBeNull();
    expect(deployed.healthStatus).toBe('pending');

    await expect(fs.access(path.join(publishRoot, '_runtime', 'phase8-static'))).rejects.toThrow();
  });
});
