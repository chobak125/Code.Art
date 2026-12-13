import { describe, expect, it } from 'vitest';
import {
  summarizeReasoning,
  thinkingCompleted,
  thinkingDelta,
  thinkingStarted,
  toolLifecycle,
} from './canonical-events';

describe('canonical reasoning and activity events', () => {
  it('bounds and flattens provider reasoning before it can reach a renderer', () => {
    const summary = summarizeReasoning('  inspect\n\n the project   structure '.repeat(30));

    expect(summary.length).toBeLessThanOrEqual(240);
    expect(summary).not.toContain('\n');
    expect(summary.endsWith('…')).toBe(true);
  });

  it('uses the shared lifecycle vocabulary for reasoning', () => {
    expect(thinkingStarted('r1')).toEqual({
      type: 'thinking.started',
      payload: { id: 'r1', state: 'in-progress' },
    });
    expect(thinkingDelta('r1', 'inspect files')).toEqual({
      type: 'thinking.delta',
      payload: { id: 'r1', summary: 'inspect files', state: 'in-progress' },
    });
    expect(thinkingCompleted('r1', 'done')).toEqual({
      type: 'thinking.completed',
      payload: { id: 'r1', summary: 'done', state: 'complete' },
    });
  });

  it('uses the same tool lifecycle payload for every transport', () => {
    expect(
      toolLifecycle('tool.completed', {
        toolCallId: 't1',
        toolName: 'read_file',
        state: 'complete',
      }),
    ).toEqual({
      type: 'tool.completed',
      payload: { toolCallId: 't1', toolName: 'read_file', state: 'complete' },
    });
  });
});
