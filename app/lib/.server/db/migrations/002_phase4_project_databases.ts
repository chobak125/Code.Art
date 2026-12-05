import type { DbExecutor } from '~/lib/.server/db/types';

export const PHASE4_MIGRATION_VERSION = 2;

export const PHASE4_INIT_SQL = `
CREATE TABLE IF NOT EXISTS project_databases (
  id UUID PRIMARY KEY,
  owner_key TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  db_name TEXT NOT NULL UNIQUE,
  db_user TEXT NOT NULL UNIQUE,
  db_password_enc TEXT NOT NULL,
  api_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_key, workspace_id)
);

CREATE INDEX IF NOT EXISTS idx_project_databases_owner_ws
  ON project_databases(owner_key, workspace_id);
`;

export async function runPhase4Migrations(db: DbExecutor): Promise<void> {
  await db.query(PHASE4_INIT_SQL);
  await db.query(`INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`, [
    PHASE4_MIGRATION_VERSION,
  ]);
}
