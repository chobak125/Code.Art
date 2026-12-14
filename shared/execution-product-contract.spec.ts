import { describe, expect, it } from 'vitest';
import {
  EXECUTION_CONTRACT_VERSION,
  appendExecutionEvent,
  createExecutionRun,
  isExecutionEvent,
  isExecutionRunSnapshot,
  normalizeExecutionUsage,
  replayExecutionEvents,
  terminalStatusForReport,
  type ExecutionEngine,
  type ExecutionRunSnapshot,
} from './execution-product-contract';

function createFixture(engine: ExecutionEngine): ExecutionRunSnapshot {
  return {
    run: createExecutionRun({
      runId: `${engine}-phase0-fixture`,
      engine,
      ownerKey: 'phase0-owner',
      workspaceId: 'phase0-workspace',
      mode: 'build',
      now: '2026-12-13T05:16:00.000Z',
    }),
    events: [],
  };
}

describe('execution product contract v2', () => {
  it.each(['api', 'web-codex', 'desktop-codex'] as const)('builds the same ordered fixture for %s', (engine) => {
    let snapshot = createFixture(engine);

    snapshot = appendExecutionEvent(snapshot, 'run.started', { status: 'running' });
    snapshot = appendExecutionEvent(snapshot, 'thinking.started', {
      id: 'thinking-1',
      state: 'in-progress',
      summary: 'Inspecting the request.',
    });
    snapshot = appendExecutionEvent(snapshot, 'tool.completed', {
      toolCallId: 'tool-1',
      toolName: 'project_list_paths',
      state: 'complete',
    });
    snapshot = appendExecutionEvent(snapshot, 'verification.completed', {
      criterionId: 'criterion-1',
      state: 'passed',
      evidence: ['tool-1'],
    });

    const report = {
      outcome: 'complete' as const,
      summary: 'Verified fixture completed.',
      verified: true,
      criteria: [{ id: 'criterion-1', evidence: ['tool-1'] }],
    };
    snapshot = appendExecutionEvent(snapshot, 'completion', report, {
      status: terminalStatusForReport(report),
      report,
    });

    expect(snapshot.run.version).toBe(EXECUTION_CONTRACT_VERSION);
    expect(snapshot.run.status).toBe('completed');
    expect(snapshot.events.map((event) => event.type)).toEqual([
      'run.started',
      'thinking.started',
      'tool.completed',
      'verification.completed',
      'completion',
    ]);
    expect(isExecutionRunSnapshot(snapshot)).toBe(true);
  });

  it('rejects malformed event envelopes before they can enter a fixture', () => {
    expect(
      isExecutionEvent({
        version: EXECUTION_CONTRACT_VERSION,
        runId: 'run-1',
        sequence: 1,
        occurredAt: new Date().toISOString(),
        engine: 'api',
        workspaceId: 'workspace-1',
        type: 'not-a-contract-event',
        payload: {},
      }),
    ).toBe(false);

    expect(
      isExecutionRunSnapshot({
        run: {
          ...createExecutionRun({
            runId: 'run-1',
            engine: 'api',
            ownerKey: 'owner-1',
            workspaceId: 'workspace-1',
            mode: 'build',
          }),
          lastSequence: 2,
        },
        events: [],
      }),
    ).toBe(false);
  });

  it('preserves ordered replay and rejects late events after cancellation', () => {
    let snapshot = createFixture('api');
    snapshot = appendExecutionEvent(snapshot, 'run.started', { status: 'running' });
    snapshot = appendExecutionEvent(
      snapshot,
      'completion',
      {
        outcome: 'cancelled',
        summary: 'Cancelled by the client.',
        verified: false,
      },
      { status: 'cancelled' },
    );

    const late = appendExecutionEvent(snapshot, 'text.delta', { text: 'late' });

    expect(late).toBe(snapshot);
    expect(replayExecutionEvents(snapshot, 1).map((event) => event.type)).toEqual(['completion']);
  });

  it('accepts legacy version 1 snapshots for migration-safe reads', () => {
    const run = createExecutionRun({
      runId: 'legacy-run',
      engine: 'api',
      ownerKey: 'owner-1',
      workspaceId: 'workspace-1',
      mode: 'discuss',
    });
    const legacy = {
      run: { ...run, version: 1 as const, lastSequence: 1 },
      events: [
        {
          version: 1 as const,
          runId: run.runId,
          sequence: 1,
          occurredAt: new Date().toISOString(),
          engine: run.engine,
          workspaceId: run.workspaceId,
          type: 'run.started' as const,
          payload: { status: 'running' },
        },
      ],
    };

    expect(isExecutionRunSnapshot(legacy)).toBe(true);
  });

  it('normalizes total usage and auxiliary calls without undercounting', () => {
    expect(
      normalizeExecutionUsage({
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 1,
        auxiliaryCalls: [{ purpose: 'summary', promptTokens: 3, completionTokens: 2, totalTokens: 1 }],
      }),
    ).toEqual({
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      auxiliaryCalls: [{ purpose: 'summary', promptTokens: 3, completionTokens: 2, totalTokens: 5 }],
    });
  });
});
