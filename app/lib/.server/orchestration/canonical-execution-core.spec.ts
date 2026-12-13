import { describe, expect, it } from 'vitest';
import { CanonicalExecutionCore } from './canonical-execution-core';
import { createExecutionJournal, ExecutionRunJournal } from './run-journal';

async function createCore() {
  const snapshot = await createExecutionJournal({
    runId: `phase2-${crypto.randomUUID()}`,
    ownerKey: 'phase2-test',
    workspaceId: 'phase2-workspace',
    engine: 'api',
    mode: 'build',
  });

  return new CanonicalExecutionCore(new ExecutionRunJournal(snapshot));
}

describe('CanonicalExecutionCore', () => {
  it('records the shared lifecycle and emits one terminal event', async () => {
    const core = await createCore();

    await core.start();
    await core.transition('plan', { criteria: ['build'] });
    await core.transition('implement', { revision: 1 });
    await core.transition('test', { passed: true });
    await core.complete({ outcome: 'complete', summary: 'verified', verified: true });
    await core.complete({ outcome: 'failed', summary: 'late result', verified: false });

    expect(core.snapshot.run.status).toBe('completed');
    expect(core.snapshot.events.filter((event) => event.type === 'completion')).toHaveLength(1);
    expect(core.snapshot.events.map((event) => event.sequence)).toEqual([1, 2, 3, 4, 5]);
  });

  it('fails closed when completion has no verification evidence', async () => {
    const core = await createCore();

    await core.start();
    await core.complete({ outcome: 'complete', summary: 'exit code was zero', verified: false });

    expect(core.snapshot.run.status).toBe('blocked');
    expect(core.snapshot.run.report?.verified).toBe(false);
    expect(core.snapshot.run.report?.summary).toContain('verification evidence is missing');
  });
});
