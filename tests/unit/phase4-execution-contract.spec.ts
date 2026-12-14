import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { replayDesktopCodexRun } from '../../electron/main/utils/codex-bridge';
import {
  appendExecutionEvent,
  createExecutionRun,
  normalizeLegacyExecutionEvent,
  replayExecutionEvents,
  resolveExecutionPermission,
  terminalStatusForReport,
  type ExecutionEngine,
  type ExecutionRunSnapshot,
} from '../../shared/execution-product-contract';
import {
  createExecutionJournal,
  ExecutionRunJournal,
  loadExecutionRun,
  replayExecutionRun,
} from '~/lib/.server/orchestration/run-journal';

describe('Phase 4 shared execution product contract', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each<ExecutionEngine>(['api', 'web-codex', 'desktop-codex'])(
    'normalizes event ordering, usage and terminal semantics for %s',
    (engine) => {
      let snapshot: ExecutionRunSnapshot = {
        run: createExecutionRun({
          runId: `${engine}-contract-run`,
          engine,
          ownerKey: 'owner-a',
          workspaceId: 'ws-a',
          mode: 'build',
        }),
        events: [],
      };

      snapshot = appendExecutionEvent(snapshot, 'run.started', { status: 'running' });

      for (const legacy of [
        { type: 'progress' as const, progress: { label: 'inspect', status: 'complete' } },
        { type: 'usage' as const, usage: { promptTokens: 10, completionTokens: 4, totalTokens: 1 } },
        { type: 'done' as const, exitCode: 0 },
      ]) {
        const normalized = normalizeLegacyExecutionEvent(legacy);
        snapshot = appendExecutionEvent(
          snapshot,
          normalized.type,
          normalized.payload,
          normalized.terminal
            ? { status: terminalStatusForReport(normalized.terminal), report: normalized.terminal }
            : undefined,
        );
      }

      expect(snapshot.events.map((event) => event.sequence)).toEqual([1, 2, 3, 4]);
      expect(snapshot.events[2].payload).toMatchObject({ promptTokens: 10, completionTokens: 4, totalTokens: 14 });
      expect(snapshot.run.status).toBe('completed');
      expect(snapshot.run.report).toMatchObject({ outcome: 'complete', verified: false });
      expect(appendExecutionEvent(snapshot, 'log', { text: 'late duplicate' })).toBe(snapshot);
      expect(replayExecutionEvents(snapshot, 2).map((event) => event.sequence)).toEqual([3, 4]);
    },
  );

  it('uses the same least-privilege permission vocabulary without replacing Codex policy', () => {
    expect(resolveExecutionPermission('discuss', 'api')).toEqual({
      mode: 'discuss',
      workspaceAccess: 'read-only',
      approval: 'never',
      hostAccess: false,
    });
    expect(resolveExecutionPermission('build', 'web-codex')).toMatchObject({
      workspaceAccess: 'workspace-write',
      approval: 'automatic-review',
      hostAccess: false,
    });
    expect(resolveExecutionPermission('build', 'desktop-codex')).toEqual(
      resolveExecutionPermission('build', 'web-codex'),
    );
    expect(resolveExecutionPermission('build', 'api')).toMatchObject({ approval: 'tool-policy', hostAccess: false });
  });

  it('persists server run identity, replays only missing events and makes terminal completion idempotent', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-p4-runs-'));
    tempDirs.push(root);

    const env = { CODEART_RUNS_DIR: root };

    const initial = await createExecutionJournal({
      runId: 'web-codex-durable-01',
      ownerKey: 'owner-a',
      workspaceId: 'ws-a',
      engine: 'web-codex',
      mode: 'build',
      env,
    });

    const journal = new ExecutionRunJournal(initial, env);
    await journal.append('run.started', { status: 'running' });
    await journal.append('text.delta', { text: 'hello' });
    await journal.finish({ outcome: 'cancelled', summary: 'cancelled once', verified: false });
    expect(await journal.finish({ outcome: 'complete', summary: 'duplicate', verified: true })).toBeNull();

    const loaded = await loadExecutionRun('owner-a', 'web-codex-durable-01', env);
    expect(loaded?.run.status).toBe('cancelled');
    expect(loaded?.events).toHaveLength(3);
    expect(
      (await replayExecutionRun('owner-a', 'web-codex-durable-01', 1, env))?.events.map((e) => e.sequence),
    ).toEqual([2, 3]);
    expect(await replayExecutionRun('owner-b', 'web-codex-durable-01', 0, env)).toBeNull();
  });

  it('classifies a non-terminal server journal loaded after restart as interrupted', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-p4-server-restart-'));
    tempDirs.push(root);

    const env = { CODEART_RUNS_DIR: root };
    const ownerDir = path.join(root, 'owner-a');
    const runId = 'server-orphan-contract-01';

    const snapshot: ExecutionRunSnapshot = {
      run: {
        ...createExecutionRun({ runId, engine: 'web-codex', ownerKey: 'owner-a', workspaceId: 'ws-a', mode: 'build' }),
        status: 'running',
      },
      events: [],
    };

    const { writeFileSync, mkdirSync } = await import('node:fs');
    mkdirSync(ownerDir, { recursive: true });
    writeFileSync(path.join(ownerDir, `${runId}.json`), JSON.stringify(snapshot), 'utf8');

    const loaded = await loadExecutionRun('owner-a', runId, env);
    expect(loaded?.run.status).toBe('interrupted');
    expect(loaded?.run.report?.outcome).toBe('interrupted');
  });

  it('serializes concurrent journal appends with unique monotonic sequences', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-p4-concurrent-'));
    tempDirs.push(root);

    const env = { CODEART_RUNS_DIR: root };

    const journal = new ExecutionRunJournal(
      await createExecutionJournal({
        runId: 'concurrent-sequence-contract-01',
        ownerKey: 'owner-a',
        workspaceId: 'ws-a',
        engine: 'api',
        mode: 'build',
        env,
      }),
      env,
    );

    const events = await Promise.all(Array.from({ length: 20 }, (_, index) => journal.append('log', { index })));
    expect(events.map((event) => event?.sequence)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
    expect(journal.snapshot.run.lastSequence).toBe(20);

    /*
     * Every append performs a real serialized disk write, so the budget has to
     * tolerate slow CI workers without weakening the assertion.
     */
  }, 30_000);

  it('classifies an orphaned desktop run as interrupted and never replays side effects', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-p4-desktop-'));
    tempDirs.push(root);

    const runId = 'desktop-orphan-contract-01';

    const snapshot: ExecutionRunSnapshot = {
      run: {
        ...createExecutionRun({
          runId,
          engine: 'desktop-codex',
          ownerKey: 'desktop-local',
          workspaceId: 'C:/project',
          mode: 'build',
        }),
        status: 'running',
      },
      events: [],
    };

    const { writeFileSync, mkdirSync } = await import('node:fs');
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, `${runId}.json`), JSON.stringify(snapshot), 'utf8');

    const replay = await replayDesktopCodexRun(root, runId, 0);
    expect(replay?.run.status).toBe('interrupted');
    expect(replay?.events).toHaveLength(1);
    expect(replay?.events[0]).toMatchObject({
      type: 'completion',
      payload: { outcome: 'interrupted', verified: false },
    });
  });
});
