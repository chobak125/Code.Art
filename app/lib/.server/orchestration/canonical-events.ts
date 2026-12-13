import type {
  ExecutionCompletionReport,
  ExecutionEventType,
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
