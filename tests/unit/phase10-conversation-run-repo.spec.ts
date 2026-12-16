import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbBackend, DbQueryResult } from '~/lib/.server/db/types';

/**
 * Phase 10 — the durable conversation run registry.
 *
 * The fake implements only what the repository uses: the scoped SELECTs, the
 * `MAX(revision)` probe, the INSERT and the status UPDATE. The point of the
 * fake is to assert the **scope** of every statement and the **dedupe**
 * behaviour, not to re-implement PostgreSQL.
 */

interface FakeRun {
  id: string;
  owner_key: string;
  workspace_id: string;
  run_id: string;
  parent_run_id: string | null;
  root_run_id: string;
  revision: number;
  action: string;
  source_message_id: string | null;
  dedupe_key: string;
  status: string;
  prompt: string;
  model: string | null;
  provider: string | null;
  mode: string | null;
  files_revision: string | null;
  checkpoint_json: unknown;
  created_at: string;
  updated_at: string;
}

function createFakeDb(): { backend: DbBackend; rows: FakeRun[]; queries: string[] } {
  const rows: FakeRun[] = [];
  const queries: string[] = [];

  let nextId = 1;

  const matches = (row: FakeRun, params: unknown[]): boolean => {
    const [owner, workspace, runId] = params;

    return row.owner_key === owner && row.workspace_id === workspace && row.run_id === runId;
  };

  const backend = {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
      queries.push(text.replace(/\s+/g, ' ').trim());

      const normalized = text.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT MAX(revision)')) {
        const scoped = rows.filter(
          (row) => row.owner_key === params[0] && row.workspace_id === params[1] && row.root_run_id === params[2],
        );

        const max = scoped.reduce((acc, row) => Math.max(acc, row.revision), 0);

        return { rows: [{ max_revision: String(max) }] as unknown as T[], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT * FROM conversation_runs')) {
        const isDedupe = normalized.includes('dedupe_key = $3');
        const isBranch = normalized.includes('root_run_id = $3');
        const isInFlight = normalized.includes("status IN ('queued', 'running')");

        let scoped = rows.filter((row) => {
          if (isDedupe) {
            return row.owner_key === params[0] && row.workspace_id === params[1] && row.dedupe_key === params[2];
          }

          if (isBranch) {
            return row.owner_key === params[0] && row.workspace_id === params[1] && row.root_run_id === params[2];
          }

          if (isInFlight) {
            return (
              row.owner_key === params[0] &&
              row.workspace_id === params[1] &&
              row.action === params[2] &&
              row.source_message_id === params[3]
            );
          }

          return matches(row, params);
        });

        if (isInFlight) {
          scoped = scoped.filter((row) => row.status === 'queued' || row.status === 'running');
        }

        scoped = [...scoped].sort((a, b) => b.revision - a.revision);

        return { rows: scoped as unknown as T[], rowCount: scoped.length };
      }

      if (normalized.startsWith('UPDATE conversation_runs')) {
        const scoped = rows.filter((row) => matches(row, params));

        for (const row of scoped) {
          row.status = String(params[3]);
          row.updated_at = new Date().toISOString();
        }

        return { rows: scoped as unknown as T[], rowCount: scoped.length };
      }

      if (normalized.startsWith('INSERT INTO conversation_runs')) {
        const dedupeKey = String(params[9]);

        /*
         * The unique constraint on `(owner_key, workspace_id, dedupe_key)` is
         * what makes a repeated action fail the insert.
         */
        const duplicate = rows.some(
          (row) => row.owner_key === params[1] && row.workspace_id === params[2] && row.dedupe_key === dedupeKey,
        );

        if (duplicate) {
          return { rows: [] as unknown as T[], rowCount: 0 };
        }

        const created: FakeRun = {
          id: `conv-${nextId++}`,
          owner_key: String(params[1]),
          workspace_id: String(params[2]),
          run_id: String(params[3]),
          parent_run_id: params[4] ? String(params[4]) : null,
          root_run_id: String(params[5]),
          revision: Number(params[6]),
          action: String(params[7]),
          source_message_id: params[8] ? String(params[8]) : null,
          dedupe_key: dedupeKey,
          status: 'queued',
          prompt: String(params[10]),
          model: params[11] ? String(params[11]) : null,
          provider: params[12] ? String(params[12]) : null,
          mode: params[13] ? String(params[13]) : null,
          files_revision: params[14] ? String(params[14]) : null,
          checkpoint_json: params[15] ? JSON.parse(String(params[15])) : null,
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

describe('Phase 10: durable conversation runs', () => {
  let fake: ReturnType<typeof createFakeDb>;

  /*
   * The migrations run once for the whole file. `ensureDatabaseReady` replays
   * them whenever the testing backend changes, so the backend is installed once
   * and only the rows are reset between the tests.
   */
  beforeAll(async () => {
    const { ensureDatabaseReady, setDbBackendForTesting } = await import('~/lib/.server/db/client');

    fake = createFakeDb();
    setDbBackendForTesting(fake.backend);

    await ensureDatabaseReady(undefined);
  }, 60_000);

  afterAll(async () => {
    const { resetDbBackend } = await import('~/lib/.server/db/client');

    await resetDbBackend();
  });

  beforeEach(() => {
    fake.rows.length = 0;
    fake.queries.length = 0;
  });

  it('creates a new run for every action and never overwrites the previous one', async () => {
    const { registerConversationRun } = await import('~/lib/.server/persistence/conversation-run-repo');

    const first = await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-1',
      rootRunId: 'run-1',
      revision: 1,
      action: 'edit',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    expect(first.created).toBe(true);
    expect(first.record.runId).toBe('run-1');

    const second = await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-2',
      parentRunId: 'run-1',
      rootRunId: 'run-1',
      revision: 2,
      action: 'regenerate',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    expect(second.created).toBe(true);
    expect(second.record.parentRunId).toBe('run-1');
    expect(fake.rows).toHaveLength(2);
  });

  it('rejects a repeated action instead of executing its side effects twice', async () => {
    const { registerConversationRun } = await import('~/lib/.server/persistence/conversation-run-repo');

    const first = await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-1',
      rootRunId: 'run-1',
      revision: 1,
      action: 'retry',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    expect(first.created).toBe(true);

    const repeated = await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-2',
      parentRunId: 'run-1',
      rootRunId: 'run-1',
      revision: 1,
      action: 'retry',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    expect(repeated.created).toBe(false);
    expect(repeated.record.runId).toBe('run-1');
    expect(fake.rows).toHaveLength(1);
  });

  it('refuses to start a second execution of an action that is still running', async () => {
    const { registerConversationRun } = await import('~/lib/.server/persistence/conversation-run-repo');

    await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-1',
      rootRunId: 'run-1',
      revision: 1,
      action: 'retry',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    const second = await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-2',
      parentRunId: 'run-1',
      rootRunId: 'run-1',
      revision: 2,
      action: 'retry',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    expect(second.created).toBe(false);
    expect(second.record.runId).toBe('run-1');
    expect(fake.rows).toHaveLength(1);
  });

  it('keeps the runs of one owner and workspace away from another owner', async () => {
    const { getConversationRun, listConversationRuns, registerConversationRun } =
      await import('~/lib/.server/persistence/conversation-run-repo');

    await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-1',
      rootRunId: 'run-1',
      revision: 1,
      action: 'edit',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    const foreign = await getConversationRun({ ownerKey: 'owner-2', workspaceId: 'ws-1', runId: 'run-1' });

    expect(foreign).toBeNull();

    const foreignList = await listConversationRuns({ ownerKey: 'owner-2', workspaceId: 'ws-1' });

    expect(foreignList).toHaveLength(0);

    const own = await getConversationRun({ ownerKey: 'owner-1', workspaceId: 'ws-1', runId: 'run-1' });

    expect(own?.runId).toBe('run-1');
  });

  it('scopes every statement by owner and workspace', async () => {
    const { getConversationRun, registerConversationRun } =
      await import('~/lib/.server/persistence/conversation-run-repo');

    await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-1',
      rootRunId: 'run-1',
      revision: 1,
      action: 'edit',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    await getConversationRun({ ownerKey: 'owner-1', workspaceId: 'ws-1', runId: 'run-1' });

    const scoped = fake.queries.filter((query) => query.includes('conversation_runs'));

    expect(scoped.length).toBeGreaterThan(0);

    for (const query of scoped) {
      expect(query).toContain('owner_key');
      expect(query).toContain('workspace_id');
    }
  });

  it('bumps the revision of a branch', async () => {
    const { nextConversationRunRevision, registerConversationRun } =
      await import('~/lib/.server/persistence/conversation-run-repo');

    expect(await nextConversationRunRevision({ ownerKey: 'owner-1', workspaceId: 'ws-1', rootRunId: 'run-root' })).toBe(
      1,
    );

    await registerConversationRun({
      ownerKey: 'owner-1',
      workspaceId: 'ws-1',
      runId: 'run-1',
      rootRunId: 'run-root',
      revision: 1,
      action: 'edit',
      sourceMessageId: 'u1',
      prompt: 'متن',
    });

    expect(await nextConversationRunRevision({ ownerKey: 'owner-1', workspaceId: 'ws-1', rootRunId: 'run-root' })).toBe(
      2,
    );
  });
});
