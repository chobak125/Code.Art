import { beforeEach, describe, expect, it } from 'vitest';
import {
  activeRunId,
  collectBranchRunIds,
  effectLedger,
  findEffect,
  fingerprintToolInput,
  getRunStatus,
  recordEffect,
  resetConversationRuns,
  runStatusStore,
  setActiveRun,
  setMessageRunMetadata,
  setRunStatus,
} from '~/lib/stores/conversationRuns';

/**
 * Phase 10 — the browser side of the conversation tree.
 *
 * The two things that matter here:
 *
 * 1. The **effect ledger** remembers the result of every project side effect,
 *    so a retry can reuse it instead of writing the same file or mutating the
 *    same database row twice.
 * 2. The **run status** is the real terminal state of a run, not a guess from
 *    a spinner.
 */

describe('Phase 10: conversation run store', () => {
  beforeEach(() => {
    resetConversationRuns();
    effectLedger.set({});
  });

  it('fingerprints the same call identically regardless of the key order', () => {
    const first = fingerprintToolInput('project_write_file', { path: 'a.ts', content: 'x' });
    const second = fingerprintToolInput('project_write_file', { content: 'x', path: 'a.ts' });

    expect(first).toBe(second);
  });

  it('fingerprints a different call differently', () => {
    const first = fingerprintToolInput('project_write_file', { path: 'a.ts' });
    const second = fingerprintToolInput('project_write_file', { path: 'b.ts' });

    expect(first).not.toBe(second);
  });

  it('reuses the recorded result of an identical side effect', () => {
    recordEffect('run-1', 'project_write_file', { path: 'a.ts' }, { written: true });

    const found = findEffect(['run-1'], 'project_write_file', { path: 'a.ts' });

    expect(found?.output).toEqual({ written: true });
  });

  it('does not reuse a result of a different call', () => {
    recordEffect('run-1', 'project_write_file', { path: 'a.ts' }, { written: true });

    expect(findEffect(['run-1'], 'project_write_file', { path: 'b.ts' })).toBeUndefined();
  });

  it('collects the run ids of a branch so a retry inherits its effects', () => {
    setMessageRunMetadata('m1', { runId: 'run-1', rootRunId: 'run-root', revision: 1 });
    setMessageRunMetadata('m2', { runId: 'run-2', rootRunId: 'run-root', revision: 2 });
    setMessageRunMetadata('m3', { runId: 'run-9', rootRunId: 'other-root', revision: 1 });

    const ids = collectBranchRunIds('run-root', 'run-1');

    expect(ids).toContain('run-1');
    expect(ids).toContain('run-2');
    expect(ids).toContain('run-root');
    expect(ids).not.toContain('run-9');
  });

  it('keeps the real terminal status of a run', () => {
    setRunStatus('run-1', 'failed', 'خطای شبکه');

    expect(getRunStatus('run-1')?.status).toBe('failed');
    expect(getRunStatus('run-1')?.summary).toBe('خطای شبکه');
  });

  it('tracks the run that is currently executing', () => {
    setActiveRun('run-1');

    expect(activeRunId.get()).toBe('run-1');

    setActiveRun(null);

    expect(activeRunId.get()).toBeNull();
  });

  it('clears the run state when the conversation changes', () => {
    setRunStatus('run-1', 'running');
    setActiveRun('run-1');

    resetConversationRuns();

    expect(runStatusStore.get()).toEqual({});
    expect(activeRunId.get()).toBeNull();
  });
});
