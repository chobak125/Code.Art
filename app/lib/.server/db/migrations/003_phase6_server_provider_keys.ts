import type { DbExecutor } from '~/lib/.server/db/types';

export const PHASE6_SERVER_KEYS_MIGRATION_VERSION = 3;

export const PHASE6_SERVER_KEYS_SQL = `
CREATE TABLE IF NOT EXISTS server_provider_keys (
  provider TEXT PRIMARY KEY,
  env_var_name TEXT NOT NULL,
  encrypted_key TEXT NOT NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (version)
VALUES (3)
ON CONFLICT (version) DO NOTHING;
`;

export async function runPhase6ServerKeysMigration(db: DbExecutor): Promise<void> {
  await db.query(PHASE6_SERVER_KEYS_SQL);
}
