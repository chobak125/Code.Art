export const EXECUTION_CONTRACT_VERSION = 2 as const;
export const LEGACY_EXECUTION_CONTRACT_VERSION = 1 as const;
export type ExecutionContractVersion = typeof LEGACY_EXECUTION_CONTRACT_VERSION | typeof EXECUTION_CONTRACT_VERSION;

export type ExecutionEngine = 'api' | 'web-codex' | 'desktop-codex';
export type ExecutionMode = 'build' | 'discuss';
export type ExecutionRunStatus =
  'queued' | 'running' | 'completed' | 'blocked' | 'cancelled' | 'failed' | 'interrupted';

export type ExecutionEventType =
  | 'run.started'
  | 'thinking.started'
  | 'thinking.delta'
  | 'thinking.updated'
  | 'thinking.completed'
  | 'tool.started'
  | 'tool.updated'
  | 'tool.completed'
  | 'verification.started'
  | 'verification.updated'
  | 'verification.completed'
  | 'database.started'
  | 'database.updated'
  | 'database.completed'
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
  auxiliaryCalls?: Array<{
    provider?: string;
    model?: string;
    purpose: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }>;
}

export type ExecutionVerificationState = 'passed' | 'failed' | 'unavailable' | 'not-run';

export interface ExecutionEvidence {
  id: string;
  criterionId: string;
  kind: 'inspect' | 'edit' | 'run' | 'test' | 'preview' | 'database' | 'accessibility' | 'responsive' | 'rtl';
  eventSequence: number;
  revision: number;
  state: ExecutionVerificationState;
  summary: string;
}

export interface ExecutionReasoningPayload {
  id: string;
  summary?: string;
  detail?: string;
  state: 'in-progress' | 'complete';
}

export interface ExecutionToolPayload {
  toolCallId: string;
  toolName: string;
  state: 'in-progress' | 'complete' | 'error' | 'denied';
  summary?: string;
}

export interface ExecutionDatabasePayload {
  projectId: string;
  instanceId?: string;
  state: 'provisioning' | 'ready' | 'migration-failed' | 'suspended' | 'destroyed' | 'unavailable';
  summary: string;
}

export interface ExecutionCompletionReport {
  outcome: 'complete' | 'blocked' | 'cancelled' | 'failed' | 'interrupted';
  summary: string;
  verified: boolean;
  criteria?: Array<{ id: string; evidence: string[] }>;
  usage?: ExecutionUsage;
}

export interface ExecutionRunDescriptor {
  version: ExecutionContractVersion;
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
  version: ExecutionContractVersion;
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

const TERMINAL_STATUSES = new Set<ExecutionRunStatus>(['completed', 'blocked', 'cancelled', 'failed', 'interrupted']);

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

const EXECUTION_EVENT_TYPES: ReadonlySet<ExecutionEventType> = new Set<ExecutionEventType>([
  'run.started',
  'thinking.started',
  'thinking.delta',
  'thinking.updated',
  'thinking.completed',
  'tool.started',
  'tool.updated',
  'tool.completed',
  'verification.started',
  'verification.updated',
  'verification.completed',
  'database.started',
  'database.updated',
  'database.completed',
  'progress',
  'text.delta',
  'log',
  'usage',
  'files.snapshot',
  'completion',
  'error',
  'heartbeat',
]);

export function isExecutionEventType(value: unknown): value is ExecutionEventType {
  return typeof value === 'string' && EXECUTION_EVENT_TYPES.has(value as ExecutionEventType);
}

export function isExecutionEvent(value: unknown): value is ExecutionEvent {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const event = value as Partial<ExecutionEvent>;

  return (
    (event.version === LEGACY_EXECUTION_CONTRACT_VERSION || event.version === EXECUTION_CONTRACT_VERSION) &&
    typeof event.runId === 'string' &&
    event.runId.length > 0 &&
    Number.isInteger(event.sequence) &&
    Number(event.sequence) > 0 &&
    typeof event.occurredAt === 'string' &&
    typeof event.engine === 'string' &&
    typeof event.workspaceId === 'string' &&
    isExecutionEventType(event.type)
  );
}

export function isExecutionRunSnapshot(value: unknown): value is ExecutionRunSnapshot {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const snapshot = value as Partial<ExecutionRunSnapshot>;
  const run = snapshot.run as Partial<ExecutionRunDescriptor> | undefined;

  if (!run || !Array.isArray(snapshot.events)) {
    return false;
  }

  if (
    (run.version !== LEGACY_EXECUTION_CONTRACT_VERSION && run.version !== EXECUTION_CONTRACT_VERSION) ||
    typeof run.runId !== 'string' ||
    typeof run.ownerKey !== 'string' ||
    typeof run.workspaceId !== 'string' ||
    typeof run.engine !== 'string' ||
    typeof run.mode !== 'string' ||
    typeof run.status !== 'string' ||
    !Number.isInteger(run.lastSequence) ||
    (run.lastSequence as number) < 0
  ) {
    return false;
  }

  let previous = 0;

  for (const event of snapshot.events) {
    if (!isExecutionEvent(event) || event.runId !== run.runId || event.sequence <= previous) {
      return false;
    }

    previous = event.sequence;
  }

  return previous === run.lastSequence;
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
    ...(Array.isArray(input?.auxiliaryCalls)
      ? {
          auxiliaryCalls: input.auxiliaryCalls.map((call) => {
            const callPromptTokens = Math.max(0, Number(call.promptTokens || 0));
            const callCompletionTokens = Math.max(0, Number(call.completionTokens || 0));

            return {
              ...(call.provider ? { provider: call.provider } : {}),
              ...(call.model ? { model: call.model } : {}),
              purpose: call.purpose,
              promptTokens: callPromptTokens,
              completionTokens: callCompletionTokens,
              totalTokens: Math.max(callPromptTokens + callCompletionTokens, Number(call.totalTokens || 0)),
            };
          }),
        }
      : {}),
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
  completion?: ExecutionCompletionReport;
};

/**
 * Adapter-facing event envelope. Transports may emit either a legacy event or a
 * canonical event; the canonical form is normalized verbatim so every engine
 * publishes the same vocabulary.
 */
export type AdapterExecutionEvent = {
  type: 'chunk' | 'log' | 'error' | 'done' | 'usage' | 'files' | 'progress' | 'ping' | ExecutionEventType;
  text?: string;
  exitCode?: number;
  usage?: Partial<ExecutionUsage>;
  files?: unknown[];
  progress?: Record<string, unknown>;
  completion?: ExecutionCompletionReport;
  payload?: unknown;
};

export function isCanonicalEventType(value: unknown): value is ExecutionEventType {
  return isExecutionEventType(value);
}

export function normalizeAdapterExecutionEvent(event: AdapterExecutionEvent): {
  type: ExecutionEventType;
  payload: unknown;
  terminal?: ExecutionCompletionReport;
} {
  if (
    event.type !== 'chunk' &&
    event.type !== 'log' &&
    event.type !== 'error' &&
    event.type !== 'done' &&
    event.type !== 'usage' &&
    event.type !== 'files' &&
    event.type !== 'progress' &&
    event.type !== 'ping'
  ) {
    return { type: event.type, payload: event.payload ?? {} };
  }

  return normalizeLegacyExecutionEvent(event as LegacyExecutionEvent);
}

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

      const terminal: ExecutionCompletionReport = event.completion ?? {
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
