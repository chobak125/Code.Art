import { atom, map } from 'nanostores';
import {
  computeConversationDedupeKey,
  type ConversationRunAction,
  type ConversationRunStatus,
} from '~/lib/orchestrator/conversation-revision-contract';

/**
 * Phase 10 — the browser side of the conversation run tree.
 *
 * The store keeps three things:
 *
 * 1. **The run metadata of every message.** A message knows which canonical run
 *    produced it and which run it was derived from, so the UI can build the
 *    conversation tree and so a regenerate can point at the run it replaces.
 * 2. **The status of every run.** The UI shows the real status
 *    (`running`/`blocked`/`failed`/`cancelled`/`completed`) instead of guessing
 *    from a spinner.
 * 3. **The effect ledger.** The fingerprint of every project side effect that
 *    already happened, so a retry can continue from the last valid checkpoint
 *    instead of writing the same file or mutating the same database row twice.
 */

/** The metadata a message carries about the run that produced it. */
export interface MessageRunMetadata {
  runId: string;
  parentRunId?: string;
  rootRunId: string;
  revision: number;
  action?: ConversationRunAction;
}

export interface RunStatusEntry {
  runId: string;
  status: ConversationRunStatus;
  summary?: string;
  updatedAt: number;
}

export interface EffectFingerprint {
  /** The run the effect belongs to. */
  runId: string;

  /** The tool that produced it. */
  toolName: string;

  /** A stable digest of the tool input. */
  fingerprint: string;

  /** The result, so a repeated call can reuse it. */
  output: unknown;
  completedAt: number;
}

/**
 * A stable digest of a tool input.
 *
 * The input is stringified with sorted keys so two identical calls in two
 * different object orders produce the same fingerprint.
 */
export function fingerprintToolInput(toolName: string, input: unknown): string {
  let serialized: string;

  try {
    serialized =
      JSON.stringify(input, (_key, value) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          return Object.keys(value as Record<string, unknown>)
            .sort()
            .reduce<Record<string, unknown>>((acc, key) => {
              acc[key] = (value as Record<string, unknown>)[key];

              return acc;
            }, {});
        }

        return value;
      }) ?? '';
  } catch {
    serialized = String(input ?? '');
  }

  return `${toolName}:${serialized}`;
}

export const messageRunMetadata = map<Record<string, MessageRunMetadata>>({});

export const runStatusStore = map<Record<string, RunStatusEntry>>({});

export const effectLedger = map<Record<string, EffectFingerprint>>({});

/**
 * The run that is currently executing.
 *
 * The effect ledger needs it to attribute a side effect to a run, and the
 * retry path needs it to find the effects of the branch it continues.
 */
export const activeRunId = atom<string | null>(null);

export function setActiveRun(runId: string | null): void {
  activeRunId.set(runId);
}

export function setMessageRunMetadata(messageId: string, metadata: MessageRunMetadata): void {
  if (!messageId) {
    return;
  }

  messageRunMetadata.setKey(messageId, metadata);
}

export function getMessageRunMetadata(messageId?: string): MessageRunMetadata | undefined {
  if (!messageId) {
    return undefined;
  }

  return messageRunMetadata.get()[messageId];
}

export function clearMessageRunMetadata(messageId: string): void {
  messageRunMetadata.setKey(messageId, undefined as unknown as MessageRunMetadata);
}

export function setRunStatus(runId: string, status: ConversationRunStatus, summary?: string): void {
  if (!runId) {
    return;
  }

  runStatusStore.setKey(runId, {
    runId,
    status,
    ...(summary ? { summary } : {}),
    updatedAt: Date.now(),
  });
}

export function getRunStatus(runId?: string): RunStatusEntry | undefined {
  if (!runId) {
    return undefined;
  }

  return runStatusStore.get()[runId];
}

export function resetConversationRuns(): void {
  messageRunMetadata.set({});
  runStatusStore.set({});
  activeRunId.set(null);
}

/**
 * Records a project side effect so a repeated call can be recognized.
 */
export function recordEffect(runId: string, toolName: string, input: unknown, output: unknown): string {
  const fingerprint = fingerprintToolInput(toolName, input);

  effectLedger.setKey(`${runId}:${fingerprint}`, {
    runId,
    toolName,
    fingerprint,
    output,
    completedAt: Date.now(),
  });

  return fingerprint;
}

/**
 * The recorded result of an identical side effect, when there is one.
 */
export function findEffect(runIds: string[], toolName: string, input: unknown): EffectFingerprint | undefined {
  const fingerprint = fingerprintToolInput(toolName, input);
  const ledger = effectLedger.get();

  for (const runId of runIds) {
    const found = ledger[`${runId}:${fingerprint}`];

    if (found) {
      return found;
    }
  }

  return undefined;
}

/**
 * The run ids a retry inherits.
 *
 * A retry continues the branch of the failed run, so it looks at the failed run
 * itself and at every run of the same branch.
 */
export function collectBranchRunIds(rootRunId?: string, runId?: string): string[] {
  const ids = new Set<string>();

  if (runId) {
    ids.add(runId);
  }

  if (rootRunId) {
    ids.add(rootRunId);

    for (const metadata of Object.values(messageRunMetadata.get())) {
      if (metadata.rootRunId === rootRunId) {
        ids.add(metadata.runId);
      }
    }
  }

  return [...ids];
}

export const conversationDedupeKeys = map<Record<string, string>>({});

/**
 * Remembers the dedupe key of a submitted action.
 *
 * The key is what the server uses to reject a repeated action, so the browser
 * keeps it in sync with the server instead of relying on the network alone.
 */
export function rememberDedupeKey(scope: string, key: string): void {
  conversationDedupeKeys.setKey(scope, key);
}

export function buildDedupeKey(input: {
  action: ConversationRunAction;
  sourceMessageId?: string;
  parentRunId?: string;
  revision: number;
}): string {
  return computeConversationDedupeKey(input);
}
