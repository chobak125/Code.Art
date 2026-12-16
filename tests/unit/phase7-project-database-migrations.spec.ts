import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { DbExecutor, DbQueryResult } from '~/lib/.server/db/types';
import {
  MAX_PROJECT_MIGRATIONS,
  ProjectMigrationRunner,
  checksumMigration,
  normalizeMigrations,
  parseMigrationFile,
} from '~/lib/.server/runtime/project-db-migration-runner';
import { ProjectDatabaseRegistry, type ProjectDatabaseInstance } from '~/lib/.server/runtime/project-db-registry';

/**
 * Phase 7 — the project migration runner.
 *
 * The runner must be idempotent (a re-run never applies the same migration
 * twice), bounded (no runaway migration list) and rollbackable (a migration
 * without a `down` script is reported, never silently "undone").
 */

const poolQueries: Array<{ text: string; params?: unknown[] }> = [];
const registryCalls: Array<{ text: string; params: unknown[] }> = [];

function createRegistry(instance: ProjectDatabaseInstance): ProjectDatabaseRegistry {
  const db: DbExecutor = {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
      registryCalls.push({ text, params });

      return { rows: [], rowCount: 0 };
    },
  };

  /*
   * The status transition reads the instance back through the scoped lookup,
   * so the stub returns the instance it was given instead of an empty row.
   */
  class StubRegistry extends ProjectDatabaseRegistry {
    override async findScoped(ownerKey: string, projectId: string, instanceId: string) {
      registryCalls.push({ text: 'findScoped', params: [ownerKey, projectId, instanceId] });

      if (instance.ownerKey === ownerKey && instance.projectId === projectId && instance.id === instanceId) {
        return instance;
      }

      return null;
    }
  }

  return new StubRegistry(db);
}

function createInstance(): ProjectDatabaseInstance {
  return {
    id: 'pdb-instance-1',
    ownerKey: 'owner-a',
    projectId: 'ws-1',
    dbName: 'ca_app_abc',
    dbUser: 'ca_user_abc',
    dbSchema: 'app_abc',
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
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:00.000Z',
    readyAt: '2026-12-15T00:00:00.000Z',
    suspendedAt: null,
    destroyedAt: null,
  };
}

function createPoolStub(
  appliedRows: Array<{
    migration_id: string;
    name: string;
    checksum: string;
    applied_at: string;
    duration_ms: number;
  }> = [],
) {
  return {
    async query(text: string, params?: unknown[]) {
      poolQueries.push({ text, params });

      if (text.includes('FROM project_database_migrations') && text.includes('WHERE instance_id')) {
        const migrationId = params?.[1];

        return {
          rows: migrationId ? appliedRows.filter((row) => row.migration_id === migrationId) : appliedRows,
          rowCount: 0,
          fields: [],
        };
      }

      return { rows: [], rowCount: 0, fields: [] };
    },
  };
}

beforeEach(() => {
  poolQueries.length = 0;
  registryCalls.length = 0;
  vi.restoreAllMocks();
});

describe('Phase 7 project migration runner', () => {
  it('splits a migration file into ordered up statements and a down section', () => {
    const parsed = parseMigrationFile(
      [
        'CREATE TABLE users (id serial primary key);',
        'CREATE INDEX users_id ON users (id);',
        '-- @down',
        'DROP TABLE users;',
      ].join('\n'),
    );

    expect(parsed.up).toHaveLength(2);
    expect(parsed.up[0]).toContain('CREATE TABLE users');
    expect(parsed.up[1]).toContain('CREATE INDEX users_id');
    expect(parsed.down).toHaveLength(1);
    expect(parsed.down[0]).toContain('DROP TABLE users');
  });

  it('keeps a dollar-quoted function body in one statement', () => {
    const parsed = parseMigrationFile(
      ['CREATE FUNCTION bump() RETURNS int AS $$', 'BEGIN', '  RETURN 1;', 'END;', '$$ LANGUAGE plpgsql;'].join('\n'),
    );

    expect(parsed.up).toHaveLength(1);
    expect(parsed.up[0]).toContain('CREATE FUNCTION bump()');
  });

  it('computes a stable checksum that ignores formatting differences', () => {
    expect(checksumMigration('SELECT  1;')).toBe(checksumMigration('SELECT 1;'));
    expect(checksumMigration('SELECT 1;')).not.toBe(checksumMigration('SELECT 2;'));
  });

  it('normalizes a raw SQL string into a reversible migration entry', () => {
    const list = normalizeMigrations(['CREATE TABLE a (id int);\n-- @down\nDROP TABLE a;']);

    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('migration-1');
    expect(list[0].down).toContain('DROP TABLE a');
  });

  it('refuses a migration list that exceeds the bounded budget', async () => {
    const instance = createInstance();

    const runner = new ProjectMigrationRunner({
      registry: createRegistry(instance),
      instance,
      pool: createPoolStub() as never,
    });

    const tooMany = Array.from({ length: MAX_PROJECT_MIGRATIONS + 1 }, (_, index) => ({
      id: `m-${index}`,
      up: 'SELECT 1;',
    }));

    await expect(runner.run(tooMany)).rejects.toMatchObject({ code: 'migration_limit_exceeded' });
  });

  it('applies a migration once and skips it on a second run with the same checksum', async () => {
    const checksum = checksumMigration('CREATE TABLE a (id int);');

    const applied = [
      {
        migration_id: 'm-1',
        name: 'm-1',
        checksum,
        applied_at: '2026-12-15T00:00:00.000Z',
        duration_ms: 5,
      },
    ];

    const instance = createInstance();

    const runner = new ProjectMigrationRunner({
      registry: createRegistry(instance),
      instance,
      pool: createPoolStub(applied) as never,
    });

    const result = await runner.run([{ id: 'm-1', up: 'CREATE TABLE a (id int);' }]);

    expect(result.applied).toHaveLength(0);
    expect(result.skipped).toEqual(['m-1']);
    expect(result.state).toBe('ready');
    expect(poolQueries.some((call) => call.text.includes('INSERT INTO project_database_migrations'))).toBe(false);
  });

  it('refuses to re-apply a migration whose checksum changed', async () => {
    const applied = [
      {
        migration_id: 'm-1',
        name: 'm-1',
        checksum: checksumMigration('CREATE TABLE a (id int);'),
        applied_at: '2026-12-15T00:00:00.000Z',
        duration_ms: 5,
      },
    ];

    const instance = createInstance();

    const runner = new ProjectMigrationRunner({
      registry: createRegistry(instance),
      instance,
      pool: createPoolStub(applied) as never,
    });

    const result = await runner.run([{ id: 'm-1', up: 'CREATE TABLE a (id int, extra text);' }]);

    expect(result.applied).toHaveLength(0);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].error).toMatch(/different checksum/i);
    expect(result.state).toBe('migration-failed');
    expect(registryCalls.some((call) => call.text.includes('project_database_events'))).toBe(true);
  });

  it('reports a migration failure and moves the instance to migration-failed', async () => {
    const pool = {
      async query(text: string, params?: unknown[]) {
        poolQueries.push({ text, params });

        if (text.includes('FROM project_database_migrations')) {
          return { rows: [], rowCount: 0, fields: [] };
        }

        if (text.includes('BROKEN SQL')) {
          throw new Error('syntax error at or near "BROKEN"');
        }

        return { rows: [], rowCount: 0, fields: [] };
      },
    };

    const instance = createInstance();

    const runner = new ProjectMigrationRunner({
      registry: createRegistry(instance),
      instance,
      pool: pool as never,
    });

    const result = await runner.run([{ id: 'm-1', up: 'BROKEN SQL;' }]);

    expect(result.failed).toHaveLength(1);
    expect(result.state).toBe('migration-failed');
    expect(registryCalls.some((call) => call.params.includes('migration-failed'))).toBe(true);
  });

  it('never claims to roll back a migration that has no down script', async () => {
    const applied = [
      {
        migration_id: 'm-1',
        name: 'm-1',
        checksum: checksumMigration('CREATE TABLE a (id int);'),
        applied_at: '2026-12-15T00:00:00.000Z',
        duration_ms: 5,
      },
    ];

    const instance = createInstance();

    const runner = new ProjectMigrationRunner({
      registry: createRegistry(instance),
      instance,
      pool: createPoolStub(applied) as never,
    });

    const result = await runner.rollback([{ id: 'm-1', up: 'CREATE TABLE a (id int);' }]);

    expect(result.applied).toHaveLength(0);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].error).toMatch(/no down script/i);
  });

  it('rolls back an applied migration in reverse order and removes its ledger row', async () => {
    const applied = [
      {
        migration_id: 'm-1',
        name: 'm-1',
        checksum: checksumMigration('CREATE TABLE a (id int);'),
        applied_at: '2026-12-15T00:00:00.000Z',
        duration_ms: 5,
      },
    ];

    const instance = createInstance();

    const runner = new ProjectMigrationRunner({
      registry: createRegistry(instance),
      instance,
      pool: createPoolStub(applied) as never,
    });

    const result = await runner.rollback([{ id: 'm-1', up: 'CREATE TABLE a (id int);', down: 'DROP TABLE a;' }]);

    expect(result.failed).toHaveLength(0);
    expect(result.applied.map((entry) => entry.migrationId)).toEqual(['m-1']);
    expect(poolQueries.some((call) => call.text.includes('DROP TABLE a;'))).toBe(true);
    expect(poolQueries.some((call) => call.text.includes('DELETE FROM project_database_migrations'))).toBe(true);
  });
});
