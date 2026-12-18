import { beforeEach, describe, expect, it } from 'vitest';
import type { DbBackend, DbQueryResult } from '~/lib/.server/db/types';

interface FakeRevision {
  id: string;
  owner_key: string;
  workspace_id: string;
  plan_id: string;
  revision: number;
  title: string;
  markdown: string;
  original_prompt: string;
  status: string;
  created_at: string;
  updated_at: string;
}

/**
 * A tiny in-memory stand-in for the `plan_revisions` table.
 *
 * It implements only what the repository uses: the scoped SELECTs, the
 * `MAX(revision)` probe, the INSERT and the UPDATE of the status. The point
 * of the fake is to let the tests assert the **scope** of every query and the
 * **revision arithmetic**, not to re-implement PostgreSQL.
 */
function createFakeDb(): { backend: DbBackend; rows: FakeRevision[]; queries: string[] } {
  const rows: FakeRevision[] = [];
  const queries: string[] = [];

  let nextId = 1;

  const matches = (row: FakeRevision, where: string, params: unknown[]): boolean => {
    // `WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3 [AND revision = $4]`
    const owner = params[0];
    const workspace = params[1];
    const plan = params[2];
    const revision = params[3];

    if (row.owner_key !== owner || row.workspace_id !== workspace) {
      return false;
    }

    if (where.includes('plan_id = $3') && row.plan_id !== plan) {
      return false;
    }

    if (where.includes('revision = $4') && Number(revision) !== row.revision) {
      return false;
    }

    return true;
  };

  const backend = {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
      queries.push(text.replace(/\s+/g, ' ').trim());

      const normalized = text.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT MAX(revision)')) {
        const scoped = rows.filter((row) =>
          matches(row, 'owner_key = $1 AND workspace_id = $2 AND plan_id = $3', params),
        );

        const max = scoped.reduce((acc, row) => Math.max(acc, row.revision), 0);

        return { rows: [{ max_revision: String(max) }] as unknown as T[], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT * FROM plan_revisions')) {
        const isHistory = normalized.includes('ORDER BY revision DESC LIMIT $4');
        const isApproved = normalized.includes("status = 'approved'");
        const isLatestByUpdated = normalized.includes('ORDER BY updated_at DESC');

        let scoped = rows.filter((row) => matches(row, normalized, params));

        if (isApproved) {
          scoped = scoped.filter((row) => row.status === 'approved');
        }

        scoped = [...scoped].sort((a, b) => {
          if (isLatestByUpdated) {
            const byTime = new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();

            return byTime !== 0 ? byTime : b.revision - a.revision;
          }

          return b.revision - a.revision;
        });

        const limit = isHistory ? Number(params[3]) : 1;

        return { rows: scoped.slice(0, limit) as unknown as T[], rowCount: scoped.length };
      }

      if (normalized.startsWith("UPDATE plan_revisions SET status = 'approved'")) {
        const scoped = rows.filter((row) => matches(row, normalized, params));

        for (const row of scoped) {
          row.status = 'approved';
          row.updated_at = new Date().toISOString();
        }

        return { rows: scoped as unknown as T[], rowCount: scoped.length };
      }

      if (normalized.startsWith("UPDATE plan_revisions SET status = 'superseded'")) {
        const scoped = rows.filter((row) => matches(row, normalized, params));

        for (const row of scoped) {
          row.status = 'superseded';
          row.updated_at = new Date().toISOString();
        }

        return { rows: [] as unknown as T[], rowCount: scoped.length };
      }

      if (normalized.startsWith('INSERT INTO plan_revisions')) {
        const created: FakeRevision = {
          id: `rev-${nextId++}`,
          owner_key: String(params[1]),
          workspace_id: String(params[2]),
          plan_id: String(params[3]),
          revision: Number(params[4]),
          title: String(params[5]),
          markdown: String(params[6]),
          original_prompt: String(params[7]),
          status: String(params[8]),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        rows.push(created);

        return { rows: [created] as unknown as T[], rowCount: 1 };
      }

      return { rows: [] as unknown as T[], rowCount: 0 };
    },
    async withTransaction<T>(fn: (tx: DbBackend) => Promise<T>): Promise<T> {
      return fn(backend);
    },
    async close(): Promise<void> {
      /* nothing to close */
    },
  } as unknown as DbBackend;

  return { backend, rows, queries };
}

describe('Phase 9: durable versioned plan persistence', () => {
  let fake: ReturnType<typeof createFakeDb>;

  beforeEach(() => {
    fake = createFakeDb();
  });

  it('creates a new revision on every save and never overwrites the previous one', async () => {
    const { savePlanRevision, listPlanRevisions, getCurrentPlanRevision } =
      await import('~/lib/.server/persistence/plan-repo');

    const { setDbBackendForTesting, resetDbBackend } = await import('~/lib/.server/db/client');

    setDbBackendForTesting(fake.backend);

    try {
      const first = await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن اول',
        markdown: '# نسخهٔ اول',
        originalPrompt: 'یک اپ بساز',
      });

      expect(first.revision).toBe(1);

      const second = await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن اول',
        markdown: '# نسخهٔ دوم',
        originalPrompt: 'یک اپ بساز',
      });

      expect(second.revision).toBe(2);

      const history = await listPlanRevisions({ ownerKey: 'owner-1', workspaceId: 'ws-1', planId: 'plan-1' });

      expect(history).toHaveLength(2);
      expect(history.map((r) => r.revision).sort()).toEqual([1, 2]);
      expect(history.map((r) => r.markdown)).toContain('# نسخهٔ اول');
      expect(history.map((r) => r.markdown)).toContain('# نسخهٔ دوم');

      const current = await getCurrentPlanRevision({ ownerKey: 'owner-1', workspaceId: 'ws-1' });

      expect(current?.revision).toBe(2);
    } finally {
      await resetDbBackend();
    }
  });

  it('never lets one owner read another owner plan', async () => {
    const { savePlanRevision, getCurrentPlanRevision, listPlanRevisions } =
      await import('~/lib/.server/persistence/plan-repo');

    const { setDbBackendForTesting, resetDbBackend } = await import('~/lib/.server/db/client');

    setDbBackendForTesting(fake.backend);

    try {
      await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن خصوصی',
        markdown: '# محرمانه',
        originalPrompt: 'prompt',
      });

      const foreign = await getCurrentPlanRevision({ ownerKey: 'owner-2', workspaceId: 'ws-1' });
      const foreignList = await listPlanRevisions({ ownerKey: 'owner-2', workspaceId: 'ws-1' });

      expect(foreign).toBeNull();
      expect(foreignList).toHaveLength(0);

      // Every read is scoped by owner_key.
      for (const query of fake.queries) {
        if (query.startsWith('SELECT * FROM plan_revisions')) {
          expect(query).toContain('owner_key = $1');
          expect(query).toContain('workspace_id = $2');
        }
      }
    } finally {
      await resetDbBackend();
    }
  });

  it('approves exactly one revision and rejects a stale approval', async () => {
    const { savePlanRevision, approvePlanRevision, getApprovedPlanRevision } =
      await import('~/lib/.server/persistence/plan-repo');

    const { setDbBackendForTesting, resetDbBackend } = await import('~/lib/.server/db/client');

    setDbBackendForTesting(fake.backend);

    try {
      await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن',
        markdown: '# نسخهٔ اول',
        originalPrompt: 'prompt',
      });

      await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن',
        markdown: '# نسخهٔ دوم',
        originalPrompt: 'prompt',
      });

      // The old revision must not be executable.
      await expect(
        approvePlanRevision({
          ownerKey: 'owner-1',
          workspaceId: 'ws-1',
          planId: 'plan-1',
          revision: 1,
        }),
      ).rejects.toMatchObject({ code: 'plan_revision_stale' });

      const approved = await approvePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        revision: 2,
      });

      expect(approved.status).toBe('approved');
      expect(approved.revision).toBe(2);

      const stored = await getApprovedPlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
      });

      expect(stored?.revision).toBe(2);
    } finally {
      await resetDbBackend();
    }
  });

  it('keeps the approved revision addressable so the execution can verify it', async () => {
    const { savePlanRevision, approvePlanRevision, getApprovedPlanRevision } =
      await import('~/lib/.server/persistence/plan-repo');

    const { setDbBackendForTesting, resetDbBackend } = await import('~/lib/.server/db/client');

    setDbBackendForTesting(fake.backend);

    try {
      await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن',
        markdown: '# نسخهٔ اول',
        originalPrompt: 'prompt',
      });

      await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن',
        markdown: '# نسخهٔ دوم',
        originalPrompt: 'prompt',
      });

      await approvePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        revision: 2,
      });

      /*
       * The execution gate looks up the approved revision and compares the
       * revision number with the one the user saw.
       */
      const approved = await getApprovedPlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
      });

      expect(approved?.revision).toBe(2);
      expect(approved?.markdown).toBe('# نسخهٔ دوم');

      // A different plan id has no approved revision at all.
      const otherPlan = await getApprovedPlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-other',
      });

      expect(otherPlan).toBeNull();
    } finally {
      await resetDbBackend();
    }
  });

  it('refuses to approve a plan of another owner', async () => {
    const { savePlanRevision, approvePlanRevision } = await import('~/lib/.server/persistence/plan-repo');
    const { setDbBackendForTesting, resetDbBackend } = await import('~/lib/.server/db/client');

    setDbBackendForTesting(fake.backend);

    try {
      await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-1',
        title: 'پلن',
        markdown: '# نسخهٔ اول',
        originalPrompt: 'prompt',
      });

      await expect(
        approvePlanRevision({
          ownerKey: 'owner-2',
          workspaceId: 'ws-1',
          planId: 'plan-1',
          revision: 1,
        }),
      ).rejects.toMatchObject({ code: 'plan_not_found' });
    } finally {
      await resetDbBackend();
    }
  });

  it('restores the most recently updated plan when a workspace holds several plans', async () => {
    const { savePlanRevision, getCurrentPlanRevision } = await import('~/lib/.server/persistence/plan-repo');
    const { setDbBackendForTesting, resetDbBackend } = await import('~/lib/.server/db/client');

    setDbBackendForTesting(fake.backend);

    try {
      const first = await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-a',
        title: 'پلن اول',
        markdown: '# پلن A',
        originalPrompt: 'prompt a',
      });

      const second = await savePlanRevision({
        ownerKey: 'owner-1',
        workspaceId: 'ws-1',
        planId: 'plan-b',
        title: 'پلن دوم',
        markdown: '# پلن B',
        originalPrompt: 'prompt b',
      });

      // Both plans sit at revision 1, so a bare revision-number sort is ambiguous.
      expect(first.revision).toBe(1);
      expect(second.revision).toBe(1);

      // Make plan-b the most recently touched record deterministically.
      fake.rows.find((row) => row.plan_id === 'plan-a')!.updated_at = '2026-01-01T00:00:00.000Z';
      fake.rows.find((row) => row.plan_id === 'plan-b')!.updated_at = '2026-01-02T00:00:00.000Z';

      const current = await getCurrentPlanRevision({ ownerKey: 'owner-1', workspaceId: 'ws-1' });

      expect(current?.planId).toBe('plan-b');

      // Editing plan-a afterwards makes it the latest, so restore follows the edit.
      fake.rows.find((row) => row.plan_id === 'plan-a')!.updated_at = '2026-01-03T00:00:00.000Z';

      const afterEdit = await getCurrentPlanRevision({ ownerKey: 'owner-1', workspaceId: 'ws-1' });

      expect(afterEdit?.planId).toBe('plan-a');
    } finally {
      await resetDbBackend();
    }
  });
});
