import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { ensureDatabaseReady, getDatabaseUrl, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import {
  ProjectDatabaseRegistry,
  deriveProjectDatabaseNames,
  newDatabasePassword,
  newInstanceId,
  newRuntimeToken,
  toPublicView,
  type ProjectDatabaseInstance,
  type ProjectDatabasePublicView,
  type ProjectDatabaseQuota,
} from '~/lib/.server/runtime/project-db-registry';
import { isSecretVaultConfigured, openSecret } from '~/lib/.server/runtime/project-db-secret-vault';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

/**
 * Phase 7 — provisioning and lifecycle of isolated CodeArt Internal Project
 * Databases.
 *
 * The invariant this module enforces is simple and absolute:
 *
 *   **A project can only ever reach its own database.**
 *
 * It reaches that by deriving the database name, the role name and the schema
 * name from `sha256(ownerKey :: projectId)`, by provisioning the role with
 * `NOSUPERUSER NOCREATEDB NOCREATEROLE`, by granting the role access to
 * exactly one database, and by never handing a caller anything but its own
 * instance.
 */

const PG_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

const MANAGED_ENV_KEYS = [
  'DATABASE_URL',
  'CODEART_DB_PROJECT_ID',
  'CODEART_DB_PROJECT_TOKEN',
  'CODEART_DB_REST_URL',
  'VITE_CODEART_DB_REST_URL',
  'VITE_CODEART_DB_PROJECT_ID',
] as const;

export class ProjectDatabaseProvisioningError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProjectDatabaseProvisioningError';
    this.code = code;
  }
}

export class ProjectDatabaseUnavailableError extends ProjectDatabaseProvisioningError {
  constructor(message = 'The isolated project database service is not available on this server.') {
    super('database_unavailable', message);
    this.name = 'ProjectDatabaseUnavailableError';
  }
}

export class ProjectDatabaseQuotaError extends ProjectDatabaseProvisioningError {
  constructor(message: string) {
    super('database_quota_exceeded', message);
    this.name = 'ProjectDatabaseQuotaError';
  }
}

export function assertSafePgIdentifier(name: string, label = 'شناسه SQL'): string {
  if (!PG_IDENT_RE.test(name)) {
    throw new ProjectDatabaseProvisioningError('database_invalid_identifier', `${label} نامعتبر است: ${name}`);
  }

  return name;
}

function quoteIdent(ident: string): string {
  assertSafePgIdentifier(ident);

  return `"${ident}"`;
}

export function getProjectDbAdminConfig(env?: RuntimeEnv): {
  adminUrl: string;
  hostForServer: string;
  portForServer: number;
  hostForContainer: string;
  portForContainer: number;
} {
  const rawAdmin = resolveEnvVar('PROJECT_DB_ADMIN_URL', env)?.trim();
  const adminUrl = rawAdmin && !rawAdmin.includes('your_') ? rawAdmin : getDatabaseUrl(env);

  if (!adminUrl) {
    throw new ProjectDatabaseUnavailableError(
      'برای راه‌اندازی دیتابیس داخلی، متغیر DATABASE_URL یا PROJECT_DB_ADMIN_URL باید در سرور تنظیم شده باشد.',
    );
  }

  const parsed = new URL(adminUrl);
  const serverHost = parsed.hostname || '127.0.0.1';
  const serverPort = Number(parsed.port || 5432);

  const overrideContainerHost = resolveEnvVar('PROJECT_DB_CONTAINER_HOST', env)?.trim();
  const isLoopback = serverHost === '127.0.0.1' || serverHost === 'localhost' || serverHost === '::1';
  const hostForContainer = overrideContainerHost || (isLoopback ? 'host.docker.internal' : serverHost);

  const overrideContainerPort = Number(resolveEnvVar('PROJECT_DB_CONTAINER_PORT', env) || 0);
  const portForContainer = overrideContainerPort > 0 ? overrideContainerPort : serverPort;

  return {
    adminUrl,
    hostForServer: serverHost,
    portForServer: serverPort,
    hostForContainer,
    portForContainer,
  };
}

const adminPools = new Map<string, Pool>();

function getAdminPool(adminUrl: string): Pool {
  let pool = adminPools.get(adminUrl);

  if (!pool) {
    pool = new Pool({
      connectionString: adminUrl,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    adminPools.set(adminUrl, pool);
  }

  return pool;
}

export async function closeAllProjectDbAdminPools(): Promise<void> {
  await Promise.all([...adminPools.values()].map((pool) => pool.end().catch(() => undefined)));
  adminPools.clear();
}

/**
 * Creates (or repairs) the isolated role, database and schema for a project.
 *
 * The role is created with the narrowest possible privileges: it may log in and
 * it owns exactly one database. It can never create databases, never create
 * roles and never read another tenant's data.
 */
export async function ensureIsolatedDatabaseObjects(input: {
  dbName: string;
  dbUser: string;
  dbSchema: string;
  password: string;
  adminPool: Pool;
}): Promise<void> {
  const { dbName, dbUser, dbSchema, password, adminPool } = input;

  assertSafePgIdentifier(dbName, 'نام دیتابیس');
  assertSafePgIdentifier(dbUser, 'نام نقش');
  assertSafePgIdentifier(dbSchema, 'نام schema');

  const escapedLiteral = password.replace(/'/g, "''");
  const quotedUser = quoteIdent(dbUser);
  const quotedDb = quoteIdent(dbName);
  const quotedSchema = quoteIdent(dbSchema);

  const roleCheck = await adminPool.query(`SELECT 1 FROM pg_roles WHERE rolname = $1 LIMIT 1`, [dbUser]);

  if (roleCheck.rows.length === 0) {
    await adminPool.query(
      `CREATE ROLE ${quotedUser} WITH LOGIN PASSWORD '${escapedLiteral}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`,
    );
  } else {
    await adminPool.query(
      `ALTER ROLE ${quotedUser} WITH LOGIN PASSWORD '${escapedLiteral}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`,
    );
  }

  const dbCheck = await adminPool.query(`SELECT 1 FROM pg_database WHERE datname = $1 LIMIT 1`, [dbName]);

  if (dbCheck.rows.length === 0) {
    await adminPool.query(`CREATE DATABASE ${quotedDb} OWNER ${quotedUser}`);
  }

  /*
   * The role gets full rights on its own database and nothing else. `PUBLIC`
   * is revoked first so no other tenant role inherits a path into it.
   */
  await adminPool.query(`REVOKE ALL ON DATABASE ${quotedDb} FROM PUBLIC`);
  await adminPool.query(`GRANT ALL PRIVILEGES ON DATABASE ${quotedDb} TO ${quotedUser}`);

  const tenantPool = new Pool({
    connectionString: `postgres://${encodeURIComponent(dbUser)}:${encodeURIComponent(password)}@localhost/${dbName}`,
    max: 1,
    connectionTimeoutMillis: 5_000,
  });

  try {
    await tenantPool.query(`CREATE SCHEMA IF NOT EXISTS ${quotedSchema} AUTHORIZATION ${quotedUser}`);
    await tenantPool.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
    await tenantPool.query(`GRANT ALL ON SCHEMA public TO ${quotedUser}`);
  } finally {
    await tenantPool.end().catch(() => undefined);
  }
}

export function buildTenantDsn(input: {
  dbUser: string;
  dbPassword: string;
  dbName: string;
  host: string;
  port: number;
}): string {
  return `postgres://${encodeURIComponent(input.dbUser)}:${encodeURIComponent(input.dbPassword)}@${input.host}:${input.port}/${input.dbName}`;
}

export function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) {
      continue;
    }

    const eqIdx = line.indexOf('=');

    if (eqIdx <= 0) {
      continue;
    }

    const key = line.slice(0, eqIdx).trim();

    let val = line.slice(eqIdx + 1).trim();

    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }

    if (key) {
      result[key] = val;
    }
  }

  return result;
}

export function serializeEnvFile(vars: Record<string, string>): string {
  const lines = Object.entries(vars)
    .filter(([k]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
    .map(([k, v]) => {
      const safe = /[\s#"']/.test(v) ? JSON.stringify(v) : v;

      return `${k}=${safe}`;
    });

  return lines.join('\n') + (lines.length > 0 ? '\n' : '');
}

export async function readWorkspaceEnvVars(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<Record<string, string>> {
  try {
    const file = await dockerOrchestrator.fsReadFile(ownerKey, workspaceId, '.env', env);

    return parseEnvFile(Buffer.from(file.contentBase64, 'base64').toString('utf8'));
  } catch {
    return {};
  }
}

export async function writeWorkspaceEnvVars(
  ownerKey: string,
  workspaceId: string,
  vars: Record<string, string>,
  env?: RuntimeEnv,
): Promise<void> {
  await dockerOrchestrator.fsWriteFile(ownerKey, workspaceId, '.env', serializeEnvFile(vars), false, env);
}

/**
 * Injects the project database reference into the workspace `.env`.
 *
 * The runtime token is written **server-side only**, into the workspace `.env`
 * file that belongs to the isolated runtime. It is never returned to the
 * browser and never included in a model prompt.
 */
export async function syncDatabaseEnvToWorkspace(input: {
  ownerKey: string;
  workspaceId: string;
  instance: ProjectDatabaseInstance;
  runtimeToken: string;
  env?: RuntimeEnv;
}): Promise<void> {
  const cfg = getProjectDbAdminConfig(input.env);

  const dsn = buildTenantDsn({
    dbUser: input.instance.dbUser,
    dbPassword: input.runtimeToken,
    dbName: input.instance.dbName,
    host: cfg.hostForContainer,
    port: cfg.portForContainer,
  });

  const existing = await readWorkspaceEnvVars(input.ownerKey, input.workspaceId, input.env);

  const merged: Record<string, string> = {
    ...existing,
    DATABASE_URL: dsn,
    CODEART_DB_PROJECT_ID: input.instance.id,
    CODEART_DB_PROJECT_TOKEN: input.runtimeToken,
    CODEART_DB_REST_URL: '/api/project-db/rest',
    VITE_CODEART_DB_REST_URL: '/api/project-db/rest',
    VITE_CODEART_DB_PROJECT_ID: input.instance.id,
  };

  await writeWorkspaceEnvVars(input.ownerKey, input.workspaceId, merged, input.env);
}

export function removeManagedDatabaseEnvVars(vars: Record<string, string>): Record<string, string> {
  const next = { ...vars };

  for (const key of MANAGED_ENV_KEYS) {
    delete next[key];
  }

  return next;
}

export interface ProvisionProjectDatabaseResult {
  instance: ProjectDatabaseInstance;
  view: ProjectDatabasePublicView;
  runtimeToken: string;
}

/**
 * Provisions (or repairs) the isolated database of a project.
 *
 * The function is idempotent: calling it twice for the same owner/project
 * returns the same instance and rotates nothing.
 */
export async function provisionProjectDatabase(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProvisionProjectDatabaseResult> {
  const env = input.env;

  if (!isSecretVaultConfigured(env)) {
    throw new ProjectDatabaseUnavailableError(
      'The project database secret vault is not configured on this server (CODEART_DB_SECRET_KEY).',
    );
  }

  const projectId = sanitizeIdSegment(input.projectId, 'default');
  const db = input.db ?? (await ensureDatabaseReady(env));
  const registry = new ProjectDatabaseRegistry(db, env);
  const cfg = getProjectDbAdminConfig(env);
  const adminPool = getAdminPool(cfg.adminUrl);
  const names = deriveProjectDatabaseNames(input.ownerKey, projectId);

  const existing = await registry.findByProject(input.ownerKey, projectId);

  if (existing) {
    if (existing.status === 'destroyed') {
      throw new ProjectDatabaseProvisioningError(
        'database_destroyed',
        'This project database was destroyed. Provision a new project to create a new instance.',
      );
    }

    /*
     * Repair path: the role or the database may have been dropped out of band.
     * Recreating them keeps the instance usable without changing its identity.
     */
    const secrets = await registry.readSecrets(existing.id);

    if (!secrets) {
      throw new ProjectDatabaseUnavailableError('The project database secret could not be read.');
    }

    await ensureIsolatedDatabaseObjects({
      dbName: existing.dbName,
      dbUser: existing.dbUser,
      dbSchema: existing.dbSchema,
      password: secrets.dbPassword,
      adminPool,
    });

    const runtimeToken = secrets.runtimeToken || newRuntimeToken();

    if (!secrets.runtimeToken) {
      await registry.storeSecret({ instanceId: existing.id, dbPassword: secrets.dbPassword, runtimeToken });
    }

    return {
      instance: existing,
      view: toPublicView(existing),
      runtimeToken,
    };
  }

  const instanceId = newInstanceId();
  const dbPassword = newDatabasePassword();
  const runtimeToken = newRuntimeToken();

  const created = await registry.insertInstance({
    id: instanceId,
    ownerKey: input.ownerKey,
    projectId,
    dbName: names.dbName,
    dbUser: names.dbUser,
    dbSchema: names.dbSchema,
    status: 'provisioning',
    quota: {} as Partial<ProjectDatabaseQuota>,
  });

  await registry.recordEvent({
    instance: created,
    eventType: 'provisioning',
    summary: 'Provisioning the isolated project database.',
    details: { engineVersion: created.engineVersion, contractVersion: created.contractVersion },
  });

  try {
    await ensureIsolatedDatabaseObjects({
      dbName: created.dbName,
      dbUser: created.dbUser,
      dbSchema: created.dbSchema,
      password: dbPassword,
      adminPool,
    });

    await registry.storeSecret({ instanceId: created.id, dbPassword, runtimeToken });

    const ready = await registry.setStatus({ instance: created, status: 'ready' });

    await registry.recordEvent({
      instance: ready,
      eventType: 'ready',
      summary: 'The isolated project database is ready.',
      details: { dbName: ready.dbName, dbSchema: ready.dbSchema },
    });

    return { instance: ready, view: toPublicView(ready), runtimeToken };
  } catch (error) {
    const failed = await registry.setStatus({
      instance: created,
      status: 'migration-failed',
      error: error instanceof Error ? error.message : 'unknown provisioning error',
    });

    await registry.recordEvent({
      instance: failed,
      eventType: 'migration-failed',
      summary: 'The isolated project database could not be provisioned.',
      details: { error: error instanceof Error ? error.message : 'unknown' },
    });

    throw error;
  }
}

/**
 * Resumes a suspended instance.
 *
 * The inverse of {@link suspendProjectDatabase}: the instance keeps its data and
 * its identity, and it becomes usable again. A destroyed instance can never be
 * resumed — its database and role are gone.
 */
export async function resumeProjectDatabase(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProjectDatabaseInstance> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);
  const projectId = sanitizeIdSegment(input.projectId, 'default');

  const instance = await registry.findByProject(input.ownerKey, projectId);

  if (!instance) {
    throw new ProjectDatabaseProvisioningError('database_not_found', 'The project database instance was not found.');
  }

  if (instance.status === 'destroyed') {
    throw new ProjectDatabaseProvisioningError(
      'database_destroyed',
      'This project database was destroyed and cannot be resumed.',
    );
  }

  if (instance.status !== 'suspended') {
    throw new ProjectDatabaseProvisioningError(
      'database_not_suspended',
      `This project database is ${instance.status} and does not need to be resumed.`,
    );
  }

  const resumed = await registry.setStatus({ instance, status: 'ready', error: null });

  await registry.recordEvent({
    instance: resumed,
    eventType: 'ready',
    summary: 'The isolated project database was resumed.',
    details: { previousStatus: 'suspended' },
  });

  return resumed;
}

/**
 * Suspends an instance.
 *
 * A suspended instance keeps its data but refuses every operation until it is
 * resumed, which is the correct behavior for a quota or policy violation.
 */
export async function suspendProjectDatabase(input: {
  ownerKey: string;
  projectId: string;
  reason?: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProjectDatabaseInstance> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);
  const projectId = sanitizeIdSegment(input.projectId, 'default');

  const instance = await registry.findByProject(input.ownerKey, projectId);

  if (!instance) {
    throw new ProjectDatabaseProvisioningError('database_not_found', 'The project database instance was not found.');
  }

  const suspended = await registry.setStatus({
    instance,
    status: 'suspended',
    error: input.reason ?? null,
  });

  await registry.recordEvent({
    instance: suspended,
    eventType: 'suspended',
    summary: input.reason ?? 'The isolated project database was suspended.',
  });

  return suspended;
}

/**
 * Destroys an instance and drops its database and role.
 *
 * The audit trail survives the deletion of the operational row: the event is
 * written before the instance is removed so the lifecycle remains reviewable.
 */
export async function destroyProjectDatabase(input: {
  ownerKey: string;
  projectId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<void> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);
  const projectId = sanitizeIdSegment(input.projectId, 'default');
  const instance = await registry.findByProject(input.ownerKey, projectId);

  if (!instance) {
    return;
  }

  const destroyed = await registry.setStatus({ instance, status: 'destroyed' });

  await registry.recordEvent({
    instance: destroyed,
    eventType: 'destroyed',
    summary: 'The isolated project database was destroyed.',
  });

  try {
    const cfg = getProjectDbAdminConfig(input.env);
    const adminPool = getAdminPool(cfg.adminUrl);
    const quotedDb = quoteIdent(instance.dbName);
    const quotedUser = quoteIdent(instance.dbUser);

    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [instance.dbName],
    );

    await adminPool.query(`DROP DATABASE IF EXISTS ${quotedDb}`);
    await adminPool.query(`DROP ROLE IF EXISTS ${quotedUser}`);
  } catch {
    /* the operational objects may already be gone; the instance is still destroyed */
  }

  await registry.deleteInstance(instance);

  const currentEnv = await readWorkspaceEnvVars(input.ownerKey, projectId, input.env);
  const cleaned = removeManagedDatabaseEnvVars(currentEnv);

  if (Object.keys(cleaned).length > 0) {
    await writeWorkspaceEnvVars(input.ownerKey, projectId, cleaned, input.env);
  } else {
    await dockerOrchestrator.fsRm(input.ownerKey, projectId, '.env', { force: true }, input.env).catch(() => undefined);
  }
}

/**
 * Builds a runtime DSN for an instance.
 *
 * Only server-side code (the isolated runtime bridge) may call this. The
 * password comes out of the vault and never leaves the server process.
 */
export async function buildInstanceRuntimeDsn(input: {
  instance: ProjectDatabaseInstance;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<string> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);
  const secrets = await registry.readSecrets(input.instance.id);

  if (!secrets) {
    throw new ProjectDatabaseUnavailableError('The project database secret could not be read.');
  }

  const cfg = getProjectDbAdminConfig(input.env);

  return buildTenantDsn({
    dbUser: input.instance.dbUser,
    dbPassword: secrets.dbPassword,
    dbName: input.instance.dbName,
    host: cfg.hostForServer,
    port: cfg.portForServer,
  });
}

/**
 * Verifies a runtime token against the stored hash without exposing it.
 */
export async function verifyInstanceRuntimeToken(input: {
  instanceId: string;
  token: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<boolean> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);

  return registry.verifyRuntimeToken(input.instanceId, input.token);
}

export { openSecret };
export { createHash as _createHash };
