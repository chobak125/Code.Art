import type { DbExecutor } from '~/lib/.server/db/types';

/**
 * Phase 8 — binds a published deployment to the isolated project database.
 *
 * The publish pipeline distinguishes two explicit contracts:
 *
 * - `static`: a static artifact, no database at all.
 * - `fullstack`: a release that runs in its own runtime and talks to the
 *   isolated database of **its own project**.
 *
 * `published_deployments.deploy_mode` already existed (Phase 9 of the legacy
 * plan) but was hardcoded to `static` by the publish manager and no column
 * recorded which database instance a release was bound to. This migration adds
 * that binding and records the health verdict of every release.
 */
export const PHASE8_PUBLISH_DATABASE_BINDING_MIGRATION_VERSION = 10;

export async function runPhase8PublishDatabaseBindingMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    ALTER TABLE published_deployments
      ADD COLUMN IF NOT EXISTS database_instance_id TEXT,
      ADD COLUMN IF NOT EXISTS runtime_port INTEGER,
      ADD COLUMN IF NOT EXISTS health_status TEXT NOT NULL DEFAULT 'pending',
      ADD COLUMN IF NOT EXISTS health_detail JSONB NOT NULL DEFAULT '{}'::jsonb
  `);

  await db.query(`
    ALTER TABLE published_deployment_releases
      ADD COLUMN IF NOT EXISTS deploy_mode TEXT NOT NULL DEFAULT 'static',
      ADD COLUMN IF NOT EXISTS database_instance_id TEXT,
      ADD COLUMN IF NOT EXISTS health_detail JSONB NOT NULL DEFAULT '{}'::jsonb
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_published_deployments_database_instance
    ON published_deployments (database_instance_id)
    WHERE database_instance_id IS NOT NULL
  `);
}
