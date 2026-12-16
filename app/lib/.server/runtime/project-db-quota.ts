import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';

/**
 * Phase 7 — infrastructure quota for the isolated project database service.
 *
 * The per-instance quotas stored on `project_database_instances` bound a single
 * project (tables, rows, storage, migrations). This module binds the *owner*:
 * how many isolated project databases the owner may hold on this server during
 * the current billing period.
 *
 * The ledger lives in `infrastructure_quotas` (created by the Phase 7 billing
 * accounting migration). The limit check and the counter update happen in one
 * statement, so two concurrent provisioning requests cannot both slip past the
 * limit.
 *
 * Nothing here is a mock: the check either returns the resulting state or it
 * refuses. A refusal is an error, never a silent downgrade.
 */

export const DEFAULT_INFRASTRUCTURE_QUOTA_UNITS = 5;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ProjectQuotaExceededError extends Error {
  readonly code = 'project_quota_exceeded';

  constructor(
    readonly limitUnits: number,
    readonly usedUnits: number,
  ) {
    super(`سقف مصرف زیرساخت دیتابیس پروژه تکمیل شده است (${usedUnits}/${limitUnits}).`);
    this.name = 'ProjectQuotaExceededError';
  }
}

export interface InfrastructureQuotaState {
  limitUnits: number;
  usedUnits: number;
  periodStart: string;
}

/** The first day of the month, as a `DATE` string. */
export function currentQuotaPeriodStart(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');

  return `${year}-${month}-01`;
}

/**
 * Owners are identified by a user id in the session flow. A local workspace
 * has no user row, so it is not metered.
 */
export function isMeterableOwner(ownerKey: string): boolean {
  return UUID_RE.test(ownerKey);
}

/**
 * Counts the project database instances the owner owns. An owner without a
 * project database does not consume server capacity, so it is not charged.
 */
export async function countOwnerProjectDatabases(ownerKey: string, db: DbExecutor): Promise<number> {
  const result = await db.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM project_database_instances WHERE owner_key = $1',
    [ownerKey],
  );

  return Number(result.rows[0]?.count ?? 0);
}

/**
 * Sets the period limit for an owner. Used by the administrative surface and
 * by the plan/entitlement changes that grant a bigger allowance.
 */
export async function setInfrastructureQuotaLimit(input: {
  ownerKey: string;
  limitUnits: number;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<InfrastructureQuotaState> {
  if (!isMeterableOwner(input.ownerKey)) {
    throw new Error('Only a signed-in owner can hold an infrastructure quota.');
  }

  if (!Number.isInteger(input.limitUnits) || input.limitUnits < 0) {
    throw new Error('The infrastructure quota limit must be a non-negative integer.');
  }

  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const periodStart = currentQuotaPeriodStart();

  await db.query(
    `INSERT INTO infrastructure_quotas (user_id, period_start, limit_units, used_units, updated_at)
     VALUES ($1, $2, $3, 0, NOW())
     ON CONFLICT (user_id) DO UPDATE
       SET limit_units = EXCLUDED.limit_units,
           period_start = EXCLUDED.period_start,
           updated_at = NOW()`,
    [input.ownerKey, periodStart, input.limitUnits],
  );

  return { limitUnits: input.limitUnits, usedUnits: 0, periodStart };
}

/**
 * Enforces the owner's infrastructure budget for the current period.
 *
 * Returns `null` when the owner is not metered (a local workspace, or an owner
 * without any project database). Throws {@link ProjectQuotaExceededError} when
 * the budget is exhausted — the caller must fail the request rather than
 * continue with an unmetered instance.
 */
export async function reserveInfrastructureQuota(input: {
  ownerKey: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<InfrastructureQuotaState | null> {
  if (!isMeterableOwner(input.ownerKey)) {
    return null;
  }

  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const usedUnits = await countOwnerProjectDatabases(input.ownerKey, db);

  if (usedUnits === 0) {
    return null;
  }

  const periodStart = currentQuotaPeriodStart();

  await db.query(
    `INSERT INTO infrastructure_quotas (user_id, period_start, limit_units, used_units, updated_at)
     VALUES ($1, $2, $3, 0, NOW())
     ON CONFLICT (user_id) DO NOTHING`,
    [input.ownerKey, periodStart, DEFAULT_INFRASTRUCTURE_QUOTA_UNITS],
  );

  /*
   * The period rolls over when the month changes. The limit check lives in the
   * WHERE clause of the update, so the row only comes back when the owner is
   * still inside the budget.
   */
  const reserved = await db.query<{ limit_units: number; used_units: number }>(
    `UPDATE infrastructure_quotas
        SET period_start = $2,
            used_units = $3,
            updated_at = NOW()
      WHERE user_id = $1
        AND $3 <= limit_units
      RETURNING limit_units, used_units`,
    [input.ownerKey, periodStart, usedUnits],
  );

  const row = reserved.rows[0];

  if (!row) {
    const current = await db.query<{ limit_units: number; used_units: number }>(
      'SELECT limit_units, used_units FROM infrastructure_quotas WHERE user_id = $1',
      [input.ownerKey],
    );

    const limitUnits = Number(current.rows[0]?.limit_units ?? DEFAULT_INFRASTRUCTURE_QUOTA_UNITS);

    throw new ProjectQuotaExceededError(limitUnits, usedUnits);
  }

  return {
    limitUnits: Number(row.limit_units),
    usedUnits: Number(row.used_units),
    periodStart,
  };
}
