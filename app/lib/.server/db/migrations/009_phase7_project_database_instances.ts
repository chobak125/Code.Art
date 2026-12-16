import type { DbExecutor } from '~/lib/.server/db/types';

/**
 * Phase 7 — isolated CodeArt Internal Project Database instances.
 *
 * The previous table (`project_databases`) was a flat tenant registry: one row
 * per owner/workspace with a plaintext runtime credential and a two-value
 * status (`active`/`disabled`). It could not express the lifecycle the
 * canonical execution plan requires (provisioning → ready → migration-failed →
 * suspended → destroyed), it had no engine version, no quota and no audit
 * trail, and it kept the runtime credential in plaintext.
 *
 * `project_database_instances` replaces it:
 *
 * - one instance per (owner, project) with a unique constraint,
 * - the canonical `database.*` lifecycle vocabulary as its status,
 * - engine version and contract version for every instance,
 * - per-instance quotas and their usage counters,
 * - a migration ledger with checksums for idempotency and rollback,
 * - an append-only lifecycle event trail,
 * - and all credentials moved into a server-side secret vault.
 */
export const PHASE7_PROJECT_DATABASE_MIGRATION_VERSION = 9;

export async function runPhase7ProjectDatabaseInstancesMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS project_database_instances (
      id UUID PRIMARY KEY,
      owner_key TEXT NOT NULL,
      project_id TEXT NOT NULL,
      db_name TEXT NOT NULL UNIQUE,
      db_user TEXT NOT NULL UNIQUE,
      db_schema TEXT NOT NULL,
      engine_version TEXT NOT NULL DEFAULT 'unknown',
      contract_version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL CHECK (
        status IN ('provisioning', 'ready', 'migration-failed', 'suspended', 'destroyed')
      ),
      quota_max_tables INTEGER NOT NULL DEFAULT 64 CHECK (quota_max_tables >= 0),
      quota_max_rows INTEGER NOT NULL DEFAULT 100000 CHECK (quota_max_rows >= 0),
      quota_max_storage_mb INTEGER NOT NULL DEFAULT 256 CHECK (quota_max_storage_mb >= 0),
      quota_max_migrations INTEGER NOT NULL DEFAULT 200 CHECK (quota_max_migrations >= 0),
      quota_used_storage_mb INTEGER NOT NULL DEFAULT 0 CHECK (quota_used_storage_mb >= 0),
      quota_used_migrations INTEGER NOT NULL DEFAULT 0 CHECK (quota_used_migrations >= 0),
      migration_state JSONB NOT NULL DEFAULT '{}'::jsonb,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ready_at TIMESTAMPTZ,
      suspended_at TIMESTAMPTZ,
      destroyed_at TIMESTAMPTZ,
      UNIQUE (owner_key, project_id)
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_project_database_instances_owner_project
    ON project_database_instances (owner_key, project_id)
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_project_database_instances_status
    ON project_database_instances (status)
  `);

  /*
   * Server-side secret vault.
   *
   * The instance row holds no credential material at all. Only the encrypted
   * blob and a non-reversible hash live here, and neither is ever returned to
   * a browser, a prompt, a log line or a model context.
   */
  await db.query(`
    CREATE TABLE IF NOT EXISTS project_database_secrets (
      instance_id UUID PRIMARY KEY REFERENCES project_database_instances(id) ON DELETE CASCADE,
      db_password_enc TEXT NOT NULL,
      db_password_hash TEXT NOT NULL,
      runtime_token_enc TEXT NOT NULL,
      runtime_token_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      rotated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS project_database_events (
      id TEXT PRIMARY KEY,
      instance_id UUID NOT NULL REFERENCES project_database_instances(id) ON DELETE CASCADE,
      owner_key TEXT NOT NULL,
      project_id TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK (
        event_type IN (
          'provisioning',
          'ready',
          'migration-failed',
          'suspended',
          'destroyed',
          'migrated',
          'quota-exceeded',
          'unavailable'
        )
      ),
      state TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_project_database_events_instance
    ON project_database_events (instance_id, occurred_at DESC)
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_project_database_events_owner_project
    ON project_database_events (owner_key, project_id, occurred_at DESC)
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS project_database_migrations (
      id TEXT PRIMARY KEY,
      instance_id UUID NOT NULL REFERENCES project_database_instances(id) ON DELETE CASCADE,
      migration_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      checksum TEXT NOT NULL,
      direction TEXT NOT NULL DEFAULT 'up' CHECK (direction IN ('up', 'down')),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      duration_ms INTEGER NOT NULL DEFAULT 0,
      UNIQUE (instance_id, migration_id)
    )
  `);

  /*
   * Move the legacy tenant registry into the instance table.
   *
   * The legacy runtime key is intentionally NOT carried over: it lived in
   * plaintext, and the instance runtime token is re-issued by the provisioning
   * path, which owns the secret vault. The encrypted role password is carried
   * over so an existing tenant keeps its data, but it is moved into the vault
   * table instead of staying on the instance row.
   *
   * The legacy table is optional: `to_regclass` reports whether it exists
   * without raising, so a fresh install and a re-run of this migration both
   * take the same path and never abort the surrounding transaction.
   */
  const legacyRows: Array<{
    id: string;
    owner_key: string;
    workspace_id: string;
    db_name: string;
    db_user: string;
    db_password_enc: string;
    created_at: string;
    updated_at: string;
  }> = [];

  try {
    const existence = await db.query<{ table_name: string | null }>(
      `SELECT to_regclass('public.project_databases')::text AS table_name`,
    );

    if (existence.rows[0]?.table_name) {
      const legacy = await db.query<{
        id: string;
        owner_key: string;
        workspace_id: string;
        db_name: string;
        db_user: string;
        db_password_enc: string;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id, owner_key, workspace_id, db_name, db_user, db_password_enc, created_at, updated_at
         FROM project_databases
         LIMIT 1000`,
      );

      legacyRows.push(...legacy.rows);
    }
  } catch {
    /* the legacy registry is optional; the new tables are authoritative */
  }

  for (const row of legacyRows) {
    const schema = `app_${row.db_name.replace(/^ca_app_/, '')}`;

    await db.query(
      `INSERT INTO project_database_instances (
         id, owner_key, project_id, db_name, db_user, db_schema,
         engine_version, contract_version, status,
         created_at, updated_at, ready_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'unknown', 1, 'ready', $7, $8, $8)
       ON CONFLICT (owner_key, project_id) DO NOTHING`,
      [row.id, row.owner_key, row.workspace_id, row.db_name, row.db_user, schema, row.created_at, row.updated_at],
    );

    await db.query(
      `INSERT INTO project_database_secrets (instance_id, db_password_enc, db_password_hash, runtime_token_enc, runtime_token_hash)
       VALUES ($1, $2, '', '', '')
       ON CONFLICT (instance_id) DO NOTHING`,
      [row.id, row.db_password_enc],
    );
  }

  /*
   * The legacy table held a plaintext runtime credential. It is removed in the
   * same migration so no plaintext copy survives the upgrade.
   */
  try {
    await db.query(`DROP TABLE IF EXISTS project_databases`);
  } catch {
    /* nothing to drop */
  }

  await db.query(`INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`, [
    PHASE7_PROJECT_DATABASE_MIGRATION_VERSION,
  ]);
}
