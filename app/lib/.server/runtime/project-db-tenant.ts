import { Pool } from 'pg';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import { buildInstanceRuntimeDsn } from '~/lib/.server/runtime/project-db-provisioning';
import { ProjectDatabaseRegistry, type ProjectDatabaseInstance } from '~/lib/.server/runtime/project-db-registry';

/**
 * Phase 7 — tenant-scoped SQL access.
 *
 * Every query runs over a pool bound to the **tenant role** of the instance, so
 * PostgreSQL itself enforces the isolation boundary: the role owns exactly one
 * database and cannot see another project's data even if the application layer
 * were bypassed entirely.
 *
 * On top of that the runner enforces the instance quota and the statement
 * budget, so a single project cannot monopolise the server.
 */

const PG_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

export const MAX_SQL_LENGTH = 100_000;
export const MAX_RESULT_ROWS = 500;
export const DEFAULT_STATEMENT_TIMEOUT_MS = 15_000;

export class ProjectSqlError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProjectSqlError';
    this.code = code;
  }
}

export interface ProjectSqlResult {
  command: string;
  rowCount: number;
  columns: string[];
  rows: Record<string, unknown>[];
  durationMs: number;
}

export interface ProjectTableInfo {
  name: string;
  estimatedRows: number;
  columns: Array<{
    name: string;
    dataType: string;
    isNullable: boolean;
    defaultValue: string | null;
  }>;
}

function assertSafeIdentifier(name: string, label: string): string {
  if (!PG_IDENT_RE.test(name)) {
    throw new ProjectSqlError('database_invalid_identifier', `${label} نامعتبر است: ${name}`);
  }

  return name;
}

function quoteIdent(ident: string): string {
  return `"${assertSafeIdentifier(ident, 'شناسه SQL')}"`;
}

const tenantPools = new Map<string, Pool>();

function getTenantPool(dsn: string, statementTimeoutMs: number): Pool {
  let pool = tenantPools.get(dsn);

  if (!pool) {
    pool = new Pool({
      connectionString: dsn,
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      options: `-c statement_timeout=${statementTimeoutMs}`,
    });
    tenantPools.set(dsn, pool);
  }

  return pool;
}

export async function closeAllTenantPools(): Promise<void> {
  await Promise.all([...tenantPools.values()].map((pool) => pool.end().catch(() => undefined)));
  tenantPools.clear();
}

/**
 * Resolves the instance that belongs to the caller's scope.
 *
 * The scope check is part of the query, so a foreign instance id resolves to
 * `null` instead of to a row the caller must remember not to touch.
 */
export async function resolveScopedInstance(input: {
  ownerKey: string;
  projectId: string;
  instanceId?: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProjectDatabaseInstance | null> {
  const db = input.db ?? (await ensureDb(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);

  if (input.instanceId) {
    return registry.findScoped(input.ownerKey, input.projectId, input.instanceId);
  }

  return registry.findByProject(input.ownerKey, input.projectId);
}

async function ensureDb(env?: RuntimeEnv): Promise<DbExecutor> {
  return ensureDatabaseReady(env);
}

/**
 * Enforces the instance quota before an operation is allowed to run.
 */
export function assertQuotaAvailable(input: {
  instance: ProjectDatabaseInstance;
  operation: 'read' | 'write' | 'migration';
}): void {
  const { quota } = input.instance;

  if (input.operation === 'migration' && quota.usedMigrations >= quota.maxMigrations) {
    throw new ProjectSqlError(
      'database_quota_exceeded',
      `This project reached its migration budget (${quota.maxMigrations}).`,
    );
  }

  if (input.operation === 'write' && quota.usedStorageMb >= quota.maxStorageMb) {
    throw new ProjectSqlError(
      'database_quota_exceeded',
      `This project reached its storage budget (${quota.maxStorageMb} MB).`,
    );
  }
}

/**
 * Runs a SQL statement against the tenant database of an instance.
 */
export async function executeInstanceSql(input: {
  instance: ProjectDatabaseInstance;
  sql: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
  operation?: 'read' | 'write' | 'migration';
}): Promise<ProjectSqlResult> {
  const trimmed = input.sql.trim();

  if (!trimmed) {
    throw new ProjectSqlError('database_empty_query', 'متن کوئری SQL نمی‌تواند خالی باشد.');
  }

  if (trimmed.length > MAX_SQL_LENGTH) {
    throw new ProjectSqlError(
      'database_query_too_large',
      `متن کوئری از حد مجاز (${MAX_SQL_LENGTH} کاراکتر) بیشتر است.`,
    );
  }

  if (input.instance.status !== 'ready') {
    throw new ProjectSqlError(
      'database_unavailable',
      `The isolated project database is ${input.instance.status} and cannot serve queries.`,
    );
  }

  assertQuotaAvailable({ instance: input.instance, operation: input.operation ?? 'read' });

  const dsn = await buildInstanceRuntimeDsn({ instance: input.instance, env: input.env, db: input.db });
  const pool = getTenantPool(dsn, DEFAULT_STATEMENT_TIMEOUT_MS);
  const started = Date.now();

  const result = await pool.query(trimmed);
  const durationMs = Date.now() - started;

  const lastResult = Array.isArray(result) ? result[result.length - 1] : result;

  return {
    command: lastResult?.command || 'QUERY',
    rowCount: Number(lastResult?.rowCount ?? (Array.isArray(lastResult?.rows) ? lastResult.rows.length : 0)),
    columns: Array.isArray(lastResult?.fields) ? lastResult.fields.map((field: { name: string }) => field.name) : [],
    rows: Array.isArray(lastResult?.rows)
      ? (lastResult.rows as Record<string, unknown>[]).slice(0, MAX_RESULT_ROWS)
      : [],
    durationMs,
  };
}

/**
 * Lists the tables of the tenant database with their columns.
 */
export async function listInstanceTables(input: {
  instance: ProjectDatabaseInstance;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<ProjectTableInfo[]> {
  if (input.instance.status !== 'ready') {
    return [];
  }

  const dsn = await buildInstanceRuntimeDsn({ instance: input.instance, env: input.env, db: input.db });
  const pool = getTenantPool(dsn, DEFAULT_STATEMENT_TIMEOUT_MS);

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

  const colMap = new Map<string, ProjectTableInfo['columns']>();

  for (const column of colsRes.rows) {
    const list = colMap.get(column.table_name) || [];

    list.push({
      name: column.column_name,
      dataType: column.data_type,
      isNullable: column.is_nullable === 'YES',
      defaultValue: column.column_default,
    });

    colMap.set(column.table_name, list);
  }

  const out: ProjectTableInfo[] = [];

  for (const table of tablesRes.rows) {
    let estimatedRows = 0;

    if (PG_IDENT_RE.test(table.table_name)) {
      const countRes = await pool
        .query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM ${quoteIdent(table.table_name)}`)
        .catch(() => null);

      estimatedRows = Number(countRes?.rows[0]?.count || 0);
    }

    out.push({
      name: table.table_name,
      estimatedRows,
      columns: colMap.get(table.table_name) || [],
    });
  }

  return out;
}

/**
 * Reads a bounded preview of one table.
 */
export async function readInstanceTableRows(input: {
  instance: ProjectDatabaseInstance;
  tableName: string;
  limit?: number;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<{ columns: string[]; rows: Record<string, unknown>[] }> {
  if (input.instance.status !== 'ready') {
    throw new ProjectSqlError('database_unavailable', 'The isolated project database is not ready.');
  }

  const safeTable = assertSafeIdentifier(input.tableName, 'نام جدول');
  const safeLimit = Math.max(1, Math.min(200, Math.floor(input.limit ?? 50)));
  const dsn = await buildInstanceRuntimeDsn({ instance: input.instance, env: input.env, db: input.db });
  const pool = getTenantPool(dsn, DEFAULT_STATEMENT_TIMEOUT_MS);
  const res = await pool.query(`SELECT * FROM ${quoteIdent(safeTable)} LIMIT $1`, [safeLimit]);

  return {
    columns: res.fields.map((field) => field.name),
    rows: res.rows as Record<string, unknown>[],
  };
}

/**
 * Runs a structured REST-style operation against the tenant database.
 *
 * The operation is built from a fixed template — the caller never supplies raw
 * SQL — so table and column names are always validated identifiers and values
 * always travel as bound parameters.
 */
export async function executeInstanceRestOperation(input: {
  instance: ProjectDatabaseInstance;
  table: string;
  operation: 'select' | 'insert' | 'update' | 'delete';
  filters?: Record<string, unknown>;
  values?: Record<string, unknown>;
  limit?: number;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> {
  if (input.instance.status !== 'ready') {
    throw new ProjectSqlError('database_unavailable', 'The isolated project database is not ready.');
  }

  const safeTable = quoteIdent(assertSafeIdentifier(input.table, 'نام جدول'));
  const dsn = await buildInstanceRuntimeDsn({ instance: input.instance, env: input.env, db: input.db });
  const pool = getTenantPool(dsn, DEFAULT_STATEMENT_TIMEOUT_MS);

  const buildWhere = (filters: Record<string, unknown> | undefined, offset = 1) => {
    const entries = Object.entries(filters || {});

    if (entries.length === 0) {
      return { clause: '', params: [] as unknown[] };
    }

    const parts: string[] = [];
    const params: unknown[] = [];

    for (const [column, value] of entries) {
      const quotedColumn = quoteIdent(assertSafeIdentifier(column, 'نام ستون'));

      if (value === null) {
        parts.push(`${quotedColumn} IS NULL`);
      } else {
        params.push(value);
        parts.push(`${quotedColumn} = $${offset + params.length - 1}`);
      }
    }

    return { clause: `WHERE ${parts.join(' AND ')}`, params };
  };

  if (input.operation === 'select') {
    const safeLimit = Math.max(1, Math.min(200, Number(input.limit ?? 50)));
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
      throw new ProjectSqlError('database_empty_values', 'داده‌ای برای درج ارسال نشده است.');
    }

    const columns = entries.map(([key]) => quoteIdent(assertSafeIdentifier(key, 'نام ستون')));
    const params = entries.map(([, value]) => value);
    const placeholders = entries.map((_, index) => `$${index + 1}`);

    const res = await pool.query(
      `INSERT INTO ${safeTable} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
      params,
    );

    return { rows: res.rows as Record<string, unknown>[], rowCount: Number(res.rowCount ?? res.rows.length) };
  }

  if (input.operation === 'update') {
    const valueEntries = Object.entries(input.values || {});

    if (valueEntries.length === 0) {
      throw new ProjectSqlError('database_empty_values', 'مقداری برای به‌روزرسانی ارسال نشده است.');
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    for (const [key, value] of valueEntries) {
      params.push(value);
      sets.push(`${quoteIdent(assertSafeIdentifier(key, 'نام ستون'))} = $${params.length}`);
    }

    const where = buildWhere(input.filters, params.length + 1);

    if (!where.clause) {
      throw new ProjectSqlError('database_unsafe_update', 'برای امنیت داده‌ها، به‌روزرسانی نیازمند شرط (filters) است.');
    }

    const res = await pool.query(`UPDATE ${safeTable} SET ${sets.join(', ')} ${where.clause} RETURNING *`, [
      ...params,
      ...where.params,
    ]);

    return { rows: res.rows as Record<string, unknown>[], rowCount: Number(res.rowCount ?? res.rows.length) };
  }

  const where = buildWhere(input.filters, 1);

  if (!where.clause) {
    throw new ProjectSqlError('database_unsafe_delete', 'برای امنیت داده‌ها، حذف رکورد نیازمند شرط (filters) است.');
  }

  const res = await pool.query(`DELETE FROM ${safeTable} ${where.clause} RETURNING *`, where.params);

  return { rows: res.rows as Record<string, unknown>[], rowCount: Number(res.rowCount ?? res.rows.length) };
}
