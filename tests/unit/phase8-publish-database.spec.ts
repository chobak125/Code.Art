import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertReleaseNotBlocked,
  PublishDatabaseError,
  toSnapshotReference,
  type DeployDatabaseReference,
} from '~/lib/.server/deployments/publish-database';
import {
  getFullstackRuntimeDir,
  readFullstackRuntimeEnvFile,
  resolveFullstackRuntimePort,
  resolveFullstackServerEntry,
  writeFullstackRuntimeEnvFile,
} from '~/lib/.server/deployments/publish-runtime';

function reference(): DeployDatabaseReference {
  return {
    instanceId: 'inst-1',
    projectId: 'ws-1',
    dbName: 'codeart_ws_1',
    dbUser: 'codeart_ws_1',
    dbSchema: 'tenant_ws_1',
    engineVersion: '16',
    credentialRef: 'codeart-db://inst-1',
    runtimeTokenRef: 'codeart-db-token://inst-1',
  };
}

function instance(overrides: Record<string, unknown> = {}) {
  return {
    id: 'inst-1',
    ownerKey: 'owner-1',
    projectId: 'ws-1',
    dbName: 'codeart_ws_1',
    dbUser: 'codeart_ws_1',
    dbSchema: 'tenant_ws_1',
    engineVersion: '16',
    status: 'ready',
    migrationState: {},
    ...overrides,
  } as never;
}

describe('Phase 8: publish database reference and release blocking', () => {
  it('writes only identifiers into the snapshot reference, never a credential', () => {
    const snapshot = toSnapshotReference(reference());
    const serialized = JSON.stringify(snapshot);

    expect(Object.keys(snapshot).sort()).toEqual([
      'credentialRef',
      'dbName',
      'dbSchema',
      'dbUser',
      'engineVersion',
      'instanceId',
      'projectId',
      'runtimeTokenRef',
    ]);

    // No DSN, no password, no runtime token value may appear in the snapshot.
    expect(serialized).not.toMatch(/postgres(ql)?:\/\//i);
    expect(serialized).not.toMatch(/password/i);
    expect(serialized).not.toMatch(/token=[A-Za-z0-9]/);
    expect(snapshot.credentialRef).toBe('codeart-db://inst-1');
  });

  it('blocks the release when the database is not ready', () => {
    expect(() => assertReleaseNotBlocked(instance({ status: 'suspended' }))).toThrow(PublishDatabaseError);

    try {
      assertReleaseNotBlocked(instance({ status: 'destroyed' }));
      expect.unreachable('a destroyed database must block the release');
    } catch (error) {
      expect((error as PublishDatabaseError).code).toBe('database_unavailable');
    }
  });

  it('blocks the release when the migration ledger reports a failure', () => {
    for (const migrationState of [{ status: 'migration-failed' }, { failed: true }, { failed: ['0002_add_users'] }]) {
      try {
        assertReleaseNotBlocked(instance({ status: 'migration-failed', migrationState }));
        expect.unreachable('a failed migration must block the release');
      } catch (error) {
        expect((error as PublishDatabaseError).code).toBe('database_migration_failed');
      }
    }
  });

  it('allows the release when the database is ready and its migrations are clean', () => {
    expect(() => assertReleaseNotBlocked(instance())).not.toThrow();
  });
});

describe('Phase 8: full-stack runtime isolation', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('resolves a deterministic runtime port per slug', () => {
    const env = { CODEART_PUBLISH_ROOT: path.join(os.tmpdir(), 'codeart-phase8-port') };

    const first = resolveFullstackRuntimePort('rose-salon', env);
    const second = resolveFullstackRuntimePort('rose-salon', env);
    const other = resolveFullstackRuntimePort('other-app', env);

    expect(first).toBe(second);
    expect(first).not.toBe(other);
    expect(first).toBeGreaterThanOrEqual(4300);
    expect(first).toBeLessThan(4800);
  });

  it('finds the server entry of a full-stack release and rejects a static-only release', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-phase8-entry-'));
    tempDirs.push(tmp);

    await fs.mkdir(path.join(tmp, 'server'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'server', 'index.js'), 'console.log("ok")');

    expect(await resolveFullstackServerEntry(tmp)).toBe(path.join(tmp, 'server', 'index.js'));

    const staticOnly = path.join(tmp, 'static');
    await fs.mkdir(staticOnly, { recursive: true });
    await fs.writeFile(path.join(staticOnly, 'index.html'), '<html></html>');

    expect(await resolveFullstackServerEntry(staticOnly)).toBeNull();
  });

  it('keeps the runtime environment outside the served directory and readable only by the server', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-phase8-env-'));
    tempDirs.push(tmp);

    const env = { CODEART_PUBLISH_ROOT: tmp };

    const file = await writeFullstackRuntimeEnvFile(
      'rose-salon',
      { DATABASE_URL: 'postgres://user:pass@host/db', CODEART_DB_PROJECT_TOKEN: 'super-secret' },
      env,
    );

    expect(file.startsWith(getFullstackRuntimeDir(env))).toBe(true);

    // The gateway only serves <publishRoot>/<slug>; _runtime is never served.
    expect(file.startsWith(path.join(tmp, 'rose-salon'))).toBe(false);

    const raw = await fs.readFile(file, 'utf8');
    expect(raw).toContain('DATABASE_URL=');

    if (process.platform !== 'win32') {
      const stat = await fs.stat(file);
      expect(stat.mode & 0o777).toBe(0o600);
    }

    const parsed = await readFullstackRuntimeEnvFile('rose-salon', env);
    expect(parsed.CODEART_DB_PROJECT_TOKEN).toBe('super-secret');
  });
});
