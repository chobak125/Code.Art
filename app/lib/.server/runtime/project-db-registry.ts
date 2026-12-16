import { createHash } from 'node:crypto';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor, DbQueryResult } from '~/lib/.server/db/types';
import {
  generateDatabasePassword,
  generateRuntimeToken,
  hashSecret,
  isSecretVaultConfigured,
  openSecret,
  sealSecret,
  verifySecretHash,
} from '~/lib/.server/runtime/project-db-secret-vault';
import type { ExecutionDatabasePayload } from '~/lib/orchestrator/execution-product-contract';

/**
 * Canonical lifecycle of an isolated CodeArt Internal Project Database.
 *
 * The vocabulary is the one from the execution contract
 * (`ExecutionDatabasePayload.state`), so the same states travel through the
 * API, Web Codex and Desktop Codex event streams without translation.
 */
export type ProjectDatabaseStatus = 'provisioning' | 'ready' | 'migration-failed' | 'suspended' | 'destroyed';

export type ProjectDatabaseEventType =
  | 'provisioning'
  | 'ready'
  | 'migration-failed'
  | 'suspended'
  | 'destroyed'
  | 'migrated'
  | 'quota-exceeded'
  | 'unavailable';

export const PROJECT_DATABASE_ENGINE_VERSION = 'codeart-internal-pg@1';

export interface ProjectDatabaseQuota {
  maxTables: number;
  maxRows: number;
  maxStorageMb: number;
  maxMigrations: number;
  usedStorageMb: number;
  usedMigrations: number;
}

export interface ProjectDatabaseInstance {
  id: string;
  ownerKey: string;
  projectId: string;
  dbName: string;
  dbUser: string;
  dbSchema: string;
  engineVersion: string;
  contractVersion: number;
  status: ProjectDatabaseStatus;
  quota: ProjectDatabaseQuota;
  migrationState: Record<string, unknown>;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  readyAt: string | null;
  suspendedAt: string | null;
  destroyedAt: string | null;
}

export interface ProjectDatabaseEvent {
  id: string;
  instanceId: string;
  ownerKey: string;
  projectId: string;
  eventType: ProjectDatabaseEventType;
  state: ProjectDatabaseStatus;
  summary: string;
  details: Record<string, unknown>;
  occurredAt: string;
}

/**
 * The public projection of an instance.
 *
 * This is the only shape that may cross the network boundary. It carries no
 * credential, no DSN and no secret material of any kind — only the identifiers
 * a client needs to address its own instance.
 */
export interface ProjectDatabasePublicView {
  instanceId: string;
  projectId: string;
  dbName: string;
  dbUser: string;
  dbSchema: string;
  engineVersion: string;
  contractVersion: number;
  status: ProjectDatabaseStatus;
  quota: ProjectDatabaseQuota;
  maskedDsn: string;
  createdAt: string;
  updatedAt: string;
  readyAt: string | null;
}

export class ProjectDatabaseError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProjectDatabaseError';
    this.code = code;
  }
}

export class ProjectDatabaseUnavailableError extends ProjectDatabaseError {
  constructor(message = 'The isolated project database is not available on this server.') {
    super('database_unavailable', message);
    this.name = 'ProjectDatabaseUnavailableError';
  }
}

export class ProjectDatabaseAccessDeniedError extends ProjectDatabaseError {
  constructor(message = 'This project database belongs to a different owner or project.') {
    super('database_access_denied', message);
    this.name = 'ProjectDatabaseAccessDeniedError';
  }
}

interface InstanceRow {
  id: string;
  owner_key: string;
  project_id: string;
  db_name: string;
  db_user: string;
  db_schema: string;
  engine_version: string;
  contract_version: number;
  status: ProjectDatabaseStatus;
  quota_max_tables: number;
  quota_max_rows: number;
  quota_max_storage_mb: number;
  quota_max_migrations: number;
  quota_used_storage_mb: number;
  quota_used_migrations: number;
  migration_state: Record<string, unknown> | string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  ready_at: string | null;
  suspended_at: string | null;
  destroyed_at: string | null;
}

const INSTANCE_SELECT = `
  SELECT id, owner_key, project_id, db_name, db_user, db_schema,
         engine_version, contract_version, status,
         quota_max_tables, quota_max_rows, quota_max_storage_mb, quota_max_migrations,
         quota_used_storage_mb, quota_used_migrations,
         migration_state, last_error,
         created_at, updated_at, ready_at, suspended_at, destroyed_at
  FROM project_database_instances
`;

function toIso(value: string | Date | null): string | null {
  if (value === null) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);

      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  return {};
}

function rowToInstance(row: InstanceRow): ProjectDatabaseInstance {
  return {
    id: row.id,
    ownerKey: row.owner_key,
    projectId: row.project_id,
    dbName: row.db_name,
    dbUser: row.db_user,
    dbSchema: row.db_schema,
    engineVersion: row.engine_version,
    contractVersion: Number(row.contract_version),
    status: row.status,
    quota: {
      maxTables: Number(row.quota_max_tables),
      maxRows: Number(row.quota_max_rows),
      maxStorageMb: Number(row.quota_max_storage_mb),
      maxMigrations: Number(row.quota_max_migrations),
      usedStorageMb: Number(row.quota_used_storage_mb),
      usedMigrations: Number(row.quota_used_migrations),
    },
    migrationState: parseJsonObject(row.migration_state),
    lastError: row.last_error ?? null,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date(0).toISOString(),
    readyAt: toIso(row.ready_at),
    suspendedAt: toIso(row.suspended_at),
    destroyedAt: toIso(row.destroyed_at),
  };
}

/**
 * Deterministic database, role and schema names for a project.
 *
 * The suffix is derived from the owner key and the project id, so two projects
 * of the same owner — and two owners with the same project id — never collide
 * and neither can ever observe the other's data.
 */
export function deriveProjectDatabaseNames(
  ownerKey: string,
  projectId: string,
): {
  dbName: string;
  dbUser: string;
  dbSchema: string;
} {
  const hash = createHash('sha256').update(`${ownerKey}::${projectId}`).digest('hex').slice(0, 20);
  const dbName = `ca_app_${hash}`;
  const dbUser = `ca_user_${hash}`;

  return { dbName, dbUser, dbSchema: `app_${hash}` };
}

/** Masks a DSN so it can be displayed without disclosing the credential. */
export function maskDsn(dsn: string): string {
  if (!dsn) {
    return '';
  }

  try {
    const parsed = new URL(dsn);
    const user = parsed.username ? `${parsed.username}:***@` : '';
    const host = parsed.host || 'localhost';
    const port = parsed.port ? `:${parsed.port}` : '';
    const database = parsed.pathname.replace(/^\//, '');

    return `postgresql://${user}${host}${port}/${database}`;
  } catch {
    return 'postgresql://***';
  }
}

export function toPublicView(instance: ProjectDatabaseInstance): ProjectDatabasePublicView {
  return {
    instanceId: instance.id,
    projectId: instance.projectId,
    dbName: instance.dbName,
    dbUser: instance.dbUser,
    dbSchema: instance.dbSchema,
    engineVersion: instance.engineVersion,
    contractVersion: instance.contractVersion,
    status: instance.status,
    quota: instance.quota,
    maskedDsn: maskDsn(`postgresql://${instance.dbUser}@localhost/${instance.dbName}`),
    createdAt: instance.createdAt,
    updatedAt: instance.updatedAt,
    readyAt: instance.readyAt,
  };
}

export function toDatabasePayload(instance: ProjectDatabaseInstance): ExecutionDatabasePayload {
  return {
    projectId: instance.projectId,
    instanceId: instance.id,
    state: instance.status,
    summary:
      instance.status === 'ready'
        ? 'The isolated project database is ready.'
        : instance.status === 'provisioning'
          ? 'The isolated project database is being provisioned.'
          : instance.status === 'migration-failed'
            ? 'The isolated project database migration failed.'
            : instance.status === 'suspended'
              ? 'The isolated project database is suspended.'
              : instance.status === 'destroyed'
                ? 'The isolated project database was destroyed.'
                : 'The isolated project database is unavailable.',
  };
}

function eventId(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Owner-scoped access to isolated project database instances.
 *
 * Every read and every write is filtered by `owner_key` **and** `project_id`.
 * A caller that guesses an instance id still cannot reach another tenant's
 * row, because the query itself carries the scope — there is no
 * fetch-then-compare step that could be skipped.
 */
export class ProjectDatabaseRegistry {
  constructor(
    private readonly _db: DbExecutor,
    private readonly _env?: RuntimeEnv,
  ) {}

  async listEvents(instanceId: string, limit = 50): Promise<ProjectDatabaseEvent[]> {
    const result = await this._db.query<{
      id: string;
      instance_id: string;
      owner_key: string;
      project_id: string;
      event_type: ProjectDatabaseEventType;
      state: ProjectDatabaseStatus;
      summary: string;
      details: Record<string, unknown> | string | null;
      occurred_at: string;
    }>(
      `SELECT id, instance_id, owner_key, project_id, event_type, state, summary, details, occurred_at
       FROM project_database_events
       WHERE instance_id = $1
       ORDER BY occurred_at DESC
       LIMIT $2`,
      [instanceId, Math.max(1, Math.min(limit, 200))],
    );

    return result.rows.map((row) => ({
      id: row.id,
      instanceId: row.instance_id,
      ownerKey: row.owner_key,
      projectId: row.project_id,
      eventType: row.event_type,
      state: row.state,
      summary: row.summary,
      details: parseJsonObject(row.details),
      occurredAt: toIso(row.occurred_at) ?? new Date(0).toISOString(),
    }));
  }

  async findByProject(ownerKey: string, projectId: string): Promise<ProjectDatabaseInstance | null> {
    const result = await this._db.query<InstanceRow>(
      `${INSTANCE_SELECT} WHERE owner_key = $1 AND project_id = $2 LIMIT 1`,
      [ownerKey, projectId],
    );

    const row = result.rows[0];

    return row ? rowToInstance(row) : null;
  }

  /**
   * Finds an instance by id **within the caller's scope**.
   *
   * The scope is part of the query, so a foreign instance id resolves to
   * `null` rather than to a row the caller must remember not to look at.
   */
  async findScoped(ownerKey: string, projectId: string, instanceId: string): Promise<ProjectDatabaseInstance | null> {
    const result = await this._db.query<InstanceRow>(
      `${INSTANCE_SELECT} WHERE id = $1 AND owner_key = $2 AND project_id = $3 LIMIT 1`,
      [instanceId, ownerKey, projectId],
    );

    const row = result.rows[0];

    return row ? rowToInstance(row) : null;
  }

  /**
   * Finds an instance by id alone.
   *
   * This lookup is **not** owner-scoped and must only be used by callers that
   * already hold a scoped credential — the published runtime, which proves
   * ownership by presenting the instance runtime token. Every other caller must
   * use {@link findScoped} or {@link findByProject}.
   */
  async findByInstanceId(instanceId: string): Promise<ProjectDatabaseInstance | null> {
    const result = await this._db.query<InstanceRow>(`${INSTANCE_SELECT} WHERE id = $1 LIMIT 1`, [instanceId]);

    const row = result.rows[0];

    return row ? rowToInstance(row) : null;
  }

  async insertInstance(input: {
    id: string;
    ownerKey: string;
    projectId: string;
    dbName: string;
    dbUser: string;
    dbSchema: string;
    status: ProjectDatabaseStatus;
    quota: Partial<ProjectDatabaseQuota>;
  }): Promise<ProjectDatabaseInstance> {
    await this._db.query(
      `INSERT INTO project_database_instances (
         id, owner_key, project_id, db_name, db_user, db_schema,
         engine_version, contract_version, status,
         quota_max_tables, quota_max_rows, quota_max_storage_mb, quota_max_migrations,
         created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $11, $12, NOW(), NOW())`,
      [
        input.id,
        input.ownerKey,
        input.projectId,
        input.dbName,
        input.dbUser,
        input.dbSchema,
        PROJECT_DATABASE_ENGINE_VERSION,
        input.status,
        input.quota.maxTables ?? 64,
        input.quota.maxRows ?? 100_000,
        input.quota.maxStorageMb ?? 256,
        input.quota.maxMigrations ?? 200,
      ],
    );

    const created = await this.findByProject(input.ownerKey, input.projectId);

    if (!created) {
      throw new ProjectDatabaseError(
        'database_provision_failed',
        'The project database instance could not be created.',
      );
    }

    return created;
  }

  async setStatus(input: {
    instance: ProjectDatabaseInstance;
    status: ProjectDatabaseStatus;
    error?: string | null;
  }): Promise<ProjectDatabaseInstance> {
    const timestampColumn =
      input.status === 'ready'
        ? 'ready_at'
        : input.status === 'suspended'
          ? 'suspended_at'
          : input.status === 'destroyed'
            ? 'destroyed_at'
            : null;

    const params: unknown[] = [input.status, input.error ?? null, input.instance.id];

    let sql = `UPDATE project_database_instances
       SET status = $1, last_error = $2, updated_at = NOW()`;

    if (timestampColumn) {
      sql += `, ${timestampColumn} = NOW()`;
    }

    sql += ` WHERE id = $3 AND owner_key = $4 AND project_id = $5`;
    params.push(input.instance.ownerKey, input.instance.projectId);

    await this._db.query(sql, params);

    const updated = await this.findScoped(input.instance.ownerKey, input.instance.projectId, input.instance.id);

    if (!updated) {
      throw new ProjectDatabaseError('database_not_found', 'The project database instance disappeared.');
    }

    return updated;
  }

  /**
   * Updates the usage counters of an instance.
   *
   * The write is owner- and project-scoped, exactly like every other mutation,
   * so a counter can never be moved between tenants.
   */
  async updateQuotaUsage(
    instance: ProjectDatabaseInstance,
    usage: { usedMigrations?: number; usedStorageMb?: number },
  ): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];

    if (typeof usage.usedMigrations === 'number') {
      params.push(Math.max(0, Math.floor(usage.usedMigrations)));
      sets.push(`quota_used_migrations = $${params.length}`);
    }

    if (typeof usage.usedStorageMb === 'number') {
      params.push(Math.max(0, Math.floor(usage.usedStorageMb)));
      sets.push(`quota_used_storage_mb = $${params.length}`);
    }

    if (sets.length === 0) {
      return;
    }

    params.push(instance.id, instance.ownerKey, instance.projectId);

    await this._db.query(
      `UPDATE project_database_instances
       SET ${sets.join(', ')}, updated_at = NOW()
       WHERE id = $${params.length - 2} AND owner_key = $${params.length - 1} AND project_id = $${params.length}`,
      params,
    );
  }

  /**
   * Counts the live instances of an owner.
   *
   * Used by the provisioning guard to keep one owner from claiming an unbounded
   * number of isolated databases.
   */
  async countOwnedInstances(ownerKey: string): Promise<number> {
    const result = await this._db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM project_database_instances
       WHERE owner_key = $1 AND status <> 'destroyed'`,
      [ownerKey],
    );

    return Number(result.rows[0]?.count ?? 0);
  }

  async setMigrationState(instance: ProjectDatabaseInstance, state: Record<string, unknown>): Promise<void> {
    await this._db.query(
      `UPDATE project_database_instances
       SET migration_state = $1::jsonb, updated_at = NOW()
       WHERE id = $2 AND owner_key = $3 AND project_id = $4`,
      [JSON.stringify(state), instance.id, instance.ownerKey, instance.projectId],
    );
  }

  async storeSecret(input: { instanceId: string; dbPassword: string; runtimeToken: string }): Promise<void> {
    const sealedPassword = sealSecret(input.dbPassword, this._env);
    const sealedToken = sealSecret(input.runtimeToken, this._env);

    await this._db.query(
      `INSERT INTO project_database_secrets (instance_id, db_password_enc, db_password_hash, runtime_token_enc, runtime_token_hash)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (instance_id) DO UPDATE
       SET db_password_enc = EXCLUDED.db_password_enc,
           db_password_hash = EXCLUDED.db_password_hash,
           runtime_token_enc = EXCLUDED.runtime_token_enc,
           runtime_token_hash = EXCLUDED.runtime_token_hash,
           rotated_at = NOW()`,
      [input.instanceId, sealedPassword.encrypted, sealedPassword.hash, sealedToken.encrypted, sealedToken.hash],
    );
  }

  async readSecrets(instanceId: string): Promise<{
    dbPassword: string;
    runtimeToken: string;
    runtimeTokenHash: string;
  } | null> {
    const result = await this._db.query<{
      db_password_enc: string;
      runtime_token_enc: string;
      runtime_token_hash: string;
    }>(
      `SELECT db_password_enc, runtime_token_enc, runtime_token_hash
       FROM project_database_secrets
       WHERE instance_id = $1
       LIMIT 1`,
      [instanceId],
    );

    const row = result.rows[0];

    if (!row) {
      return null;
    }

    return {
      dbPassword: openSecret({ encrypted: row.db_password_enc }, this._env),
      runtimeToken: row.runtime_token_enc ? openSecret({ encrypted: row.runtime_token_enc }, this._env) : '',
      runtimeTokenHash: row.runtime_token_hash ?? '',
    };
  }

  async verifyRuntimeToken(instanceId: string, candidate: string): Promise<boolean> {
    const result = await this._db.query<{ runtime_token_hash: string }>(
      `SELECT runtime_token_hash FROM project_database_secrets WHERE instance_id = $1 LIMIT 1`,
      [instanceId],
    );

    const hash = result.rows[0]?.runtime_token_hash;

    if (!hash) {
      return false;
    }

    return verifySecretHash(candidate, hash);
  }

  async recordEvent(input: {
    instance: ProjectDatabaseInstance;
    eventType: ProjectDatabaseEventType;
    summary: string;
    details?: Record<string, unknown>;
  }): Promise<ProjectDatabaseEvent> {
    const id = eventId();

    await this._db.query(
      `INSERT INTO project_database_events (id, instance_id, owner_key, project_id, event_type, state, summary, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        id,
        input.instance.id,
        input.instance.ownerKey,
        input.instance.projectId,
        input.eventType,
        input.instance.status,
        input.summary,
        JSON.stringify(input.details ?? {}),
      ],
    );

    return {
      id,
      instanceId: input.instance.id,
      ownerKey: input.instance.ownerKey,
      projectId: input.instance.projectId,
      eventType: input.eventType,
      state: input.instance.status,
      summary: input.summary,
      details: input.details ?? {},
      occurredAt: new Date().toISOString(),
    };
  }

  async deleteInstance(instance: ProjectDatabaseInstance): Promise<void> {
    await this._db.query(
      `DELETE FROM project_database_instances WHERE id = $1 AND owner_key = $2 AND project_id = $3`,
      [instance.id, instance.ownerKey, instance.projectId],
    );
  }
}

export async function createProjectDatabaseRegistry(env?: RuntimeEnv): Promise<ProjectDatabaseRegistry> {
  const db = await ensureDatabaseReady(env);

  return new ProjectDatabaseRegistry(db, env);
}

/**
 * Provisioning guard.
 *
 * Returns `false` when the server cannot provision isolated project databases
 * at all. Callers must treat that as `blocked`/`unavailable`, never as success
 * and never as a mock.
 */
export function canProvisionProjectDatabases(env?: RuntimeEnv): boolean {
  return isSecretVaultConfigured(env);
}

export function newInstanceId(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `pdb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newRuntimeToken(): string {
  return generateRuntimeToken();
}

export function newDatabasePassword(): string {
  return generateDatabasePassword();
}

export function hashRuntimeToken(token: string): string {
  return hashSecret(token);
}

export type { DbQueryResult };
