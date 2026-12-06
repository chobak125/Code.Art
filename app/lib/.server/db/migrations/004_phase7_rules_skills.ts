import type { DbExecutor } from '~/lib/.server/db/types';

export const PHASE7_RULES_SKILLS_MIGRATION_VERSION = 4;

export const PHASE7_RULES_SKILLS_SQL = `
CREATE TABLE IF NOT EXISTS user_rules_skills (
  id UUID PRIMARY KEY,
  owner_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('rule', 'skill')),
  scope TEXT NOT NULL CHECK (scope IN ('account', 'project')),
  project_id TEXT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  always_apply BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_rules_skills_owner
  ON user_rules_skills (owner_key, scope, project_id, updated_at DESC);

INSERT INTO schema_migrations (version)
VALUES (4)
ON CONFLICT (version) DO NOTHING;
`;

export async function runPhase7RulesSkillsMigration(db: DbExecutor): Promise<void> {
  await db.query(PHASE7_RULES_SKILLS_SQL);
}
