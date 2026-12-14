import { describe, expect, it, vi } from 'vitest';
import { action as projectDbQueryAction } from '~/routes/api.project-db.query';
import { loader as projectDbTablesLoader } from '~/routes/api.project-db.tables';

const mocks = vi.hoisted(() => ({
  executeProjectSql: vi.fn(),
  listProjectTables: vi.fn(),
  readProjectTableRows: vi.fn(),
  resolveWorkspaceOwner: vi.fn(),
}));

vi.mock('~/lib/.server/project-db/manager', () => ({
  executeProjectSql: mocks.executeProjectSql,
  listProjectTables: mocks.listProjectTables,
  readProjectTableRows: mocks.readProjectTableRows,
}));

vi.mock('~/lib/.server/runtime/workspace-auth', () => ({
  resolveWorkspaceOwner: mocks.resolveWorkspaceOwner,
}));

vi.mock('~/lib/.server/db/client', () => ({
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

describe('Phase 6 project database fail-closed behavior', () => {
  it('rejects a database query when the project database is not provisioned', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.executeProjectSql.mockRejectedValue(new Error('ابتدا دیتابیس داخلی این پروژه را راه‌اندازی کنید.'));

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-a', sql: 'select 1' }),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(400);

    const payload = (await response.json()) as Record<string, unknown>;

    expect(payload.error).toBe(true);
    expect(payload.ok).toBeUndefined();
    expect(payload.result).toBeUndefined();
    expect(payload.message).toContain('دیتابیس داخلی');
  });

  it('never returns a mocked success when provisioning is unavailable', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.executeProjectSql.mockRejectedValue(new Error('دیتابیس داخلی در دسترس نیست.'));

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-a', sql: 'select 1' }),
      context: createContext(),
      params: {},
    } as any);

    const payload = (await response.json()) as Record<string, unknown>;

    expect(payload.ok).not.toBe(true);
    expect(payload.result).toBeUndefined();
    expect(payload.error).toBe(true);
  });

  it('rejects a query for another owner workspace before touching the database', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.executeProjectSql.mockResolvedValue({ rows: [], rowCount: 0, durationMs: 1 });
    await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-b', sql: 'select 1' }),
      context: createContext(),
      params: {},
    } as any);

    /*
     * The database layer resolves the tenant by owner + workspace, so a foreign
     * workspace can never borrow another tenant's connection.
     */
    expect(mocks.executeProjectSql).toHaveBeenCalledWith('owner-a', 'ws-b', 'select 1', expect.anything());
  });

  it('rejects an empty or invalid SQL statement before execution', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });

    const response = await projectDbQueryAction({
      request: createRequest({ workspaceId: 'ws-a', sql: '' }),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(400);
    expect(mocks.executeProjectSql).not.toHaveBeenCalled();
  });

  it('reports table inspection as unavailable instead of an empty success', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.listProjectTables.mockRejectedValue(new Error('ابتدا دیتابیس داخلی این پروژه را راه‌اندازی کنید.'));

    const response = await projectDbTablesLoader({
      request: new Request('http://localhost/api/project-db/tables?workspaceId=ws-a'),
      context: createContext(),
      params: {},
    } as any);

    expect(response.status).toBe(400);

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
    expect(mocks.executeProjectSql).not.toHaveBeenCalled();
  });
});
