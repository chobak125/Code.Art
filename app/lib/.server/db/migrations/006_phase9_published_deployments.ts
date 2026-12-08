import type { DbExecutor } from '~/lib/.server/db/types';

export async function runPhase9PublishedDeploymentsMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS published_deployments (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      workspace_id TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      custom_domain TEXT UNIQUE,
      domain_verification_token TEXT,
      domain_status TEXT NOT NULL DEFAULT 'none',
      deploy_mode TEXT NOT NULL DEFAULT 'static',
      build_dir TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'live',
      version INTEGER NOT NULL DEFAULT 1,
      last_build_log TEXT,
      published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_key, workspace_id)
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_published_deployments_owner_ws
    ON published_deployments (owner_key, workspace_id)
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_published_deployments_custom_domain
    ON published_deployments (custom_domain)
    WHERE custom_domain IS NOT NULL
  `);
}
