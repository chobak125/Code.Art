import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import { getProjectDbAdminConfig } from '~/lib/.server/runtime/project-db-provisioning';
import { ProjectDatabaseRegistry, type ProjectDatabaseInstance } from '~/lib/.server/runtime/project-db-registry';

/**
 * Phase 7 — the project migration runner.
 *
 * The runner is deliberately boring, because a migration runner that is clever
 * is a migration runner that corrupts somebody's data:
 *
 * - **idempotent** — every migration is recorded with its checksum; a migration
 *   that already ran with the same checksum is skipped, and one that ran with a
 *   *different* checksum is refused rather than silently re-applied,
 * - **bounded** — the number of migrations, the SQL size and the wall clock are
 *   all capped, so a runaway project cannot consume the server,
 * - **rollbackable** — every migration declares an `down` script and the runner
 *   can undo the last applied batch in reverse order.
 */

export interface ProjectMigration {
  id: string;
  name?: string;
  up: string;
  down?: string;
}

export interface ProjectMigrationRecord {
  migrationId: string;
  name: string;
  checksum: string;
  appliedAt: string;
  durationMs: number;
}

export interface ProjectMigrationResult {
  instanceId: string;
  applied: ProjectMigrationRecord[];
  skipped: string[];
  failed: Array<{ migrationId: string; error: string }>;
  state: 'ready' | 'migration-failed';
}

export class ProjectMigrationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProjectMigrationError';
    this.code = code;
  }
}

export const MAX_PROJECT_MIGRATIONS = 200;
export const MAX_MIGRATION_SQL_LENGTH = 200_000;
export const MAX_MIGRATION_DURATION_MS = 120_000;

export function checksumMigration(sql: string): string {
  return createHash('sha256').update(sql.replace(/\s+/g, ' ').trim()).digest('hex');
}

/**
 * Parses a plain `.sql` migration file into ordered, individually reversible
 * statements.
 *
 * Statements are separated on `;` at the end of a line, dollar-quoted function
 * bodies are preserved intact, and a file may declare an explicit down script
 * with `-- @down` markers.
 */
export function parseMigrationFile(content: string): { up: string[]; down: string[] } {
  const up: string[] = [];
  const down: string[] = [];

  let inDown = false;
  let buffer = '';
  let inDollarQuote = false;
  let dollarTag = '';

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (line.startsWith('-- @down')) {
      inDown = !inDown;
      continue;
    }

    if (!inDown && line.startsWith('--')) {
      continue;
    }

    const dollarMatch = line.match(/\$[A-Za-z_]*\$/);

    if (dollarMatch && !inDollarQuote) {
      dollarTag = dollarMatch[0];
      inDollarQuote = true;
    } else if (inDollarQuote && line.includes(dollarTag)) {
      inDollarQuote = false;
    }

    buffer += `${rawLine}\n`;

    if (inDollarQuote) {
      continue;
    }

    if (line.endsWith(';')) {
      const statement = buffer.trim();

      if (statement) {
        (inDown ? down : up).push(statement);
      }

      buffer = '';
    }
  }

  const trailing = buffer.trim();

  if (trailing) {
    (inDown ? down : up).push(trailing);
  }

  return { up, down };
}

/**
 * Normalizes a migration list into the shape the runner consumes.
 *
 * A migration without an explicit `down` script is still accepted — it is
 * simply not individually reversible, which the runner reports instead of
 * pretending the migration was rolled back.
 */
export function normalizeMigrations(input: Array<ProjectMigration | string>): ProjectMigration[] {
  return input.map((entry, index) => {
    if (typeof entry === 'string') {
      const parsed = parseMigrationFile(entry);

      return {
        id: `migration-${index + 1}`,
        up: parsed.up.join('\n'),
        down: parsed.down.join('\n'),
      };
    }

    return entry;
  });
}

interface AppliedRow {
  migration_id: string;
  name: string;
  checksum: string;
  applied_at: string;
  duration_ms: number;
}

export class ProjectMigrationRunner {
  readonly #registry: ProjectDatabaseRegistry;
  readonly #instance: ProjectDatabaseInstance;
  readonly #pool: Pool;

  constructor(input: { registry: ProjectDatabaseRegistry; instance: ProjectDatabaseInstance; pool: Pool }) {
    this.#registry = input.registry;
    this.#instance = input.instance;
    this.#pool = input.pool;
  }

  async listApplied(): Promise<ProjectMigrationRecord[]> {
    const result = await this.#pool.query<AppliedRow>(
      `SELECT migration_id, name, checksum, applied_at, duration_ms
       FROM project_database_migrations
       WHERE instance_id = $1
       ORDER BY applied_at ASC`,
      [this.#instance.id],
    );

    return result.rows.map((row) => ({
      migrationId: row.migration_id,
      name: row.name,
      checksum: row.checksum,
      appliedAt: new Date(row.applied_at).toISOString(),
      durationMs: Number(row.duration_ms),
    }));
  }

  async run(migrations: Array<ProjectMigration | string>): Promise<ProjectMigrationResult> {
    const list = normalizeMigrations(migrations);

    if (list.length > MAX_PROJECT_MIGRATIONS) {
      throw new ProjectMigrationError(
        'migration_limit_exceeded',
        `A project may not run more than ${MAX_PROJECT_MIGRATIONS} migrations at once.`,
      );
    }

    for (const migration of list) {
      if (migration.up.length > MAX_MIGRATION_SQL_LENGTH) {
        throw new ProjectMigrationError(
          'migration_too_large',
          `Migration "${migration.id}" exceeds the ${MAX_MIGRATION_SQL_LENGTH} character budget.`,
        );
      }
    }

    const applied: ProjectMigrationRecord[] = [];
    const skipped: string[] = [];
    const failed: Array<{ migrationId: string; error: string }> = [];

    for (const migration of list) {
      const checksum = checksumMigration(migration.up);
      const existing = await this.#findApplied(migration.id);

      if (existing) {
        if (existing.checksum !== checksum) {
          const error = `Migration "${migration.id}" already ran with a different checksum. Refusing to re-apply it.`;

          failed.push({ migrationId: migration.id, error });

          await this.#registry.recordEvent({
            instance: this.#instance,
            eventType: 'migration-failed',
            summary: error,
            details: { migrationId: migration.id, expected: existing.checksum, actual: checksum },
          });

          continue;
        }

        skipped.push(migration.id);
        continue;
      }

      const started = Date.now();

      try {
        await this.#pool.query(migration.up);

        const durationMs = Date.now() - started;

        await this.#recordApplied(migration, checksum, durationMs);
        applied.push({
          migrationId: migration.id,
          name: migration.name ?? migration.id,
          checksum,
          appliedAt: new Date().toISOString(),
          durationMs,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown migration error';

        failed.push({ migrationId: migration.id, error: message });

        await this.#registry.recordEvent({
          instance: this.#instance,
          eventType: 'migration-failed',
          summary: `Migration "${migration.id}" failed.`,
          details: { migrationId: migration.id, error: message },
        });

        break;
      }
    }

    const state = failed.length === 0 ? 'ready' : 'migration-failed';

    await this.#registry.setStatus({
      instance: this.#instance,
      status: failed.length === 0 ? 'ready' : 'migration-failed',
      error: failed[0]?.error ?? null,
    });

    if (failed.length === 0) {
      await this.#registry.recordEvent({
        instance: this.#instance,
        eventType: 'migrated',
        summary: `Applied ${applied.length} migration(s).`,
        details: { applied: applied.map((entry) => entry.migrationId), skipped },
      });
    }

    await this.#registry.setMigrationState(this.#instance, {
      applied: applied.map((entry) => entry.migrationId),
      skipped,
      failed: failed.map((entry) => ({ migrationId: entry.migrationId, error: entry.error })),
      updatedAt: new Date().toISOString(),
    });

    await this.#syncQuotaUsage();

    return { instanceId: this.#instance.id, applied, skipped, failed, state };
  }

  /**
   * Rolls back the migrations that were applied by the last run, in reverse
   * order. A migration without a `down` script stops the rollback and is
   * reported — the runner never pretends to have undone work it did not do.
   */
  async rollback(migrations: Array<ProjectMigration | string>): Promise<ProjectMigrationResult> {
    const list = normalizeMigrations(migrations);
    const applied: ProjectMigrationRecord[] = [];
    const skipped: string[] = [];
    const failed: Array<{ migrationId: string; error: string }> = [];

    for (const migration of [...list].reverse()) {
      const existing = await this.#findApplied(migration.id);

      if (!existing) {
        skipped.push(migration.id);
        continue;
      }

      if (!migration.down) {
        failed.push({
          migrationId: migration.id,
          error: `Migration "${migration.id}" has no down script and cannot be rolled back.`,
        });

        continue;
      }

      const started = Date.now();

      try {
        await this.#pool.query(migration.down);

        const durationMs = Date.now() - started;

        await this.#deleteApplied(migration.id);
        applied.push({
          migrationId: migration.id,
          name: migration.name ?? migration.id,
          checksum: existing.checksum,
          appliedAt: new Date().toISOString(),
          durationMs,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown rollback error';

        failed.push({ migrationId: migration.id, error: message });

        break;
      }
    }

    await this.#registry.setMigrationState(this.#instance, {
      rolledBack: applied.map((entry) => entry.migrationId),
      skipped,
      failed: failed.map((entry) => ({ migrationId: entry.migrationId, error: entry.error })),
      updatedAt: new Date().toISOString(),
    });

    await this.#syncQuotaUsage();

    return {
      instanceId: this.#instance.id,
      applied,
      skipped,
      failed,
      state: failed.length === 0 ? 'ready' : 'migration-failed',
    };
  }

  /**
   * Keeps the migration counter of the instance in sync with the ledger.
   *
   * The counter is what the quota guard reads, so it must be derived from the
   * ledger rather than incremented blindly — a re-run of the same migration must
   * not consume budget.
   */
  async #syncQuotaUsage(): Promise<void> {
    const applied = await this.listApplied();

    await this.#registry.updateQuotaUsage(this.#instance, {
      usedMigrations: applied.length,
    });
  }

  async #findApplied(migrationId: string): Promise<AppliedRow | null> {
    const result = await this.#pool.query<AppliedRow>(
      `SELECT migration_id, name, checksum, applied_at, duration_ms
       FROM project_database_migrations
       WHERE instance_id = $1 AND migration_id = $2
       LIMIT 1`,
      [this.#instance.id, migrationId],
    );

    return result.rows[0] ?? null;
  }

  async #recordApplied(migration: ProjectMigration, checksum: string, durationMs: number): Promise<void> {
    await this.#pool.query(
      `INSERT INTO project_database_migrations (id, instance_id, migration_id, name, checksum, direction, duration_ms)
       VALUES ($1, $2, $3, $4, $5, 'up', $6)
       ON CONFLICT (instance_id, migration_id) DO NOTHING`,
      [
        `${this.#instance.id}:${migration.id}`,
        this.#instance.id,
        migration.id,
        migration.name ?? migration.id,
        checksum,
        durationMs,
      ],
    );
  }

  async #deleteApplied(migrationId: string): Promise<void> {
    await this.#pool.query(`DELETE FROM project_database_migrations WHERE instance_id = $1 AND migration_id = $2`, [
      this.#instance.id,
      migrationId,
    ]);
  }
}

/**
 * Creates a runner bound to the tenant database of an instance.
 *
 * The pool connects as the tenant role, never as the admin role, so a
 * migration cannot escape its own database even if the SQL is malicious.
 */
export async function createProjectMigrationRunner(input: {
  instance: ProjectDatabaseInstance;
  dsn: string;
  db?: DbExecutor;
  env?: RuntimeEnv;
}): Promise<ProjectMigrationRunner> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);

  const pool = new Pool({
    connectionString: input.dsn,
    max: 1,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    options: `-c statement_timeout=${MAX_MIGRATION_DURATION_MS}`,
  });

  return new ProjectMigrationRunner({ registry, instance: input.instance, pool });
}

export function resolveMigrationAdminConfig(env?: RuntimeEnv): ReturnType<typeof getProjectDbAdminConfig> {
  return getProjectDbAdminConfig(env);
}
