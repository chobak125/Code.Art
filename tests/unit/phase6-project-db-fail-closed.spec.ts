import { describe, expect, it, vi } from 'vitest';
import { action as projectDbQueryAction } from '~/routes/api.project-db.query';
import { loader as projectDbTablesLoader } from '~/routes/api.project-db.tables';

const mocks = vi.hoisted(() => ({
  executeInstanceSql: vi.fn(),
  listInstanceTables: vi.fn(),
  readInstanceTableRows: vi.fn(),
  resolveScopedInstance: vi.fn(),
  resolveWorkspaceOwner: vi.fn(),
}));

vi.mock('~/lib/.server/runtime/project-db-tenant', () => ({
  resolveScopedInstance: mocks.resolveScopedInstance,
  executeInstanceSql: mocks.executeInstanceSql,
  listInstanceTables: mocks.listInstanceTables,
  readInstanceTableRows: mocks.readInstanceTableRows,
}));

vi.mock('~/lib/.server/runtime/workspace-auth', () => ({
  resolveWorkspaceOwner: mocks.resolveWorkspaceOwner,
}));

vi.mock('~/lib/.server/db/client', () => ({
  ensureDatabaseReady: async () => ({ query: async () => ({ rows: [], rowCount: 0 }) }),
  isDatabaseConfigured: () => true,
}));

function createContext() {
  return { cloudflare: { env: {} } } as any;
}

function createRequest(body: unknown) {
  return new Request('http://localhost/api/project-db/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function readyInstance(ownerKey: string, projectId: string) {
  return {
    id: `pdb-${ownerKey}-${projectId}`,
    ownerKey,
    projectId,
    dbName: 'ca_app_test',
    dbUser: 'ca_user_test',
    dbSchema: 'app_test',
    engineVersion: 'codeart-internal-pg@1',
    contractVersion: 1,
    status: 'ready',
    quota: {
      maxTables: 64,
      maxRows: 100_000,
      maxStorageMb: 256,
      maxMigrations: 200,
      usedStorageMb: 0,
      usedMigrations: 0,
    },
    migrationState: {},
    lastError: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    readyAt: new Date(0).toISOString(),
    suspendedAt: null,
    destroyedAt: null,
  };
}

describe('Phase 6 project database fail-closed behavior', () => {
  it('rejects a database query when the project database is not provisioned', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.resolveScopedInstance.mockResolvedValue(null);

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-a', sql: 'select 1' }),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(404);

    const payload = (await response.json()) as Record<string, unknown>;

    expect(payload.error).toBe(true);
    expect(payload.ok).toBeUndefined();
    expect(payload.result).toBeUndefined();
    expect(payload.message).toContain('دیتابیس داخلی');
    expect(mocks.executeInstanceSql).not.toHaveBeenCalled();
  });

  it('never returns a mocked success when provisioning is unavailable', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.resolveScopedInstance.mockResolvedValue(readyInstance('owner-a', 'ws-a'));
    mocks.executeInstanceSql.mockRejectedValue(
      Object.assign(new Error('دیتابیس داخلی در دسترس نیست.'), { code: 'database_unavailable' }),
    );

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-a', sql: 'select 1' }),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(503);

    const payload = (await response.json()) as Record<string, unknown>;

    expect(payload.ok).not.toBe(true);
    expect(payload.result).toBeUndefined();
    expect(payload.error).toBe(true);
  });

  it('rejects a query for another owner workspace before touching the database', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.resolveScopedInstance.mockResolvedValue(null);
    mocks.executeInstanceSql.mockResolvedValue({ rows: [], rowCount: 0, durationMs: 1 });

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-b', sql: 'select 1' }),
      context: createContext(),
      params: {},
    } as any);

    /*
     * The instance lookup is scoped by owner + project inside the query
     * itself, so a foreign workspace resolves to `null` and the SQL is never
     * executed against another tenant's database.
     */
    expect(mocks.resolveScopedInstance).toHaveBeenCalledWith(
      expect.objectContaining({ ownerKey: 'owner-a', projectId: 'ws-b' }),
    );
    expect(mocks.executeInstanceSql).not.toHaveBeenCalled();
    expect(response.status).toBe(404);
  });

  it('rejects an empty or invalid SQL statement before execution', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-a', sql: '' }),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(400);
    expect(mocks.executeInstanceSql).not.toHaveBeenCalled();
  });

  it('reports table inspection as unavailable instead of an empty success', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.resolveScopedInstance.mockResolvedValue(null);

    const response = await projectDbTablesLoader({
      request: new Request('http://localhost/api/project-db/tables?workspaceId=ws-a'),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(404);

    const payload = (await response.json()) as Record<string, unknown>;

    expect(payload.error).toBe(true);
    expect(payload.tables).toBeUndefined();
  });

  it('blocks an unauthenticated database request', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue(
      new Response(JSON.stringify({ error: true, message: 'unauthorized' }), { status: 401 }),
    );

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-a', sql: 'select 1' }),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(401);
    expect(mocks.executeInstanceSql).not.toHaveBeenCalled();
  });
});
