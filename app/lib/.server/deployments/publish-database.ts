import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import { ProjectDatabaseRegistry, type ProjectDatabaseInstance } from '~/lib/.server/runtime/project-db-registry';
import { executeInstanceSql, ProjectSqlError } from '~/lib/.server/runtime/project-db-tenant';

/**
 * Phase 8 — the bridge between the isolated project database and the publish
 * pipeline.
 *
 * The contract is deliberately narrow:
 *
 * - The build snapshot receives a **credential reference**, never a credential.
 *   The reference contains identifiers only (instance id, database name, schema,
 *   role name). The password and the runtime token stay inside the server-side
 *   vault and are never written to disk, never returned by the API and never
 *   placed in the artifact.
 * - A release is **blocked** when the database is unavailable, suspended,
 *   destroyed, in `migration-failed`, or when the migration ledger reports a
 *   failure. A blocked release never reaches the live directory.
 * - The health check covers three things: **connectivity**, **migration state**
 *   and the **primary flow** of the project (its declared primary table, or a
 *   trivial round trip when the project declares none).
 */

export const PUBLISH_DATABASE_REFERENCE_FILE = 'CODEART_DATABASE_REFERENCE.json';

export type DeployMode = 'static' | 'fullstack';

export interface DeployDatabaseReference {
  instanceId: string;
  projectId: string;
  dbName: string;
  dbUser: string;
  dbSchema: string;
  engineVersion: string;

  /**
   * An opaque, non-secret handle of the credential. It resolves to the real
   * credential only inside the server process, through the vault.
   */
  credentialRef: string;
  runtimeTokenRef: string;
}

export interface DeployDatabaseHealth {
  ok: boolean;
  code: string | null;
  message: string;
  checks: {
    connectivity: boolean;
    migrationState: boolean;
    primaryFlow: boolean;
  };
}

export class PublishDatabaseError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PublishDatabaseError';
    this.code = code;
  }
}

const PG_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

function isMigrationFailed(instance: ProjectDatabaseInstance): boolean {
  const state = instance.migrationState ?? {};

  if (instance.status === 'migration-failed') {
    return true;
  }

  if (state.failed === true || state.status === 'migration-failed') {
    return true;
  }

  return Array.isArray(state.failed) && state.failed.length > 0;
}

function primaryTableOf(instance: ProjectDatabaseInstance): string | null {
  const state = instance.migrationState ?? {};
  const raw = state.primaryTable ?? state.primary_table;

  if (typeof raw !== 'string' || !PG_IDENT_RE.test(raw)) {
    return null;
  }

  return raw;
}

/**
 * Resolves the isolated database of a project inside the caller's own scope.
 *
 * A foreign workspace resolves to `null` — the scope check is part of the
 * query, so it is impossible to reach another project's instance by guessing
 * an id.
 */
export async function resolvePublishDatabase(input: {
  ownerKey: string;
  workspaceId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<{ instance: ProjectDatabaseInstance; reference: DeployDatabaseReference } | null> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);
  const instance = await registry.findByProject(input.ownerKey, input.workspaceId);

  if (!instance) {
    return null;
  }

  const reference: DeployDatabaseReference = {
    instanceId: instance.id,
    projectId: instance.projectId,
    dbName: instance.dbName,
    dbUser: instance.dbUser,
    dbSchema: instance.dbSchema,
    engineVersion: instance.engineVersion,
    credentialRef: `codeart-db://${instance.id}`,
    runtimeTokenRef: `codeart-db-token://${instance.id}`,
  };

  return { instance, reference };
}

/**
 * The reference that is safe to write into a build snapshot.
 *
 * It carries identifiers only. No DSN, no password, no runtime token.
 */
export function toSnapshotReference(reference: DeployDatabaseReference): Record<string, string> {
  return {
    instanceId: reference.instanceId,
    projectId: reference.projectId,
    dbName: reference.dbName,
    dbUser: reference.dbUser,
    dbSchema: reference.dbSchema,
    engineVersion: reference.engineVersion,
    credentialRef: reference.credentialRef,
    runtimeTokenRef: reference.runtimeTokenRef,
  };
}

/**
 * Blocks the release when the database cannot serve it.
 */
export function assertReleaseNotBlocked(instance: ProjectDatabaseInstance): void {
  if (isMigrationFailed(instance)) {
    throw new PublishDatabaseError(
      'database_migration_failed',
      'انتشار نسخه جدید مسدود شد: migration دیتابیس پروژه با خطا مواجه شده است.',
    );
  }

  if (instance.status !== 'ready') {
    throw new PublishDatabaseError(
      'database_unavailable',
      `انتشار نسخه جدید مسدود شد: دیتابیس داخلی پروژه در وضعیت ${instance.status} است.`,
    );
  }
}

/**
 * Runs the release health check of the isolated database.
 *
 * The check covers connectivity, migration state and the primary flow of the
 * project. It never throws: the result describes exactly which check failed,
 * so the caller can decide to block the release.
 */
export async function runDeployDatabaseHealthCheck(input: {
  instance: ProjectDatabaseInstance;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<DeployDatabaseHealth> {
  const checks = { connectivity: false, migrationState: false, primaryFlow: false };
  const { instance } = input;

  if (isMigrationFailed(instance)) {
    return {
      ok: false,
      code: 'database_migration_failed',
      message: 'migration دیتابیس پروژه با خطا مواجه شده است.',
      checks,
    };
  }

  if (instance.status !== 'ready') {
    return {
      ok: false,
      code: 'database_unavailable',
      message: `دیتابیس داخلی پروژه در وضعیت ${instance.status} است.`,
      checks,
    };
  }

  checks.migrationState = true;

  try {
    await executeInstanceSql({
      instance,
      sql: 'SELECT 1 AS codeart_connectivity_probe',
      env: input.env,
      db: input.db,
      operation: 'read',
    });

    checks.connectivity = true;
  } catch (error) {
    const code = error instanceof ProjectSqlError ? error.code : 'database_unavailable';

    return {
      ok: false,
      code,
      message: error instanceof Error ? error.message : 'اتصال به دیتابیس داخلی برقرار نشد.',
      checks,
    };
  }

  const primaryTable = primaryTableOf(instance);

  try {
    await executeInstanceSql({
      instance,
      sql: primaryTable ? `SELECT 1 FROM "${primaryTable}" LIMIT 1` : 'SELECT 1 AS codeart_primary_flow_probe',
      env: input.env,
      db: input.db,
      operation: 'read',
    });

    checks.primaryFlow = true;
  } catch (error) {
    return {
      ok: false,
      code: 'database_primary_flow_failed',
      message: error instanceof Error ? error.message : 'جریان اصلی برنامه روی دیتابیس داخلی اجرا نشد.',
      checks,
    };
  }

  return {
    ok: true,
    code: null,
    message: 'دیتابیس داخلی پروژه آماده است.',
    checks,
  };
}
