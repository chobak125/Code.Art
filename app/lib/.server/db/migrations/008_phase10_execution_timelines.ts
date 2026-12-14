import type { DbExecutor } from '~/lib/.server/db/types';

export async function runPhase10ExecutionTimelinesMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS execution_timelines (
      run_id TEXT NOT NULL,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL DEFAULT '',
      engine TEXT NOT NULL DEFAULT 'api',
      workspace_id TEXT NOT NULL DEFAULT 'default',
      entries_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (run_id, user_id)
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_execution_timelines_user_updated
    ON execution_timelines (user_id, updated_at DESC)
  `);
}
