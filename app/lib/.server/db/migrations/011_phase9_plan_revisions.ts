import type { DbExecutor } from '~/lib/.server/db/types';

/**
 * Phase 9 — versioned plan persistence.
 *
 * A plan is a first-class, durable record. Every edit produces a **new
 * revision** instead of overwriting the previous one, so the history of a
 * decision survives a refresh, a logout/login, a device change and a
 * reconnect.
 *
 * The scope of the table is `(owner_key, workspace_id)`: a plan belongs to
 * exactly one owner and one workspace, and no query in the repository can
 * reach another owner's plan.
 */
export const PHASE9_PLAN_REVISIONS_MIGRATION_VERSION = 11;

export async function runPhase9PlanRevisionsMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS plan_revisions (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      markdown TEXT NOT NULL DEFAULT '',
      original_prompt TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_key, workspace_id, plan_id, revision)
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_plan_revisions_owner_workspace
    ON plan_revisions (owner_key, workspace_id, plan_id, revision DESC)
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_plan_revisions_status
    ON plan_revisions (owner_key, workspace_id, status)
  `);
}
