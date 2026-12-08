import type { DbExecutor } from '~/lib/.server/db/types';

export async function runPhase8ChatSnapshotsMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS chat_snapshots (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL,
      snapshot_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (chat_id, message_id)
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_chat_snapshots_chat_user_created
    ON chat_snapshots (chat_id, user_id, created_at DESC)
  `);
}
