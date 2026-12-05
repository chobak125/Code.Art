import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureDatabaseReady, resetDbBackend } from '~/lib/.server/db/client';
import {
  closeAllProjectDbPools,
  deprovisionProjectDatabase,
  executeProjectRestOperation,
  executeProjectSql,
  listProjectTables,
  provisionProjectDatabase,
  readProjectTableRows,
  readWorkspaceEnvVars,
  writeWorkspaceEnvVars,
} from '~/lib/.server/project-db/manager';

const PG_URL = process.env.CODEART_TEST_PG_URL;

describe.skipIf(!PG_URL)('Phase 4 Live Multi-Tenant PostgreSQL Project DB Integration', () => {
  let workspacesDir: string;

  const env = () => ({
    DATABASE_URL: PG_URL,
    SESSION_SECRET: 'phase4-live-integration-secret',
    CODEART_WORKSPACES_DIR: workspacesDir,
    CODEART_RUNTIME_BACKEND: 'docker',
  });

  beforeAll(async () => {
    workspacesDir = mkdtempSync(path.join(os.tmpdir(), 'codeart-p4-db-'));
    await resetDbBackend();
    await ensureDatabaseReady(env());
  });

  afterAll(async () => {
    await deprovisionProjectDatabase('owner-alpha', 'ws-notes', env()).catch(() => undefined);
    await deprovisionProjectDatabase('owner-beta', 'ws-notes', env()).catch(() => undefined);
    await closeAllProjectDbPools();
    await resetDbBackend();
    rmSync(workspacesDir, { recursive: true, force: true });
  });

  it('provisions isolated PostgreSQL DBs, injects .env, runs SQL/REST CRUD, enforces isolation, and cleans up', async () => {
    const cfgEnv = env();

    // Pre-seed custom .env var to ensure database sync preserves user variables
    await writeWorkspaceEnvVars('owner-alpha', 'ws-notes', { CUSTOM_APP_NAME: 'CodeArt Notes' }, cfgEnv);

    const dbAlpha = await provisionProjectDatabase('owner-alpha', 'ws-notes', cfgEnv);
    const dbBeta = await provisionProjectDatabase('owner-beta', 'ws-notes', cfgEnv);

    expect(dbAlpha.dbName).not.toBe(dbBeta.dbName);
    expect(dbAlpha.dbUser).not.toBe(dbBeta.dbUser);
    expect(dbAlpha.containerDsn).toContain(dbAlpha.dbName);

    // Check .env written to workspace preserves custom variable + injects DATABASE_URL
    const wsEnv = await readWorkspaceEnvVars('owner-alpha', 'ws-notes', cfgEnv);
    expect(wsEnv.CUSTOM_APP_NAME).toBe('CodeArt Notes');
    expect(wsEnv.DATABASE_URL).toBe(dbAlpha.containerDsn);
    expect(wsEnv.VITE_CODEART_DB_PROJECT_ID).toBe(dbAlpha.id);
    expect(wsEnv.VITE_CODEART_DB_ANON_KEY).toBe(dbAlpha.apiKey);

    // Execute DDL + DML on tenant Alpha via restricted role
    const ddl = await executeProjectSql(
      'owner-alpha',
      'ws-notes',
      `CREATE TABLE IF NOT EXISTS notes (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT ''
      );`,
      cfgEnv,
    );
    expect(ddl.command).toBe('CREATE');

    // Cross-tenant & central-DB isolation check: tenant SQL cannot see central `users` table
    await expect(executeProjectSql('owner-alpha', 'ws-notes', 'SELECT * FROM users;', cfgEnv)).rejects.toThrow();

    // REST API CRUD test using projectId + apiKey
    const inserted = await executeProjectRestOperation({
      projectId: dbAlpha.id,
      apiKey: dbAlpha.apiKey,
      table: 'notes',
      operation: 'insert',
      values: { title: 'اولین یادداشت', body: 'متن آزمایشی' },
      env: cfgEnv,
    });
    expect(inserted.rowCount).toBe(1);
    const insertedId = inserted.rows[0].id;

    // Invalid API key must be rejected
    await expect(
      executeProjectRestOperation({
        projectId: dbAlpha.id,
        apiKey: 'wrong-key-1234',
        table: 'notes',
        operation: 'select',
        env: cfgEnv,
      }),
    ).rejects.toThrow();

    // Table inspector & preview
    const tables = await listProjectTables('owner-alpha', 'ws-notes', cfgEnv);
    expect(tables.some((t) => t.name === 'notes' && t.estimatedRows === 1)).toBe(true);

    // Beta database should have zero tables (isolated!)
    const betaTables = await listProjectTables('owner-beta', 'ws-notes', cfgEnv);
    expect(betaTables).toEqual([]);

    const preview = await readProjectTableRows('owner-alpha', 'ws-notes', 'notes', 50, cfgEnv);
    expect(preview.rows.length).toBe(1);
    expect(preview.rows[0].title).toBe('اولین یادداشت');

    // REST update + delete
    const updated = await executeProjectRestOperation({
      projectId: dbAlpha.id,
      apiKey: dbAlpha.apiKey,
      table: 'notes',
      operation: 'update',
      filters: { id: insertedId },
      values: { title: 'عنوان ویرایش‌شده' },
      env: cfgEnv,
    });
    expect(updated.rows[0].title).toBe('عنوان ویرایش‌شده');

    const deleted = await executeProjectRestOperation({
      projectId: dbAlpha.id,
      apiKey: dbAlpha.apiKey,
      table: 'notes',
      operation: 'delete',
      filters: { id: insertedId },
      env: cfgEnv,
    });
    expect(deleted.rowCount).toBe(1);

    // Deprovision cleans DB + role + managed env keys while keeping CUSTOM_APP_NAME
    await deprovisionProjectDatabase('owner-alpha', 'ws-notes', cfgEnv);
    const afterEnv = await readWorkspaceEnvVars('owner-alpha', 'ws-notes', cfgEnv);
    expect(afterEnv.CUSTOM_APP_NAME).toBe('CodeArt Notes');
    expect(afterEnv.DATABASE_URL).toBeUndefined();
  }, 30_000);
});
