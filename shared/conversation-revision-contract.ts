import { isTerminalExecutionStatus, type ExecutionRunStatus } from './execution-product-contract';

/**
 * Phase 10 — the canonical contract for conversation revisions.
 *
 * Every conversation action (edit, regenerate, retry, continue, branch) is a
 * **new run** that points back at the run it came from. Nothing is ever
 * overwritten: the previous history stays readable and the new run carries its
 * own `parentRunId`, its own `revision` and its own identity.
 *
 * The contract is deliberately transport-neutral. The API, Web Codex and Desktop
 * Codex all speak it, and the browser uses it to build the envelopes it sends.
 */

export const CONVERSATION_RUN_VERSION = 1 as const;

export type ConversationRunAction = 'edit' | 'regenerate' | 'retry' | 'continue' | 'branch';

export type ConversationRunStatus = 'queued' | 'running' | 'blocked' | 'failed' | 'cancelled' | 'completed';

export interface ConversationRunCheckpoint {
  /** The canonical run the checkpoint was taken from. */
  runId: string;

  /** The last event sequence that is known to be valid. */
  sequence: number;

  /** Tool calls that already produced a successful result. */
  completedToolCallIds: string[];
}

export interface ConversationRunEnvelope {
  version: typeof CONVERSATION_RUN_VERSION;

  /** The identity of the new run. The server uses it as the canonical run id. */
  id: string;
  action: ConversationRunAction;

  /** The run this one was derived from. */
  parentRunId?: string;

  /** The first run of the branch this one belongs to. */
  rootRunId: string;

  /** The revision number inside the branch. */
  revision: number;

  /** The message the action was triggered from. */
  sourceMessageId?: string;

  /** The prompt that must be executed. */
  prompt: string;
  model?: string;
  provider?: string;
  mode?: 'build' | 'discuss';

  /** A digest of the project files the action was planned against. */
  filesRevision?: string;
  checkpoint?: ConversationRunCheckpoint;
}

export function createConversationRunId(prefix = 'conv'): string {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

  return `${prefix}-${random}`;
}

/**
 * The idempotency key of a conversation run.
 *
 * Two runs with the same key describe the same user intent, so the second one
 * must not repeat the side effects of the first. The key is built from the
 * action, the message it was triggered from and the revision, which is what
 * makes a double click detectable while a deliberate second retry is not.
 */
export function computeConversationDedupeKey(input: {
  action: ConversationRunAction;
  sourceMessageId?: string;
  parentRunId?: string;
  revision: number;
}): string {
  const anchor = input.sourceMessageId?.trim() || input.parentRunId?.trim() || 'root';

  return `${input.action}:${anchor}:${Math.max(1, Math.trunc(input.revision))}`;
}

export function nextConversationRevision(current: number | undefined): number {
  const value = Number(current ?? 0);

  return (Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0) + 1;
}

const TERMINAL_CONVERSATION_STATUSES = new Set<ConversationRunStatus>(['blocked', 'failed', 'cancelled', 'completed']);

export function isTerminalConversationStatus(status: ConversationRunStatus): boolean {
  return TERMINAL_CONVERSATION_STATUSES.has(status);
}

/**
 * The canonical execution status and the conversation status are two views of
 * the same terminal state, so the mapping has to be total and stable.
 */
export function mapExecutionStatusToConversationStatus(status: ExecutionRunStatus): ConversationRunStatus {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'blocked':
      return 'blocked';
    case 'cancelled':
      return 'cancelled';
    case 'failed':
      return 'failed';
    case 'interrupted':
      return 'failed';
    case 'running':
      return 'running';
    case 'queued':
      return 'queued';
    default:
      return isTerminalExecutionStatus(status) ? 'failed' : 'running';
  }
}

/**
 * Builds the envelope of a new conversation run.
 *
 * The root run id defaults to the parent, so a branch keeps pointing at the run
 * that started it even after several edits.
 */
export function buildConversationRunEnvelope(input: {
  id?: string;
  action: ConversationRunAction;
  parentRunId?: string;
  rootRunId?: string;
  revision: number;
  sourceMessageId?: string;
  prompt: string;
  model?: string;
  provider?: string;
  mode?: 'build' | 'discuss';
  filesRevision?: string;
  checkpoint?: ConversationRunCheckpoint;
}): ConversationRunEnvelope {
  const parentRunId = input.parentRunId?.trim() || undefined;
  const rootRunId = input.rootRunId?.trim() || parentRunId || input.id || 'root';

  return {
    version: CONVERSATION_RUN_VERSION,
    id: input.id ?? createConversationRunId(),
    action: input.action,
    ...(parentRunId ? { parentRunId } : {}),
    rootRunId,
    revision: Math.max(1, Math.trunc(input.revision)),
    ...(input.sourceMessageId?.trim() ? { sourceMessageId: input.sourceMessageId.trim() } : {}),
    prompt: input.prompt,
    ...(input.model?.trim() ? { model: input.model.trim() } : {}),
    ...(input.provider?.trim() ? { provider: input.provider.trim() } : {}),
    ...(input.mode ? { mode: input.mode } : {}),
    ...(input.filesRevision?.trim() ? { filesRevision: input.filesRevision.trim() } : {}),
    ...(input.checkpoint ? { checkpoint: input.checkpoint } : {}),
  };
}

export function isConversationRunEnvelope(value: unknown): value is ConversationRunEnvelope {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const envelope = value as Partial<ConversationRunEnvelope>;

  return (
    envelope.version === CONVERSATION_RUN_VERSION &&
    typeof envelope.id === 'string' &&
    envelope.id.length > 0 &&
    typeof envelope.action === 'string' &&
    ['edit', 'regenerate', 'retry', 'continue', 'branch'].includes(envelope.action) &&
    typeof envelope.revision === 'number' &&
    Number.isInteger(envelope.revision) &&
    envelope.revision >= 1 &&
    typeof envelope.rootRunId === 'string' &&
    envelope.rootRunId.length > 0 &&
    typeof envelope.prompt === 'string'
  );
}
