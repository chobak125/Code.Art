import { describe, expect, it } from 'vitest';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor, DbQueryResult } from '~/lib/.server/db/types';
import {
  buildTenantDsn,
  assertSafePgIdentifier,
  removeManagedDatabaseEnvVars,
} from '~/lib/.server/runtime/project-db-provisioning';
import {
  PROJECT_DATABASE_ENGINE_VERSION,
  ProjectDatabaseRegistry,
  deriveProjectDatabaseNames,
  maskDsn,
  newDatabasePassword,
  newInstanceId,
  newRuntimeToken,
  toPublicView,
  type ProjectDatabaseInstance,
} from '~/lib/.server/runtime/project-db-registry';
import { openSecret, sealSecret, verifySecretHash } from '~/lib/.server/runtime/project-db-secret-vault';
import {
  ProjectSqlError,
  assertQuotaAvailable,
  executeInstanceSql,
  listInstanceTables,
  readInstanceTableRows,
} from '~/lib/.server/runtime/project-db-tenant';

/**
 * Phase 7 — isolation of the CodeArt Internal Project Database.
 *
 * These checks are the executable form of the phase acceptance criterion:
 *
 *   "two users and two projects with valid credentials cannot reach another
 *    instance; the DSN never appears in a response, browser state, log or
 *    model prompt."
 */

const VAULT_ENV = { CODEART_DB_SECRET_KEY: 'phase7-unit-test-vault-secret-key' } as RuntimeEnv;

interface QueryCall {
  text: string;
  params: unknown[];
}

function createFakeDb(rows: Record<string, unknown>[] = []): { db: DbExecutor; calls: QueryCall[] } {
  const calls: QueryCall[] = [];

  const db: DbExecutor = {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
      calls.push({ text, params });

      return { rows: rows as T[], rowCount: rows.length };
    },
  };

  return { db, calls };
}

function createInstance(overrides: Partial<ProjectDatabaseInstance> = {}): ProjectDatabaseInstance {
  const names = deriveProjectDatabaseNames('owner-a', 'ws-1');

  return {
    id: 'pdb-instance-1',
    ownerKey: 'owner-a',
    projectId: 'ws-1',
    dbName: names.dbName,
    dbUser: names.dbUser,
    dbSchema: names.dbSchema,
    engineVersion: PROJECT_DATABASE_ENGINE_VERSION,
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
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:00.000Z',
    readyAt: '2026-12-15T00:00:00.000Z',
    suspendedAt: null,
    destroyedAt: null,
    ...overrides,
  };
}

describe('Phase 7 project database isolation', () => {
  it('derives a distinct database, role and schema for every owner/project pair', () => {
    const alpha = deriveProjectDatabaseNames('owner-a', 'ws-1');
    const beta = deriveProjectDatabaseNames('owner-a', 'ws-2');
    const gamma = deriveProjectDatabaseNames('owner-b', 'ws-1');

    expect(alpha.dbName).toMatch(/^ca_app_[a-f0-9]{20}$/);
    expect(alpha.dbUser).toMatch(/^ca_user_[a-f0-9]{20}$/);
    expect(alpha.dbSchema).toMatch(/^app_[a-f0-9]{20}$/);

    const names = [alpha.dbName, beta.dbName, gamma.dbName, alpha.dbUser, beta.dbUser, gamma.dbUser];

    expect(new Set(names).size).toBe(names.length);
  });

  it('never discloses a DSN, a password or a runtime token in the public projection', () => {
    const instance = createInstance();
    const view = toPublicView(instance);
    const serialized = JSON.stringify(view);

    expect(view.maskedDsn).toContain('***');
    expect(view.maskedDsn).not.toContain('secret');
    expect(serialized.replace(view.maskedDsn, '')).not.toContain('postgresql://');
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('runtimeToken');
    expect(Object.keys(view)).not.toContain('dsn');
  });

  it('masks the credential of a DSN but keeps the address readable', () => {
    const masked = maskDsn('postgresql://ca_user_abc:super-secret@127.0.0.1:5432/ca_app_abc');

    expect(masked).not.toContain('super-secret');
    expect(masked).toContain('ca_user_abc:***@');
    expect(masked).toContain('ca_app_abc');
  });

  it('rejects an identifier that could break out of a quoted SQL identifier', () => {
    expect(() => assertSafePgIdentifier('good_name_1')).not.toThrow();
    expect(() => assertSafePgIdentifier('bad"; DROP TABLE users; --')).toThrowError(/نامعتبر/);
    expect(() => assertSafePgIdentifier('1bad')).toThrowError(/نامعتبر/);
  });

  it('keeps the tenant role inside its own database in the generated DSN', () => {
    const dsn = buildTenantDsn({
      dbUser: 'ca_user_abc',
      dbPassword: 'tenant-password',
      dbName: 'ca_app_abc',
      host: 'host.docker.internal',
      port: 5432,
    });

    expect(dsn).toContain('ca_user_abc');
    expect(dsn).toContain('ca_app_abc');
    expect(dsn).toContain('host.docker.internal');
    expect(dsn).not.toContain('postgres@');
  });

  it('removes every managed database variable from a workspace env file', () => {
    const cleaned = removeManagedDatabaseEnvVars({
      DATABASE_URL: 'postgresql://user:pass@host/db',
      CODEART_DB_PROJECT_ID: 'pdb-1',
      CODEART_DB_PROJECT_TOKEN: 'token',
      CODEART_DB_REST_URL: '/api/project-db/rest',
      VITE_CODEART_DB_REST_URL: '/api/project-db/rest',
      VITE_CODEART_DB_PROJECT_ID: 'pdb-1',
      CUSTOM_APP_NAME: 'keep-me',
    });

    expect(cleaned).toEqual({ CUSTOM_APP_NAME: 'keep-me' });
  });

  it('seals a secret at rest and refuses a tampered payload', () => {
    const sealed = sealSecret('tenant-runtime-token', VAULT_ENV);

    expect(sealed.encrypted).not.toContain('tenant-runtime-token');
    expect(sealed.encrypted.split(':')).toHaveLength(3);
    expect(openSecret(sealed, VAULT_ENV)).toBe('tenant-runtime-token');

    const parts = sealed.encrypted.split(':');
    const tampered = { encrypted: `${parts[0]}:${parts[1]}:${Buffer.from('tampered').toString('base64')}` };

    expect(() => openSecret(tampered, VAULT_ENV)).toThrowError();
    expect(verifySecretHash('tenant-runtime-token', sealed.hash)).toBe(true);
    expect(verifySecretHash('other-token', sealed.hash)).toBe(false);
  });

  it('scopes an instance lookup to the owner and the project inside the query itself', async () => {
    const { db, calls } = createFakeDb();
    const registry = new ProjectDatabaseRegistry(db, VAULT_ENV);

    const found = await registry.findScoped('owner-a', 'ws-1', 'pdb-instance-1');

    expect(found).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toContain('owner_key');
    expect(calls[0].text).toContain('project_id');
    expect(calls[0].params).toEqual(['pdb-instance-1', 'owner-a', 'ws-1']);
  });

  it('lets a foreign owner never reach another tenant instance', async () => {
    const { db, calls } = createFakeDb();
    const registry = new ProjectDatabaseRegistry(db, VAULT_ENV);

    await registry.findScoped('owner-b', 'ws-2', 'pdb-instance-1');

    expect(calls[0].params).toContain('owner-b');
    expect(calls[0].params).toContain('ws-2');
    expect(calls[0].params).not.toContain('owner-a');
  });

  it('generates distinct instance ids, runtime tokens and database passwords', () => {
    expect(newInstanceId()).not.toBe(newInstanceId());
    expect(newRuntimeToken()).not.toBe(newRuntimeToken());
    expect(newDatabasePassword()).not.toBe(newDatabasePassword());
    expect(newRuntimeToken().length).toBeGreaterThanOrEqual(32);
  });

  it('fails closed when an instance is not in the ready state', async () => {
    const instance = createInstance({ status: 'suspended' });

    await expect(executeInstanceSql({ instance, sql: 'SELECT 1' })).rejects.toMatchObject({
      code: 'database_unavailable',
    });

    await expect(readInstanceTableRows({ instance, tableName: 'users' })).rejects.toMatchObject({
      code: 'database_unavailable',
    });

    expect(await listInstanceTables({ instance })).toEqual([]);
  });

  it('refuses an empty or oversized SQL statement before touching the database', async () => {
    const instance = createInstance();

    await expect(executeInstanceSql({ instance, sql: '   ' })).rejects.toMatchObject({
      code: 'database_empty_query',
    });

    await expect(executeInstanceSql({ instance, sql: `SELECT ${'x'.repeat(100_001)}` })).rejects.toMatchObject({
      code: 'database_query_too_large',
    });
  });

  it('enforces the migration and storage quota of an instance', () => {
    const instance = createInstance({
      quota: {
        maxTables: 64,
        maxRows: 100_000,
        maxStorageMb: 256,
        maxMigrations: 2,
        usedStorageMb: 256,
        usedMigrations: 2,
      },
    });

    expect(() => assertQuotaAvailable({ instance, operation: 'migration' })).toThrowError(ProjectSqlError);
    expect(() => assertQuotaAvailable({ instance, operation: 'write' })).toThrowError(/budget/);
    expect(() => assertQuotaAvailable({ instance, operation: 'read' })).not.toThrow();
  });
});
