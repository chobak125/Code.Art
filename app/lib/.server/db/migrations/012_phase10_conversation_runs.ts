import type { DbExecutor } from '~/lib/.server/db/types';

/**
 * Phase 10 — durable conversation runs.
 *
 * Every conversation action (edit, regenerate, retry, continue, branch) creates
 * a **new** run that points at the run it came from. Nothing is overwritten, so
 * the previous history stays readable.
 *
 * Two invariants the table enforces:
 *
 * 1. **Owner and workspace scope.** Every read and write is filtered by
 *    `owner_key` and `workspace_id`, so one account can never see or drive
 *    another account's run.
 * 2. **Dedupe.** The `dedupe_key` is unique per owner and workspace. A second
 *    request with the same key returns the existing run instead of executing
 *    the side effects again, which is what keeps a double-clicked "retry" from
 *    writing the same file or mutating the same database row twice.
 */
export const PHASE10_CONVERSATION_RUNS_MIGRATION_VERSION = 12;

export async function runPhase10ConversationRunsMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS conversation_runs (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      parent_run_id TEXT,
      root_run_id TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      action TEXT NOT NULL,
      source_message_id TEXT,
      dedupe_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      prompt TEXT NOT NULL DEFAULT '',
      model TEXT,
      provider TEXT,
      mode TEXT,
      files_revision TEXT,
      checkpoint_json TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_key, workspace_id, run_id),
      UNIQUE (owner_key, workspace_id, dedupe_key)
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_conversation_runs_branch
    ON conversation_runs (owner_key, workspace_id, root_run_id, revision DESC)
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_conversation_runs_parent
    ON conversation_runs (owner_key, workspace_id, parent_run_id)
  `);
}
