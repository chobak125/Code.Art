import {
  buildConversationRunEnvelope,
  type ConversationRunAction,
  type ConversationRunCheckpoint,
  type ConversationRunEnvelope,
} from '~/lib/orchestrator/conversation-revision-contract';

/**
 * Phase 10 — the browser side of the conversation run tree.
 *
 * The contract:
 *
 * - The **server** decides whether an action is new. `reserveConversationRun`
 *   returns `created: false` when the same action was already reserved, and in
 *   that case the caller must not execute the side effects again.
 * - The client never fabricates a success. A failed reservation is reported as
 *   a failure, so the UI can show the real status.
 */

export interface ConversationRunReservation {
  ok: boolean;
  created: boolean;
  code?: string;
  error?: string;
  run?: {
    id: string;
    runId: string;
    parentRunId?: string;
    rootRunId: string;
    revision: number;
    action: ConversationRunAction;
    status: string;
    dedupeKey: string;
  };
}

export interface ConversationRunStatusUpdate {
  ok: boolean;
  code?: string;
  error?: string;
}

async function readError(response: Response): Promise<{ code?: string; error?: string }> {
  const body = (await response
    .clone()
    .json()
    .catch(() => ({}))) as { code?: string; error?: string; message?: string };

  return { code: body.code, error: body.error || body.message };
}

/**
 * Reserves a run for a conversation action.
 *
 * The envelope carries the prompt, the model and the provider of the original
 * run, so a regenerate preserves the selection unless the user changed it.
 */
export async function reserveConversationRun(input: {
  action: ConversationRunAction;
  workspaceId: string;
  runId: string;
  parentRunId?: string;
  rootRunId?: string;
  revision?: number;
  sourceMessageId?: string;
  prompt: string;
  model?: string;
  provider?: string;
  mode?: 'build' | 'discuss';
  filesRevision?: string;
  checkpoint?: ConversationRunCheckpoint;
}): Promise<ConversationRunReservation> {
  try {
    const response = await fetch('/api/conversation-runs', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (!response.ok) {
      const failure = await readError(response);

      return { ok: false, created: false, code: failure.code, error: failure.error };
    }

    const body = (await response.json()) as {
      created?: boolean;
      run?: ConversationRunReservation['run'];
    };

    return { ok: true, created: body.created === true, run: body.run };
  } catch (error) {
    return {
      ok: false,
      created: false,
      code: 'conversation_run_unreachable',
      error: error instanceof Error ? error.message : 'ارتباط با سرور برای اجرای گفتگو ناموفق بود.',
    };
  }
}

/**
 * Records the terminal status of a conversation run.
 */
export async function updateConversationRunStatus(input: {
  workspaceId: string;
  runId: string;
  status: 'queued' | 'running' | 'blocked' | 'failed' | 'cancelled' | 'completed';
}): Promise<ConversationRunStatusUpdate> {
  try {
    const response = await fetch('/api/conversation-runs', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (!response.ok) {
      const failure = await readError(response);

      return { ok: false, code: failure.code, error: failure.error };
    }

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      code: 'conversation_run_status_unreachable',
      error: error instanceof Error ? error.message : 'ثبت وضعیت اجرای گفتگو ناموفق بود.',
    };
  }
}

/**
 * Reads the branch of a conversation.
 */
export async function listConversationRuns(input: {
  workspaceId: string;
  rootRunId?: string;
}): Promise<ConversationRunReservation['run'][]> {
  const params = new URLSearchParams({ workspaceId: input.workspaceId });

  if (input.rootRunId) {
    params.set('rootRunId', input.rootRunId);
  }

  try {
    const response = await fetch(`/api/conversation-runs?${params.toString()}`, {
      credentials: 'same-origin',
    });

    if (!response.ok) {
      return [];
    }

    const body = (await response.json()) as { runs?: ConversationRunReservation['run'][] };

    return body.runs ?? [];
  } catch {
    return [];
  }
}

/**
 * Builds the envelope of a new run out of the metadata of its parent.
 *
 * The prompt, the model and the provider of the parent are inherited, so a
 * regenerate keeps the same selection unless the caller overrides it.
 */
export function deriveConversationEnvelope(input: {
  action: ConversationRunAction;
  id: string;
  parent?: {
    runId: string;
    parentRunId?: string;
    rootRunId: string;
    revision: number;
    prompt?: string;
    model?: string;
    provider?: string;
    mode?: 'build' | 'discuss';
    filesRevision?: string;
  };
  revision: number;
  sourceMessageId?: string;
  prompt?: string;
  model?: string;
  provider?: string;
  mode?: 'build' | 'discuss';
  filesRevision?: string;
  checkpoint?: ConversationRunCheckpoint;
}): ConversationRunEnvelope {
  return buildConversationRunEnvelope({
    id: input.id,
    action: input.action,
    ...(input.parent?.runId ? { parentRunId: input.parent.runId } : {}),
    ...(input.parent?.rootRunId ? { rootRunId: input.parent.rootRunId } : {}),
    revision: input.revision,
    ...(input.sourceMessageId ? { sourceMessageId: input.sourceMessageId } : {}),
    prompt: input.prompt ?? input.parent?.prompt ?? '',
    ...((input.model ?? input.parent?.model) ? { model: input.model ?? input.parent?.model } : {}),
    ...((input.provider ?? input.parent?.provider) ? { provider: input.provider ?? input.parent?.provider } : {}),
    ...((input.mode ?? input.parent?.mode) ? { mode: input.mode ?? input.parent?.mode } : {}),
    ...((input.filesRevision ?? input.parent?.filesRevision)
      ? { filesRevision: input.filesRevision ?? input.parent?.filesRevision }
      : {}),
    ...(input.checkpoint ? { checkpoint: input.checkpoint } : {}),
  });
}
