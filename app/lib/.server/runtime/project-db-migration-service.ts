import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import {
  createProjectMigrationRunner,
  normalizeMigrations,
  type ProjectMigration,
  type ProjectMigrationRecord,
  type ProjectMigrationResult,
} from '~/lib/.server/runtime/project-db-migration-runner';
import { buildInstanceRuntimeDsn } from '~/lib/.server/runtime/project-db-provisioning';
import { ProjectDatabaseRegistry, type ProjectDatabaseInstance } from '~/lib/.server/runtime/project-db-registry';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

/**
 * Phase 7 — the project migration service.
 *
 * The service is the bridge between the *workspace* (where the project's
 * migration files live) and the *isolated tenant database* (where they must be
 * applied).
 *
 * The rules it enforces:
 *
 * - migrations are read from the owner's own workspace only,
 * - every file is applied through the **tenant role**, never through the admin
 *   role, so a migration cannot escape its own database,
 * - the runner is idempotent (checksum ledger) and rollbackable,
 * - the applied ledger and the instance status are updated together, so a failed
 *   migration puts the instance into `migration-failed` and every later read of
 *   that instance fails closed.
 */

export const PROJECT_MIGRATIONS_DIR = 'migrations';

export interface ProjectMigrationFile {
  id: string;
  fileName: string;
  size: number;
}

export class ProjectMigrationServiceError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProjectMigrationServiceError';
    this.code = code;
  }
}

const MIGRATION_FILE_RE = /\.sql$/i;

/**
 * Derives a stable migration id from a file name.
 *
 * The file name is the identity of the migration: renaming it creates a new
 * migration, which is exactly the behavior a checksum ledger can represent
 * without ever silently re-applying a changed statement.
 */
export function migrationIdFromFileName(fileName: string): string {
  return fileName.replace(MIGRATION_FILE_RE, '');
}

/**
 * Lists the migration files of a project, in a deterministic order.
 */
export async function listProjectMigrationFiles(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
}): Promise<ProjectMigrationFile[]> {
  const projectId = sanitizeIdSegment(input.projectId, 'default');

  let entries: Array<{ name: string; isDirectory: boolean; isFile: boolean }>;

  try {
    entries = await dockerOrchestrator.fsReaddir(input.ownerKey, projectId, PROJECT_MIGRATIONS_DIR, input.env);
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.isFile && MIGRATION_FILE_RE.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => ({
      id: migrationIdFromFileName(entry.name),
      fileName: entry.name,
      size: 0,
    }));
}

/**
 * Reads and parses every migration file of a project.
 */
export async function readProjectMigrations(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
}): Promise<ProjectMigration[]> {
  const projectId = sanitizeIdSegment(input.projectId, 'default');
  const files = await listProjectMigrationFiles(input);

  const migrations: ProjectMigration[] = [];

  for (const file of files) {
    let content: string;

    try {
      const raw = await dockerOrchestrator.fsReadFile(
        input.ownerKey,
        projectId,
        `${PROJECT_MIGRATIONS_DIR}/${file.fileName}`,
        input.env,
      );

      content = Buffer.from(raw.contentBase64, 'base64').toString('utf8');
    } catch (error) {
      throw new ProjectMigrationServiceError(
        'migration_file_unreadable',
        `The migration file "${file.fileName}" could not be read: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }

    const [parsed] = normalizeMigrations([{ id: file.id, name: file.fileName, up: content }]);

    migrations.push(parsed);
  }

  return migrations;
}

/**
 * Resolves the instance of the caller and returns a runner bound to its tenant
 * database.
 */
async function resolveRunner(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<{ runner: Awaited<ReturnType<typeof createProjectMigrationRunner>>; instance: ProjectDatabaseInstance }> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);
  const projectId = sanitizeIdSegment(input.projectId, 'default');
  const instance = await registry.findByProject(input.ownerKey, projectId);

  if (!instance) {
    throw new ProjectMigrationServiceError(
      'database_not_found',
      'The isolated project database of this project is not provisioned.',
    );
  }

  if (instance.status === 'destroyed') {
    throw new ProjectMigrationServiceError(
      'database_destroyed',
      'The isolated project database of this project was destroyed.',
    );
  }

  if (instance.status === 'suspended') {
    throw new ProjectMigrationServiceError(
      'database_unavailable',
      'The isolated project database of this project is suspended.',
    );
  }

  const dsn = await buildInstanceRuntimeDsn({ instance, env: input.env, db });

  const runner = await createProjectMigrationRunner({ instance, dsn, db, env: input.env });

  return { runner, instance };
}

/**
 * Applies the pending migrations of a project.
 */
export async function runProjectMigrations(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProjectMigrationResult> {
  const { runner } = await resolveRunner(input);
  const migrations = await readProjectMigrations(input);

  if (migrations.length === 0) {
    throw new ProjectMigrationServiceError(
      'migration_not_found',
      'No migration file was found in the "migrations" directory of this project.',
    );
  }

  return runner.run(migrations);
}

/**
 * Rolls back the migrations of a project, newest first.
 */
export async function rollbackProjectMigrations(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProjectMigrationResult> {
  const { runner } = await resolveRunner(input);
  const migrations = await readProjectMigrations(input);

  if (migrations.length === 0) {
    throw new ProjectMigrationServiceError(
      'migration_not_found',
      'No migration file was found in the "migrations" directory of this project.',
    );
  }

  return runner.rollback(migrations);
}

/**
 * Lists the migrations that were already applied to the tenant database.
 */
export async function listAppliedProjectMigrations(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProjectMigrationRecord[]> {
  const { runner } = await resolveRunner(input);

  return runner.listApplied();
}
