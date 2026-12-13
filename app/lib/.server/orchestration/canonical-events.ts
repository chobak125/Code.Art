import type {
  ExecutionCompletionReport,
  ExecutionReasoningPayload,
  ExecutionEventType,
  ExecutionToolPayload,
  ExecutionUsage,
} from '~/lib/orchestrator/execution-product-contract';

export type CanonicalEventInput = {
  type: ExecutionEventType;
  payload: unknown;
};

export function textDelta(text: string): CanonicalEventInput {
  return { type: 'text.delta', payload: { text } };
}

export function progress(label: string, status: string, message: string): CanonicalEventInput {
  return { type: 'progress', payload: { label, status, message } };
}

export function usage(value: ExecutionUsage): CanonicalEventInput {
  return { type: 'usage', payload: value };
}

export function completion(report: ExecutionCompletionReport): CanonicalEventInput {
  return { type: 'completion', payload: report };
}

const MAX_REASONING_SUMMARY_LENGTH = 240;

/** Keep provider reasoning bounded and presentation-safe; private chain-of-thought is never forwarded verbatim. */
export function summarizeReasoning(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

  if (!text) {
    return '';
  }

  return text.length > MAX_REASONING_SUMMARY_LENGTH
    ? `${text.slice(0, MAX_REASONING_SUMMARY_LENGTH - 1).trimEnd()}…`
    : text;
}

export function thinkingStarted(id: string): CanonicalEventInput {
  return { type: 'thinking.started', payload: { id, state: 'in-progress' } satisfies ExecutionReasoningPayload };
}

export function thinkingDelta(id: string, delta: string): CanonicalEventInput {
  return {
    type: 'thinking.delta',
    payload: { id, summary: summarizeReasoning(delta), state: 'in-progress' } satisfies ExecutionReasoningPayload,
  };
}

export function thinkingUpdated(id: string, summary: string): CanonicalEventInput {
  return {
    type: 'thinking.updated',
    payload: { id, summary: summarizeReasoning(summary), state: 'in-progress' } satisfies ExecutionReasoningPayload,
  };
}

export function thinkingCompleted(id: string, summary: string): CanonicalEventInput {
  return {
    type: 'thinking.completed',
    payload: { id, summary: summarizeReasoning(summary), state: 'complete' } satisfies ExecutionReasoningPayload,
  };
}

export function toolLifecycle(
  type: 'tool.started' | 'tool.updated' | 'tool.completed',
  payload: ExecutionToolPayload,
): CanonicalEventInput {
  return { type, payload };
}
