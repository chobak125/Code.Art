import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { runPhase2Migrations } from './migrations/001_phase2_init';
import { runPhase4Migrations } from './migrations/002_phase4_project_databases';
import { runPhase6ServerKeysMigration } from './migrations/003_phase6_server_provider_keys';
import { runPhase7RulesSkillsMigration } from './migrations/004_phase7_rules_skills';
import { runPhase8ChatSnapshotsMigration } from './migrations/005_phase8_chat_snapshots';
import { runPhase9PublishedDeploymentsMigration } from './migrations/006_phase9_published_deployments';
import { runPhase7BillingAccountingMigration } from './migrations/007_phase7_billing_accounting';
import { runPhase10ExecutionTimelinesMigration } from './migrations/008_phase10_execution_timelines';
import { runPhase7ProjectDatabaseInstancesMigration } from './migrations/009_phase7_project_database_instances';
import { runPhase8PublishDatabaseBindingMigration } from './migrations/010_phase8_publish_database_binding';
import { runPhase9PlanRevisionsMigration } from './migrations/011_phase9_plan_revisions';
import { runPhase10ConversationRunsMigration } from './migrations/012_phase10_conversation_runs';
import type { DbBackend, DbExecutor, DbQueryResult } from './types';
import { hashPassword } from '~/lib/.server/auth/password';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('db.client');

export type RuntimeEnv = Record<string, string | undefined>;

class PgDbBackend implements DbBackend {
  private readonly _pool: Pool;

  constructor(connectionString: string) {
    this._pool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 15),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    this._pool.on('error', (error) => {
      logger.error('Unexpected PostgreSQL pool error:', error);
    });
  }

  async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
    const result = await this._pool.query(text, params);

    return {
      rows: result.rows as T[],
      rowCount: result.rowCount,
    };
  }

  async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const client = await this._pool.connect();

    try {
      await client.query('BEGIN');

      const tx: DbExecutor = {
        async query<R = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<DbQueryResult<R>> {
          const result = await client.query(text, params);

          return {
            rows: result.rows as R[],
            rowCount: result.rowCount,
          };
        },
      };

      const output = await fn(tx);
      await client.query('COMMIT');

      return output;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this._pool.end();
  }
}

let activeBackend: DbBackend | null = null;
let activeDsn: string | null = null;
let initPromise: Promise<void> | null = null;
let testingOverrideBackend: DbBackend | null = null;

export function resolveEnvVar(key: string, env?: RuntimeEnv): string | undefined {
  return env?.[key] ?? process.env[key];
}

export function getDatabaseUrl(env?: RuntimeEnv): string | undefined {
  const url = resolveEnvVar('DATABASE_URL', env);

  if (!url || !url.trim() || url.includes('your_')) {
    return undefined;
  }

  return url.trim();
}

export function isDatabaseConfigured(env?: RuntimeEnv): boolean {
  return Boolean(testingOverrideBackend || getDatabaseUrl(env));
}

export function setDbBackendForTesting(backend: DbBackend | null): void {
  testingOverrideBackend = backend;
  initPromise = null;
}

export async function resetDbBackend(): Promise<void> {
  initPromise = null;
  testingOverrideBackend = null;

  if (activeBackend) {
    await activeBackend.close();
    activeBackend = null;
    activeDsn = null;
  }
}

export function getDbBackend(env?: RuntimeEnv): DbBackend {
  if (testingOverrideBackend) {
    return testingOverrideBackend;
  }

  const dsn = getDatabaseUrl(env);

  if (!dsn) {
    throw new Error('DATABASE_URL پیکربندی نشده است.');
  }

  if (!activeBackend || activeDsn !== dsn) {
    if (activeBackend) {
      void activeBackend.close().catch((error) => logger.warn('Error closing stale PG pool:', error));
    }

    activeBackend = new PgDbBackend(dsn);
    activeDsn = dsn;
    initPromise = null;
  }

  return activeBackend;
}

async function seedBootstrapAdmin(db: DbExecutor, env?: RuntimeEnv): Promise<void> {
  const adminEmail = resolveEnvVar('CODEART_ADMIN_EMAIL', env)?.trim().toLowerCase();
  const adminPassword = resolveEnvVar('CODEART_ADMIN_PASSWORD', env);
  const adminName = resolveEnvVar('CODEART_ADMIN_NAME', env)?.trim() || 'مدیر سیستم CodeArt';

  if (!adminEmail || !adminPassword || adminPassword.length < 6) {
    return;
  }

  const existing = await db.query<{ id: string; role: string }>(
    `SELECT id, role FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
    [adminEmail],
  );

  if (existing.rows.length > 0) {
    if (existing.rows[0].role !== 'admin') {
      await db.query(`UPDATE users SET role = 'admin', updated_at = NOW() WHERE id = $1`, [existing.rows[0].id]);
    }

    return;
  }

  const adminId = randomUUID();
  const passwordHash = hashPassword(adminPassword);

  await db.query(
    `INSERT INTO users (id, email, password_hash, name, role, credit_balance, is_active)
     VALUES ($1, $2, $3, $4, 'admin', 0, TRUE)
     ON CONFLICT (email) DO NOTHING`,
    [adminId, adminEmail, passwordHash, adminName],
  );
}

export async function ensureDatabaseReady(env?: RuntimeEnv): Promise<DbBackend> {
  const backend = getDbBackend(env);

  if (!initPromise) {
    initPromise = (async () => {
      if (testingOverrideBackend) {
        await runPhase2Migrations(backend);
        await runPhase4Migrations(backend);
        await runPhase6ServerKeysMigration(backend);
        await runPhase7RulesSkillsMigration(backend);
        await runPhase8ChatSnapshotsMigration(backend);
        await runPhase9PublishedDeploymentsMigration(backend);
        await runPhase8PublishDatabaseBindingMigration(backend);
        await runPhase9PlanRevisionsMigration(backend);
        await runPhase7BillingAccountingMigration(backend);
        await runPhase10ExecutionTimelinesMigration(backend);
        await runPhase7ProjectDatabaseInstancesMigration(backend);
        await runPhase10ConversationRunsMigration(backend);
        await seedBootstrapAdmin(backend, env);
      } else {
        // Serialize concurrent process/worker startups on fresh PostgreSQL schemas
        await backend.withTransaction(async (tx) => {
          await tx.query('SELECT pg_advisory_xact_lock(8429001)');
          await runPhase2Migrations(tx);
          await runPhase4Migrations(tx);
          await runPhase6ServerKeysMigration(tx);
          await runPhase7RulesSkillsMigration(tx);
          await runPhase8ChatSnapshotsMigration(tx);
          await runPhase9PublishedDeploymentsMigration(tx);
          await runPhase8PublishDatabaseBindingMigration(tx);
          await runPhase9PlanRevisionsMigration(tx);
          await runPhase7BillingAccountingMigration(tx);
          await runPhase10ExecutionTimelinesMigration(tx);
          await runPhase7ProjectDatabaseInstancesMigration(tx);
          await runPhase10ConversationRunsMigration(tx);
          await seedBootstrapAdmin(tx, env);
        });
      }
    })().catch((error) => {
      initPromise = null;
      throw error;
    });
  }

  await initPromise;

  return backend;
}
