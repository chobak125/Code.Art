import { describe, expect, it } from 'vitest';
import type { DbExecutor } from '~/lib/.server/db/types';
import {
  DEFAULT_INFRASTRUCTURE_QUOTA_UNITS,
  ProjectQuotaExceededError,
  countOwnerProjectDatabases,
  currentQuotaPeriodStart,
  isMeterableOwner,
  reserveInfrastructureQuota,
  setInfrastructureQuotaLimit,
} from '~/lib/.server/runtime/project-db-quota';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';

interface QueryCall {
  text: string;
  params: unknown[];
}

/**
 * A tiny in-memory stand-in for the `infrastructure_quotas` table. It only
 * implements the statements the quota module issues, so a behaviour change in
 * the module (a different statement, a missing guard) shows up as a failing
 * expectation instead of passing silently.
 */
function createDb(input: { instances: number; limitUnits?: number }) {
  const calls: QueryCall[] = [];
  const quotas = new Map<string, { limitUnits: number; usedUnits: number; periodStart: string }>();

  const db = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });

      if (text.includes('FROM project_database_instances')) {
        return { rows: [{ count: String(input.instances) }], rowCount: 1 };
      }

      if (text.includes('INSERT INTO infrastructure_quotas')) {
        const [userId, periodStart, limitUnits] = params as [string, string, number];

        if (!quotas.has(userId)) {
          quotas.set(userId, { limitUnits, usedUnits: 0, periodStart });
        }

        return { rows: [], rowCount: 1 };
      }

      if (text.includes('UPDATE infrastructure_quotas')) {
        const [userId, periodStart, usedUnits] = params as [string, string, number];
        const row = quotas.get(userId);

        if (!row || usedUnits > row.limitUnits) {
          return { rows: [], rowCount: 0 };
        }

        row.usedUnits = usedUnits;
        row.periodStart = periodStart;

        return { rows: [{ limit_units: row.limitUnits, used_units: row.usedUnits }], rowCount: 1 };
      }

      if (text.includes('SELECT limit_units, used_units')) {
        const [userId] = params as [string];
        const row = quotas.get(userId);

        return {
          rows: row ? [{ limit_units: row.limitUnits, used_units: row.usedUnits }] : [],
          rowCount: row ? 1 : 0,
        };
      }

      return { rows: [], rowCount: 0 };
    },
  } as unknown as DbExecutor;

  return { db, calls, quotas };
}

describe('Phase 7 infrastructure quota', () => {
  it('meters only signed-in owners', () => {
    expect(isMeterableOwner(OWNER_ID)).toBe(true);
    expect(isMeterableOwner('local-workspace')).toBe(false);
  });

  it('computes a monthly period start', () => {
    expect(currentQuotaPeriodStart(new Date('2026-12-15T10:00:00.000Z'))).toBe('2026-12-01');
    expect(currentQuotaPeriodStart(new Date('2026-01-31T23:59:59.000Z'))).toBe('2026-01-01');
  });

  it('counts the project databases an owner owns', async () => {
    const { db } = createDb({ instances: 3 });

    await expect(countOwnerProjectDatabases(OWNER_ID, db)).resolves.toBe(3);
  });

  it('does not meter an owner without a project database', async () => {
    const { db, calls } = createDb({ instances: 0 });

    await expect(reserveInfrastructureQuota({ ownerKey: OWNER_ID, db })).resolves.toBeNull();
    expect(calls.some((call) => call.text.includes('UPDATE infrastructure_quotas'))).toBe(false);
  });

  it('does not meter a local workspace', async () => {
    const { db, calls } = createDb({ instances: 4 });

    await expect(reserveInfrastructureQuota({ ownerKey: 'local-workspace', db })).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('accepts an owner that is inside the infrastructure budget', async () => {
    const { db } = createDb({ instances: 2 });

    const state = await reserveInfrastructureQuota({ ownerKey: OWNER_ID, db });

    expect(state).not.toBeNull();
    expect(state?.limitUnits).toBe(DEFAULT_INFRASTRUCTURE_QUOTA_UNITS);
    expect(state?.usedUnits).toBe(2);
  });

  it('refuses an owner that is over the infrastructure budget', async () => {
    const { db } = createDb({ instances: 2 });

    await setInfrastructureQuotaLimit({ ownerKey: OWNER_ID, limitUnits: 1, db });

    await expect(reserveInfrastructureQuota({ ownerKey: OWNER_ID, db })).rejects.toBeInstanceOf(
      ProjectQuotaExceededError,
    );
  });

  it('reports the exhausted budget instead of silently continuing', async () => {
    const { db } = createDb({ instances: 4 });

    await setInfrastructureQuotaLimit({ ownerKey: OWNER_ID, limitUnits: 2, db });

    await expect(reserveInfrastructureQuota({ ownerKey: OWNER_ID, db })).rejects.toMatchObject({
      code: 'project_quota_exceeded',
      limitUnits: 2,
      usedUnits: 4,
    });
  });

  it('rejects an invalid limit instead of storing it', async () => {
    const { db } = createDb({ instances: 1 });

    await expect(setInfrastructureQuotaLimit({ ownerKey: OWNER_ID, limitUnits: -1, db })).rejects.toThrow(
      /non-negative integer/,
    );
  });
});
