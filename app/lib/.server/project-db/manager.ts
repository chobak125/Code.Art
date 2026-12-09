import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { ensureDatabaseReady, getDatabaseUrl, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

const PG_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

const MANAGED_ENV_KEYS = [
  'DATABASE_URL',
  'CODEART_DB_PROJECT_ID',
  'CODEART_DB_ANON_KEY',
  'VITE_CODEART_DB_URL',
  'VITE_CODEART_DB_PROJECT_ID',
  'VITE_CODEART_DB_ANON_KEY',
] as const;

export interface ProjectDatabaseRecord {
  id: string;
  ownerKey: string;
  workspaceId: string;
  dbName: string;
  dbUser: string;
  apiKey: string;
  status: 'active' | 'disabled';
  hostDsn: string;
  containerDsn: string;
  maskedDsn: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTableColumn {
  name: string;
  dataType: string;
  isNullable: boolean;
  defaultValue: string | null;
}

export interface ProjectTableInfo {
  name: string;
  estimatedRows: number;
  columns: ProjectTableColumn[];
}

export interface ProjectSqlResult {
  command: string;
  rowCount: number;
  columns: string[];
  rows: Record<string, unknown>[];
  durationMs: number;
}

interface RawProjectDbRow {
  id: string;
  owner_key: string;
  workspace_id: string;
  db_name: string;
  db_user: string;
  db_password_enc: string;
  api_key: string;
  status: 'active' | 'disabled';
  created_at: string;
  updated_at: string;
}

const adminPools = new Map<string, Pool>();
const tenantPools = new Map<string, Pool>();

export function assertSafePgIdentifier(name: string, label = 'شناسه SQL'): string {
  if (!PG_IDENT_RE.test(name)) {
    throw new Error(`${label} نامعتبر است: ${name}`);
  }

  return name;
}

function quoteIdent(ident: string): string {
  assertSafePgIdentifier(ident);
  return `"${ident}"`;
}

function deriveEncryptionKey(env?: RuntimeEnv): Buffer {
  const secret = resolveEnvVar('SESSION_SECRET', env) || 'codeart-dev-session-secret';
  return createHash('sha256').update(`project-db:${secret}`).digest();
}

export function encryptDbPassword(plain: string, env?: RuntimeEnv): string {
  const key = deriveEncryptionKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `v1:${Buffer.from(iv).toString('hex')}:${Buffer.from(tag).toString('hex')}:${Buffer.from(encrypted).toString('hex')}`;
}

export function decryptDbPassword(payload: string, env?: RuntimeEnv): string {
  const parts = payload.split(':');

  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('فرمت رمز رمزنگاری‌شده دیتابیس نامعتبر است.');
  }

  const key = deriveEncryptionKey(env);
  const iv = Buffer.from(parts[1], 'hex');
  const tag = Buffer.from(parts[2], 'hex');
  const ciphertext = Buffer.from(parts[3], 'hex');

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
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
    throw new Error(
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

function getTenantPool(dsn: string): Pool {
  let pool = tenantPools.get(dsn);

  if (!pool) {
    pool = new Pool({
      connectionString: dsn,
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      options: '-c statement_timeout=10000',
    });
    tenantPools.set(dsn, pool);
  }

  return pool;
}

async function closeTenantPool(dsn: string): Promise<void> {
  const existing = tenantPools.get(dsn);

  if (existing) {
    tenantPools.delete(dsn);
    await existing.end().catch(() => undefined);
  }
}

export async function closeAllProjectDbPools(): Promise<void> {
  await Promise.all([
    ...[...adminPools.values()].map((p) => p.end().catch(() => undefined)),
    ...[...tenantPools.values()].map((p) => p.end().catch(() => undefined)),
  ]);
  adminPools.clear();
  tenantPools.clear();
}

export function buildTenantIdentifiers(
  ownerKey: string,
  workspaceId: string,
): {
  dbName: string;
  dbUser: string;
  cleanWorkspaceId: string;
} {
  const cleanWorkspaceId = sanitizeIdSegment(workspaceId, 'default');
  const hash = createHash('sha256').update(`${ownerKey}::${cleanWorkspaceId}`).digest('hex').slice(0, 14);

  return {
    dbName: assertSafePgIdentifier(`ca_app_${hash}`),
    dbUser: assertSafePgIdentifier(`ca_u_${hash}`),
    cleanWorkspaceId,
  };
}

function formatProjectDatabaseRecord(row: RawProjectDbRow, env?: RuntimeEnv): ProjectDatabaseRecord {
  const cfg = getProjectDbAdminConfig(env);
  const password = decryptDbPassword(row.db_password_enc, env);
  const encUser = encodeURIComponent(row.db_user);
  const encPass = encodeURIComponent(password);

  const hostDsn = `postgres://${encUser}:${encPass}@${cfg.hostForServer}:${cfg.portForServer}/${row.db_name}`;
  const containerDsn = `postgres://${encUser}:${encPass}@${cfg.hostForContainer}:${cfg.portForContainer}/${row.db_name}`;
  const maskedDsn = `postgres://${row.db_user}:••••••••@${cfg.hostForContainer}:${cfg.portForContainer}/${row.db_name}`;

  return {
    id: row.id,
    ownerKey: row.owner_key,
    workspaceId: row.workspace_id,
    dbName: row.db_name,
    dbUser: row.db_user,
    apiKey: row.api_key,
    status: row.status,
    hostDsn,
    containerDsn,
    maskedDsn,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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
    const text = Buffer.from(file.contentBase64, 'base64').toString('utf8');

    return parseEnvFile(text);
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
  const content = serializeEnvFile(vars);
  await dockerOrchestrator.fsWriteFile(ownerKey, workspaceId, '.env', content, false, env);
}

export async function syncDatabaseEnvToWorkspace(
  ownerKey: string,
  workspaceId: string,
  record: ProjectDatabaseRecord,
  env?: RuntimeEnv,
): Promise<void> {
  const existing = await readWorkspaceEnvVars(ownerKey, workspaceId, env);

  const merged: Record<string, string> = {
    ...existing,
    DATABASE_URL: record.containerDsn,
    CODEART_DB_PROJECT_ID: record.id,
    CODEART_DB_ANON_KEY: record.apiKey,
    VITE_CODEART_DB_URL: '/api/project-db/rest',
    VITE_CODEART_DB_PROJECT_ID: record.id,
    VITE_CODEART_DB_ANON_KEY: record.apiKey,
  };

  await writeWorkspaceEnvVars(ownerKey, workspaceId, merged, env);
}

export async function getProjectDatabase(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<ProjectDatabaseRecord | null> {
  const db = await ensureDatabaseReady(env);
  const cleanWs = sanitizeIdSegment(workspaceId, 'default');

  const res = await db.query<RawProjectDbRow>(
    `SELECT * FROM project_databases WHERE owner_key = $1 AND workspace_id = $2 LIMIT 1`,
    [ownerKey, cleanWs],
  );

  if (res.rows.length === 0) {
    return null;
  }

  return formatProjectDatabaseRecord(res.rows[0], env);
}

export async function getProjectDatabaseById(
  projectId: string,
  env?: RuntimeEnv,
): Promise<ProjectDatabaseRecord | null> {
  const db = await ensureDatabaseReady(env);
  const res = await db.query<RawProjectDbRow>(`SELECT * FROM project_databases WHERE id = $1 LIMIT 1`, [projectId]);

  if (res.rows.length === 0) {
    return null;
  }

  return formatProjectDatabaseRecord(res.rows[0], env);
}

async function ensureRoleAndDatabaseExist(
  adminPool: Pool,
  dbName: string,
  dbUser: string,
  password: string,
): Promise<void> {
  const escapedLiteral = password.replace(/'/g, "''");
  const quotedUser = quoteIdent(dbUser);
  const quotedDb = quoteIdent(dbName);

  const roleCheck = await adminPool.query(`SELECT 1 FROM pg_roles WHERE rolname = $1 LIMIT 1`, [dbUser]);

  if (roleCheck.rows.length === 0) {
    await adminPool.query(
      `CREATE ROLE ${quotedUser} WITH LOGIN PASSWORD '${escapedLiteral}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`,
    );
  } else {
    await adminPool.query(`ALTER ROLE ${quotedUser} WITH PASSWORD '${escapedLiteral}'`);
  }

  const dbCheck = await adminPool.query(`SELECT 1 FROM pg_database WHERE datname = $1 LIMIT 1`, [dbName]);

  if (dbCheck.rows.length === 0) {
    await adminPool.query(`CREATE DATABASE ${quotedDb} OWNER ${quotedUser}`);
  }

  await adminPool.query(`REVOKE ALL ON DATABASE ${quotedDb} FROM PUBLIC`);
  await adminPool.query(`GRANT ALL PRIVILEGES ON DATABASE ${quotedDb} TO ${quotedUser}`);
}

export async function provisionProjectDatabase(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<ProjectDatabaseRecord> {
  const db = await ensureDatabaseReady(env);
  const cfg = getProjectDbAdminConfig(env);
  const adminPool = getAdminPool(cfg.adminUrl);
  const { dbName, dbUser, cleanWorkspaceId } = buildTenantIdentifiers(ownerKey, workspaceId);

  const existing = await db.query<RawProjectDbRow>(
    `SELECT * FROM project_databases WHERE owner_key = $1 AND workspace_id = $2 LIMIT 1`,
    [ownerKey, cleanWorkspaceId],
  );

  let row: RawProjectDbRow;

  if (existing.rows.length > 0) {
    row = existing.rows[0];

    const password = decryptDbPassword(row.db_password_enc, env);
    await ensureRoleAndDatabaseExist(adminPool, row.db_name, row.db_user, password);
  } else {
    const id = randomUUID();
    const rawPassword = Buffer.from(randomBytes(18)).toString('base64url');
    const apiKey = `ca_db_${Buffer.from(randomBytes(24)).toString('base64url')}`;
    const encrypted = encryptDbPassword(rawPassword, env);

    await ensureRoleAndDatabaseExist(adminPool, dbName, dbUser, rawPassword);

    const inserted = await db.query<RawProjectDbRow>(
      `INSERT INTO project_databases (id, owner_key, workspace_id, db_name, db_user, db_password_enc, api_key, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
       ON CONFLICT (owner_key, workspace_id) DO UPDATE SET updated_at = NOW()
       RETURNING *`,
      [id, ownerKey, cleanWorkspaceId, dbName, dbUser, encrypted, apiKey],
    );
    row = inserted.rows[0];
  }

  const record = formatProjectDatabaseRecord(row, env);
  await syncDatabaseEnvToWorkspace(ownerKey, cleanWorkspaceId, record, env);

  return record;
}

export async function deprovisionProjectDatabase(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<void> {
  const existing = await getProjectDatabase(ownerKey, workspaceId, env);

  if (!existing) {
    return;
  }

  await closeTenantPool(existing.hostDsn);

  const cfg = getProjectDbAdminConfig(env);
  const adminPool = getAdminPool(cfg.adminUrl);
  const quotedDb = quoteIdent(existing.dbName);
  const quotedUser = quoteIdent(existing.dbUser);

  await adminPool.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [existing.dbName],
  );

  await adminPool.query(`DROP DATABASE IF EXISTS ${quotedDb}`);
  await adminPool.query(`DROP ROLE IF EXISTS ${quotedUser}`);

  const db = await ensureDatabaseReady(env);
  await db.query(`DELETE FROM project_databases WHERE id = $1`, [existing.id]);

  // Remove managed DB keys from .env while keeping user custom env variables intact
  const currentEnv = await readWorkspaceEnvVars(ownerKey, workspaceId, env);

  for (const key of MANAGED_ENV_KEYS) {
    delete currentEnv[key];
  }

  if (Object.keys(currentEnv).length > 0) {
    await writeWorkspaceEnvVars(ownerKey, workspaceId, currentEnv, env);
  } else {
    await dockerOrchestrator.fsRm(ownerKey, workspaceId, '.env', { force: true }, env).catch(() => undefined);
  }
}

export async function executeProjectSql(
  ownerKey: string,
  workspaceId: string,
  sql: string,
  env?: RuntimeEnv,
): Promise<ProjectSqlResult> {
  const trimmed = sql.trim();

  if (!trimmed) {
    throw new Error('متن کوئری SQL نمی‌تواند خالی باشد.');
  }

  const record = await getProjectDatabase(ownerKey, workspaceId, env);

  if (!record || record.status !== 'active') {
    throw new Error('ابتدا دیتابیس داخلی این پروژه را راه‌اندازی کنید.');
  }

  const pool = getTenantPool(record.hostDsn);
  const started = Date.now();
  const result = await pool.query(trimmed);
  const durationMs = Date.now() - started;

  const lastResult = Array.isArray(result) ? result[result.length - 1] : result;

  return {
    command: lastResult?.command || 'QUERY',
    rowCount: Number(lastResult?.rowCount ?? (Array.isArray(lastResult?.rows) ? lastResult.rows.length : 0)),
    columns: Array.isArray(lastResult?.fields) ? lastResult.fields.map((f: { name: string }) => f.name) : [],
    rows: Array.isArray(lastResult?.rows) ? (lastResult.rows as Record<string, unknown>[]).slice(0, 200) : [],
    durationMs,
  };
}

export async function listProjectTables(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<ProjectTableInfo[]> {
  const record = await getProjectDatabase(ownerKey, workspaceId, env);

  if (!record || record.status !== 'active') {
    return [];
  }

  const pool = getTenantPool(record.hostDsn);

  const tablesRes = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name ASC`,
  );

  const colsRes = await pool.query<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }>(
    `SELECT table_name, column_name, data_type, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public'
     ORDER BY table_name ASC, ordinal_position ASC`,
  );

  const colMap = new Map<string, ProjectTableColumn[]>();

  for (const c of colsRes.rows) {
    const list = colMap.get(c.table_name) || [];
    list.push({
      name: c.column_name,
      dataType: c.data_type,
      isNullable: c.is_nullable === 'YES',
      defaultValue: c.column_default,
    });
    colMap.set(c.table_name, list);
  }

  const out: ProjectTableInfo[] = [];

  for (const t of tablesRes.rows) {
    let estimatedRows = 0;

    if (PG_IDENT_RE.test(t.table_name)) {
      const countRes = await pool
        .query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM ${quoteIdent(t.table_name)}`)
        .catch(() => null);
      estimatedRows = Number(countRes?.rows[0]?.count || 0);
    }

    out.push({
      name: t.table_name,
      estimatedRows,
      columns: colMap.get(t.table_name) || [],
    });
  }

  return out;
}

export async function readProjectTableRows(
  ownerKey: string,
  workspaceId: string,
  tableName: string,
  limit = 50,
  env?: RuntimeEnv,
): Promise<{ columns: string[]; rows: Record<string, unknown>[] }> {
  const safeTable = assertSafePgIdentifier(tableName, 'نام جدول');
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const record = await getProjectDatabase(ownerKey, workspaceId, env);

  if (!record || record.status !== 'active') {
    throw new Error('دیتابیس داخلی پروژه فعال نیست.');
  }

  const pool = getTenantPool(record.hostDsn);
  const res = await pool.query(`SELECT * FROM ${quoteIdent(safeTable)} LIMIT $1`, [safeLimit]);

  return {
    columns: res.fields.map((f) => f.name),
    rows: res.rows as Record<string, unknown>[],
  };
}

export async function executeProjectRestOperation(input: {
  projectId: string;
  apiKey: string;
  table: string;
  operation: 'select' | 'insert' | 'update' | 'delete';
  filters?: Record<string, unknown>;
  values?: Record<string, unknown>;
  limit?: number;
  env?: RuntimeEnv;
}): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> {
  const record = await getProjectDatabaseById(input.projectId, input.env);

  if (!record || record.status !== 'active' || record.apiKey !== input.apiKey) {
    throw new Error('دسترسی یا کلید پروژه نامعتبر است.');
  }

  const safeTable = quoteIdent(assertSafePgIdentifier(input.table, 'نام جدول'));
  const pool = getTenantPool(record.hostDsn);

  const buildWhere = (filters: Record<string, unknown> | undefined, offset = 1) => {
    const entries = Object.entries(filters || {});

    if (entries.length === 0) {
      return { clause: '', params: [] as unknown[] };
    }

    const parts: string[] = [];
    const params: unknown[] = [];

    for (const [col, val] of entries) {
      const qCol = quoteIdent(assertSafePgIdentifier(col, 'نام ستون'));

      if (val === null) {
        parts.push(`${qCol} IS NULL`);
      } else {
        params.push(val);
        parts.push(`${qCol} = $${offset + params.length - 1}`);
      }
    }

    return {
      clause: `WHERE ${parts.join(' AND ')}`,
      params,
    };
  };

  if (input.operation === 'select') {
    const safeLimit = Math.max(1, Math.min(200, Number(input.limit || 50)));
    const where = buildWhere(input.filters, 1);
    const limitParamIdx = where.params.length + 1;

    const res = await pool.query(`SELECT * FROM ${safeTable} ${where.clause} LIMIT $${limitParamIdx}`, [
      ...where.params,
      safeLimit,
    ]);

    return { rows: res.rows as Record<string, unknown>[], rowCount: Number(res.rowCount ?? res.rows.length) };
  }

  if (input.operation === 'insert') {
    const entries = Object.entries(input.values || {});

    if (entries.length === 0) {
      throw new Error('داده‌ای برای درج ارسال نشده است.');
    }

    const cols = entries.map(([k]) => quoteIdent(assertSafePgIdentifier(k, 'نام ستون')));
    const params = entries.map(([, v]) => v);
    const placeholders = entries.map((_, idx) => `$${idx + 1}`);

    const res = await pool.query(
      `INSERT INTO ${safeTable} (${cols.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
      params,
    );

    return { rows: res.rows as Record<string, unknown>[], rowCount: Number(res.rowCount ?? res.rows.length) };
  }

  if (input.operation === 'update') {
    const valueEntries = Object.entries(input.values || {});

    if (valueEntries.length === 0) {
      throw new Error('مقداری برای به‌روزرسانی ارسال نشده است.');
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    for (const [k, v] of valueEntries) {
      params.push(v);
      sets.push(`${quoteIdent(assertSafePgIdentifier(k, 'نام ستون'))} = $${params.length}`);
    }

    const where = buildWhere(input.filters, params.length + 1);

    if (!where.clause) {
      throw new Error('برای امنیت داده‌ها، به‌روزرسانی نیازمند شرط (filters) است.');
    }

    const res = await pool.query(`UPDATE ${safeTable} SET ${sets.join(', ')} ${where.clause} RETURNING *`, [
      ...params,
      ...where.params,
    ]);

    return { rows: res.rows as Record<string, unknown>[], rowCount: Number(res.rowCount ?? res.rows.length) };
  }

  const where = buildWhere(input.filters, 1);

  if (!where.clause) {
    throw new Error('برای امنیت داده‌ها، حذف رکورد نیازمند شرط (filters) است.');
  }

  const res = await pool.query(`DELETE FROM ${safeTable} ${where.clause} RETURNING *`, where.params);

  return { rows: res.rows as Record<string, unknown>[], rowCount: Number(res.rowCount ?? res.rows.length) };
}

export async function executeProjectRestOperationForOwner(input: {
  ownerKey: string;
  projectId: string;
  table: string;
  operation: 'select' | 'insert' | 'update' | 'delete';
  filters?: Record<string, unknown>;
  values?: Record<string, unknown>;
  limit?: number;
  env?: RuntimeEnv;
}): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> {
  const record = await getProjectDatabaseById(input.projectId, input.env);

  if (!record || record.status !== 'active' || record.ownerKey !== input.ownerKey) {
    throw new Error('دسترسی یا پروژه دیتابیس نامعتبر است.');
  }

  return executeProjectRestOperation({
    projectId: record.id,
    apiKey: record.apiKey,
    table: input.table,
    operation: input.operation,
    filters: input.filters,
    values: input.values,
    limit: input.limit,
    env: input.env,
  });
}
