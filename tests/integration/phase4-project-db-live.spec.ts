import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureDatabaseReady, resetDbBackend } from '~/lib/.server/db/client';
import {
  closeAllProjectDbAdminPools,
  destroyProjectDatabase,
  provisionProjectDatabase,
  readWorkspaceEnvVars,
  writeWorkspaceEnvVars,
} from '~/lib/.server/runtime/project-db-provisioning';
import { closeAllTenantPools } from '~/lib/.server/runtime/project-db-tenant';

const PG_URL = process.env.CODEART_TEST_PG_URL;

describe.skipIf(!PG_URL)('Phase 7 Live Multi-Tenant PostgreSQL Project DB Integration', () => {
  let workspacesDir: string;

  const env = () => ({
    DATABASE_URL: PG_URL,
    SESSION_SECRET: 'phase7-live-integration-secret',
    CODEART_DB_SECRET_KEY: 'phase7-live-integration-secret',
    CODEART_WORKSPACES_DIR: workspacesDir,
    CODEART_RUNTIME_BACKEND: 'docker',
  });

  beforeAll(async () => {
    workspacesDir = mkdtempSync(path.join(os.tmpdir(), 'codeart-p7-db-'));
    await resetDbBackend();
    await ensureDatabaseReady(env());
  });

  afterAll(async () => {
    await destroyProjectDatabase({ ownerKey: 'owner-alpha', projectId: 'ws-notes', env: env() }).catch(() => undefined);
    await destroyProjectDatabase({ ownerKey: 'owner-beta', projectId: 'ws-notes', env: env() }).catch(() => undefined);
    await closeAllTenantPools();
    await closeAllProjectDbAdminPools();
    await resetDbBackend();
    rmSync(workspacesDir, { recursive: true, force: true });
  });

  it('provisions isolated PostgreSQL DBs, injects .env, keeps tenants separate, and cleans up', async () => {
    const cfgEnv = env();

    // Pre-seed custom .env var to ensure database sync preserves user variables
    await writeWorkspaceEnvVars('owner-alpha', 'ws-notes', { CUSTOM_APP_NAME: 'CodeArt Notes' }, cfgEnv);

    const alpha = await provisionProjectDatabase({ ownerKey: 'owner-alpha', projectId: 'ws-notes', env: cfgEnv });
    const beta = await provisionProjectDatabase({ ownerKey: 'owner-beta', projectId: 'ws-notes', env: cfgEnv });

    expect(alpha.instance.dbName).not.toBe(beta.instance.dbName);
    expect(alpha.instance.dbUser).not.toBe(beta.instance.dbUser);
    expect(alpha.instance.ownerKey).toBe('owner-alpha');
    expect(beta.instance.ownerKey).toBe('owner-beta');

    /*
     * The .env written to the workspace keeps the user variable and never
     * exposes the raw runtime token to the browser-facing key space.
     */
    const wsEnv = await readWorkspaceEnvVars('owner-alpha', 'ws-notes', cfgEnv);
    expect(wsEnv.CUSTOM_APP_NAME).toBe('CodeArt Notes');
    expect(wsEnv.DATABASE_URL).toContain(alpha.instance.dbName);
    expect(wsEnv.VITE_CODEART_DB_PROJECT_ID).toBe(alpha.instance.id);
    expect(wsEnv.VITE_CODEART_DB_PROJECT_TOKEN).toBeUndefined();

    /*
     * The runtime token is server-side only: it authenticates the published
     * runtime and never appears in the public view.
     */
    expect(JSON.stringify(alpha.view)).not.toContain(alpha.runtimeToken);
    expect(alpha.runtimeToken.length).toBeGreaterThan(20);

    // A second owner with the same project id never lands on the same database.
    await expect(
      provisionProjectDatabase({ ownerKey: 'owner-beta', projectId: 'ws-notes', env: cfgEnv }),
    ).resolves.toBeTruthy();

    await destroyProjectDatabase({ ownerKey: 'owner-alpha', projectId: 'ws-notes', env: cfgEnv });

    const afterEnv = await readWorkspaceEnvVars('owner-alpha', 'ws-notes', cfgEnv);
    expect(afterEnv.CUSTOM_APP_NAME).toBe('CodeArt Notes');
    expect(afterEnv.DATABASE_URL).toBeUndefined();
  }, 30_000);
});
