import { describe, expect, it, vi } from 'vitest';
import type { ProjectDatabaseInstance, ProjectDatabaseStatus } from '~/lib/.server/runtime/project-db-registry';
import { action as projectDbAction } from '~/routes/api.project-db';
import { action as projectDbRestAction } from '~/routes/api.project-db.rest';

/**
 * Phase 7 — authorization of the project database control surface.
 *
 * The acceptance criterion is: two users and two projects with valid
 * credentials cannot reach another instance. These checks exercise that at the
 * route boundary, where a browser request actually arrives.
 */

const mocks = vi.hoisted(() => ({
  findScoped: vi.fn(),
  findByProject: vi.fn(),
  findByInstanceId: vi.fn(),
  verifyRuntimeToken: vi.fn(),
  executeInstanceRestOperation: vi.fn(),
  resolveWorkspaceOwner: vi.fn(),
  provisionProjectDatabase: vi.fn(),
  suspendProjectDatabase: vi.fn(),
  resumeProjectDatabase: vi.fn(),
  destroyProjectDatabase: vi.fn(),
  syncDatabaseEnvToWorkspace: vi.fn(),
}));

vi.mock('~/lib/.server/runtime/project-db-registry', () => ({
  ProjectDatabaseRegistry: class {
    findScoped = mocks.findScoped;
    findByProject = mocks.findByProject;
    findByInstanceId = mocks.findByInstanceId;
    verifyRuntimeToken = mocks.verifyRuntimeToken;
  },
  toPublicView: (instance: ProjectDatabaseInstance) => ({
    instanceId: instance.id,
    projectId: instance.projectId,
    status: instance.status,
    quota: instance.quota,
    maskedDsn: 'postgresql://ca_user_test:***@localhost/ca_app_test',
  }),
}));

vi.mock('~/lib/.server/runtime/project-db-tenant', () => ({
  executeInstanceRestOperation: mocks.executeInstanceRestOperation,
}));

vi.mock('~/lib/.server/runtime/workspace-auth', () => ({
  resolveWorkspaceOwner: mocks.resolveWorkspaceOwner,
}));

vi.mock('~/lib/.server/runtime/project-db-provisioning', () => ({
  provisionProjectDatabase: mocks.provisionProjectDatabase,
  suspendProjectDatabase: mocks.suspendProjectDatabase,
  resumeProjectDatabase: mocks.resumeProjectDatabase,
  destroyProjectDatabase: mocks.destroyProjectDatabase,
  syncDatabaseEnvToWorkspace: mocks.syncDatabaseEnvToWorkspace,
}));

vi.mock('~/lib/.server/db/client', () => ({
  ensureDatabaseReady: async () => ({ query: async () => ({ rows: [], rowCount: 0 }) }),
  isDatabaseConfigured: () => true,
}));

vi.mock('~/lib/.server/runtime/project-db-secret-vault', () => ({
  isSecretVaultConfigured: () => true,
}));

function createContext() {
  return { cloudflare: { env: {} } } as never;
}

function createRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/project-db/rest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

const INSTANCE_ID = '11111111-1111-4111-8111-111111111111';

function instance(
  ownerKey: string,
  projectId: string,
  id: string,
  status: ProjectDatabaseStatus = 'ready',
): ProjectDatabaseInstance {
  return {
    id,
    ownerKey,
    projectId,
    dbName: 'ca_app_test',
    dbUser: 'ca_user_test',
    dbSchema: 'app_test',
    engineVersion: 'codeart-internal-pg@1',
    contractVersion: 1,
    status,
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

describe('Phase 7 project database route authorization', () => {
  it('never lets a foreign owner address another project instance', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-b', userId: 'user-b' });
    mocks.findScoped.mockResolvedValue(null);

    const response = await projectDbRestAction({
      request: createRequest({
        projectId: INSTANCE_ID,
        workspaceId: 'ws-a',
        table: 'users',
        operation: 'select',
      }),
      context: createContext(),
      params: {},
    } as never);

    expect(response.status).toBe(404);
    expect(mocks.executeInstanceRestOperation).not.toHaveBeenCalled();
  });

  it('scopes the instance lookup to the signed-in owner and workspace', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.findScoped.mockResolvedValue(instance('owner-a', 'ws-a', INSTANCE_ID));
    mocks.executeInstanceRestOperation.mockResolvedValue({ rows: [{ id: 1 }], rowCount: 1 });

    const response = await projectDbRestAction({
      request: createRequest({
        projectId: INSTANCE_ID,
        workspaceId: 'ws-a',
        table: 'users',
        operation: 'select',
      }),
      context: createContext(),
      params: {},
    } as never);

    expect(response.status).toBe(200);
    expect(mocks.findScoped).toHaveBeenCalledWith('owner-a', 'ws-a', INSTANCE_ID);
  });

  it('fails closed with 503 when the instance is not ready', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.findByProject.mockResolvedValue(instance('owner-a', 'ws-a', INSTANCE_ID, 'suspended'));

    const response = await projectDbRestAction({
      request: createRequest({
        workspaceId: 'ws-a',
        table: 'users',
        operation: 'select',
      }),
      context: createContext(),
      params: {},
    } as never);

    expect(response.status).toBe(503);
    expect(mocks.executeInstanceRestOperation).not.toHaveBeenCalled();
  });

  it('requires a runtime token for a published-runtime request', async () => {
    mocks.findByInstanceId.mockResolvedValue(instance('owner-a', 'ws-a', INSTANCE_ID));
    mocks.verifyRuntimeToken.mockResolvedValue(false);

    const response = await projectDbRestAction({
      request: createRequest(
        {
          projectId: INSTANCE_ID,
          table: 'users',
          operation: 'select',
        },
        { 'x-codeart-runtime': 'published-app', 'x-codeart-runtime-token': 'wrong-token' },
      ),
      context: createContext(),
      params: {},
    } as never);

    expect(response.status).toBe(401);
    expect(mocks.executeInstanceRestOperation).not.toHaveBeenCalled();
  });

  it('rejects a published-runtime request without a token at all', async () => {
    const response = await projectDbRestAction({
      request: createRequest(
        {
          projectId: INSTANCE_ID,
          table: 'users',
          operation: 'select',
        },
        { 'x-codeart-runtime': 'published-app' },
      ),
      context: createContext(),
      params: {},
    } as never);

    expect(response.status).toBe(401);
    expect(mocks.executeInstanceRestOperation).not.toHaveBeenCalled();
  });

  it('never exposes a DSN or a secret in a project database response', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
    mocks.findByProject.mockResolvedValue(instance('owner-a', 'ws-a', INSTANCE_ID));

    const response = await projectDbAction({
      request: new Request('http://localhost/api/project-db?workspaceId=ws-a', {
        method: 'GET',
      }),
      context: createContext(),
      params: {},
    } as never);

    const body = await response.text();

    expect(body).not.toMatch(/postgresql:\/\/[^"@\s]+:[^"@\s]+@/);
    expect(body).not.toContain('runtimeToken');
    expect(body).not.toContain('dbPassword');
  });
});
