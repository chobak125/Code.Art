export const EXECUTION_CONTRACT_VERSION = 1 as const;

export type ExecutionEngine = 'api' | 'web-codex' | 'desktop-codex';
export type ExecutionMode = 'build' | 'discuss';
export type ExecutionRunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'blocked'
  | 'cancelled'
  | 'failed'
  | 'interrupted';

export type ExecutionEventType =
  | 'run.started'
  | 'progress'
  | 'text.delta'
  | 'log'
  | 'usage'
  | 'files.snapshot'
  | 'completion'
  | 'error'
  | 'heartbeat';

export interface ExecutionPermissionContract {
  mode: ExecutionMode;
  workspaceAccess: 'read-only' | 'workspace-write';
  approval: 'never' | 'automatic-review' | 'tool-policy';
  hostAccess: false;
}

export interface ExecutionBudgetContract {
  maxSteps: number;
  maxPromptTokens?: number;
  maxCompletionTokens?: number;
  maxTotalTokens?: number;
}

export interface ExecutionUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd?: number;
  provider?: string;
  model?: string;
}

export interface ExecutionCompletionReport {
  outcome: 'complete' | 'blocked' | 'cancelled' | 'failed' | 'interrupted';
  summary: string;
  verified: boolean;
  criteria?: Array<{ id: string; evidence: string[] }>;
  usage?: ExecutionUsage;
}

export interface ExecutionRunDescriptor {
  version: typeof EXECUTION_CONTRACT_VERSION;
  runId: string;
  engine: ExecutionEngine;
  ownerKey: string;
  workspaceId: string;
  mode: ExecutionMode;
  attempt: number;
  status: ExecutionRunStatus;
  createdAt: string;
  updatedAt: string;
  permission: ExecutionPermissionContract;
  budget: ExecutionBudgetContract;
  lastSequence: number;
  restartOf?: string;
  report?: ExecutionCompletionReport;
}

export interface ExecutionEvent<T = unknown> {
  version: typeof EXECUTION_CONTRACT_VERSION;
  runId: string;
  sequence: number;
  occurredAt: string;
  engine: ExecutionEngine;
  workspaceId: string;
  type: ExecutionEventType;
  payload: T;
}

export interface ExecutionRunSnapshot {
  run: ExecutionRunDescriptor;
  events: ExecutionEvent[];
}

const TERMINAL_STATUSES = new Set<ExecutionRunStatus>([
  'completed',
  'blocked',
  'cancelled',
  'failed',
  'interrupted',
]);

export function isTerminalExecutionStatus(status: ExecutionRunStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function createExecutionRunId(prefix = 'run'): string {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${random}`;
}

export function resolveExecutionPermission(mode: ExecutionMode, engine: ExecutionEngine): ExecutionPermissionContract {
  if (mode === 'discuss') {
    return { mode, workspaceAccess: 'read-only', approval: 'never', hostAccess: false };
  }

  return {
    mode,
    workspaceAccess: 'workspace-write',
    approval: engine === 'api' ? 'tool-policy' : 'automatic-review',
    hostAccess: false,
  };
}

export function createExecutionRun(input: {
  runId?: string;
  engine: ExecutionEngine;
  ownerKey: string;
  workspaceId: string;
  mode: ExecutionMode;
  budget?: Partial<ExecutionBudgetContract>;
  attempt?: number;
  restartOf?: string;
  now?: string;
}): ExecutionRunDescriptor {
  const now = input.now ?? new Date().toISOString();
  return {
    version: EXECUTION_CONTRACT_VERSION,
    runId: input.runId ?? createExecutionRunId(input.engine),
    engine: input.engine,
    ownerKey: input.ownerKey,
    workspaceId: input.workspaceId,
    mode: input.mode,
    attempt: Math.max(1, input.attempt ?? 1),
    status: 'queued',
    createdAt: now,
    updatedAt: now,
    permission: resolveExecutionPermission(input.mode, input.engine),
    budget: {
      maxSteps: Math.max(1, input.budget?.maxSteps ?? 32),
      ...(input.budget?.maxPromptTokens ? { maxPromptTokens: input.budget.maxPromptTokens } : {}),
      ...(input.budget?.maxCompletionTokens ? { maxCompletionTokens: input.budget.maxCompletionTokens } : {}),
      ...(input.budget?.maxTotalTokens ? { maxTotalTokens: input.budget.maxTotalTokens } : {}),
    },
    lastSequence: 0,
    ...(input.restartOf ? { restartOf: input.restartOf } : {}),
  };
}

export function appendExecutionEvent<T>(
  snapshot: ExecutionRunSnapshot,
  type: ExecutionEventType,
  payload: T,
  options?: { status?: ExecutionRunStatus; report?: ExecutionCompletionReport; now?: string },
): ExecutionRunSnapshot {
  if (isTerminalExecutionStatus(snapshot.run.status)) {
    return snapshot;
  }

  const now = options?.now ?? new Date().toISOString();
  const sequence = snapshot.run.lastSequence + 1;
  const event: ExecutionEvent<T> = {
    version: EXECUTION_CONTRACT_VERSION,
    runId: snapshot.run.runId,
    sequence,
    occurredAt: now,
    engine: snapshot.run.engine,
    workspaceId: snapshot.run.workspaceId,
    type,
    payload,
  };
  const status = options?.status ?? (type === 'run.started' ? 'running' : snapshot.run.status);

  return {
    run: {
      ...snapshot.run,
      status,
      updatedAt: now,
      lastSequence: sequence,
      ...(options?.report ? { report: options.report } : {}),
    },
    events: [...snapshot.events, event],
  };
}

export function replayExecutionEvents(snapshot: ExecutionRunSnapshot, afterSequence = 0): ExecutionEvent[] {
  return snapshot.events.filter((event) => event.sequence > Math.max(0, afterSequence));
}

export function normalizeExecutionUsage(input: Partial<ExecutionUsage> | undefined): ExecutionUsage {
  const promptTokens = Math.max(0, Number(input?.promptTokens ?? 0));
  const completionTokens = Math.max(0, Number(input?.completionTokens ?? 0));
  return {
    promptTokens,
    completionTokens,
    totalTokens: Math.max(promptTokens + completionTokens, Number(input?.totalTokens ?? 0)),
    ...(typeof input?.estimatedCostUsd === 'number' ? { estimatedCostUsd: input.estimatedCostUsd } : {}),
    ...(input?.provider ? { provider: input.provider } : {}),
    ...(input?.model ? { model: input.model } : {}),
  };
}

export function terminalStatusForReport(report: ExecutionCompletionReport): ExecutionRunStatus {
  return report.outcome === 'complete' ? 'completed' : report.outcome;
}

export type LegacyExecutionEvent = {
  type: 'chunk' | 'log' | 'error' | 'done' | 'usage' | 'files' | 'progress' | 'ping';
  text?: string;
  exitCode?: number;
  usage?: Partial<ExecutionUsage>;
  files?: unknown[];
  progress?: Record<string, unknown>;
};

export function normalizeLegacyExecutionEvent(event: LegacyExecutionEvent): {
  type: ExecutionEventType;
  payload: unknown;
  terminal?: ExecutionCompletionReport;
} {
  switch (event.type) {
    case 'chunk':
      return { type: 'text.delta', payload: { text: event.text ?? '' } };
    case 'progress':
      return { type: 'progress', payload: event.progress ?? {} };
    case 'usage':
      return { type: 'usage', payload: normalizeExecutionUsage(event.usage) };
    case 'files':
      return { type: 'files.snapshot', payload: { files: event.files ?? [] } };
    case 'error':
      return { type: 'error', payload: { message: event.text ?? 'Unknown execution error' } };
    case 'done': {
      const exitCode = event.exitCode ?? 0;
      const terminal: ExecutionCompletionReport = {
        outcome: exitCode === 0 ? 'complete' : exitCode === 130 ? 'cancelled' : 'failed',
        summary:
          exitCode === 0
            ? 'Executor finished successfully.'
            : exitCode === 130
              ? 'Execution was cancelled.'
              : `Executor exited with code ${exitCode}.`,
        verified: false,
      };
      return { type: 'completion', payload: terminal, terminal };
    }
    case 'ping':
      return { type: 'heartbeat', payload: {} };
    case 'log':
    default:
      return { type: 'log', payload: { text: event.text ?? '' } };
  }
}