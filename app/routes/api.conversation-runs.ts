import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  ConversationRunError,
  getConversationRun,
  listConversationRuns,
  nextConversationRunRevision,
  registerConversationRun,
  updateConversationRunStatus,
} from '~/lib/.server/persistence/conversation-run-repo';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import {
  computeConversationDedupeKey,
  type ConversationRunAction,
} from '~/lib/orchestrator/conversation-revision-contract';

/**
 * Phase 10 — the conversation run surface.
 *
 * The route is the single owner-scoped entry point for the conversation tree:
 *
 * - `POST /api/conversation-runs` — reserve a run for an action. The server is
 *   the authority on the dedupe key: a second reservation of the same action
 *   returns the existing run and `created: false`, so the caller must not
 *   repeat the side effects.
 * - `PATCH /api/conversation-runs` — record the terminal status of a run.
 * - `GET /api/conversation-runs?workspaceId=…` — the branch of a run.
 */

const reserveSchema = z.object({
  action: z.enum(['edit', 'regenerate', 'retry', 'continue', 'branch']),
  workspaceId: z.string().trim().min(1).max(120).default('default'),
  runId: z.string().trim().min(8).max(160),
  parentRunId: z.string().trim().min(8).max(160).optional(),
  rootRunId: z.string().trim().min(8).max(160).optional(),
  revision: z.number().int().min(1).max(10_000).optional(),
  sourceMessageId: z.string().trim().min(1).max(200).optional(),
  prompt: z.string().max(200_000).default(''),
  model: z.string().trim().min(1).max(256).optional(),
  provider: z.string().trim().min(1).max(256).optional(),
  mode: z.enum(['build', 'discuss']).optional(),
  filesRevision: z.string().trim().max(200).optional(),
  checkpoint: z
    .object({
      runId: z.string().trim().min(1).max(160),
      sequence: z.number().int().min(0).max(1_000_000),
      completedToolCallIds: z.array(z.string().max(256)).max(500).default([]),
    })
    .optional(),
});

const statusSchema = z.object({
  workspaceId: z.string().trim().min(1).max(120).default('default'),
  runId: z.string().trim().min(8).max(160),
  status: z.enum(['queued', 'running', 'blocked', 'failed', 'cancelled', 'completed']),
});

function jsonError(code: string, message: string, status: number): Response {
  return Response.json({ ok: false, code, error: message }, { status });
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  if (!isDatabaseConfigured(env)) {
    return jsonError('database_unavailable', 'پایگاه داده پیکربندی نشده است.', 503);
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId')?.trim() || 'default';
  const runId = url.searchParams.get('runId')?.trim();
  const rootRunId = url.searchParams.get('rootRunId')?.trim();

  try {
    if (runId) {
      const record = await getConversationRun({ ownerKey: owner.ownerKey, workspaceId, runId, env });

      if (!record) {
        return jsonError('conversation_run_not_found', 'اجرای گفتگو یافت نشد.', 404);
      }

      return Response.json({ ok: true, run: record });
    }

    const runs = await listConversationRuns({ ownerKey: owner.ownerKey, workspaceId, rootRunId, env });

    return Response.json({ ok: true, runs });
  } catch (error) {
    return jsonError(
      'conversation_run_read_failed',
      error instanceof Error ? error.message : 'خواندن اجراهای گفتگو ناموفق بود.',
      500,
    );
  }
}

export async function action({ request, context }: ActionFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  if (!isDatabaseConfigured(env)) {
    return jsonError('database_unavailable', 'پایگاه داده پیکربندی نشده است.', 503);
  }

  let raw: unknown;

  try {
    raw = await readJsonBody(request, { maxBytes: 2 * 1024 * 1024 });
  } catch {
    return jsonError('invalid_request', 'خطا در خواندن درخواست.', 400);
  }

  if (request.method === 'PATCH') {
    const parsed = statusSchema.safeParse(raw);

    if (!parsed.success) {
      return jsonError('invalid_request', 'اطلاعات وضعیت اجرای گفتگو نامعتبر است.', 400);
    }

    try {
      const record = await updateConversationRunStatus({
        ownerKey: owner.ownerKey,
        workspaceId: parsed.data.workspaceId,
        runId: parsed.data.runId,
        status: parsed.data.status,
        env,
      });

      if (!record) {
        return jsonError('conversation_run_not_found', 'اجرای گفتگو یافت نشد.', 404);
      }

      return Response.json({ ok: true, run: record });
    } catch (error) {
      return jsonError(
        'conversation_run_status_failed',
        error instanceof Error ? error.message : 'ثبت وضعیت اجرای گفتگو ناموفق بود.',
        500,
      );
    }
  }

  if (request.method !== 'POST') {
    return jsonError('method_not_allowed', 'متد مجاز نیست.', 405);
  }

  const parsed = reserveSchema.safeParse(raw);

  if (!parsed.success) {
    return jsonError('invalid_request', 'اطلاعات اجرای گفتگو نامعتبر است.', 400);
  }

  const data = parsed.data;
  const parentRunId = data.parentRunId?.trim() || undefined;

  try {
    /*
     * The root run of a branch is inherited from the parent, so an edit chain
     * keeps pointing at the run that started it.
     */
    const rootRunId = data.rootRunId?.trim() || parentRunId || data.runId;

    const revision = data.revision
      ? data.revision
      : await nextConversationRunRevision({
          ownerKey: owner.ownerKey,
          workspaceId: data.workspaceId,
          rootRunId,
          env,
        });

    const { record, created } = await registerConversationRun({
      ownerKey: owner.ownerKey,
      workspaceId: data.workspaceId,
      runId: data.runId,
      ...(parentRunId ? { parentRunId } : {}),
      rootRunId,
      revision,
      action: data.action as ConversationRunAction,
      ...(data.sourceMessageId ? { sourceMessageId: data.sourceMessageId } : {}),
      prompt: data.prompt,
      ...(data.model ? { model: data.model } : {}),
      ...(data.provider ? { provider: data.provider } : {}),
      ...(data.mode ? { mode: data.mode } : {}),
      ...(data.filesRevision ? { filesRevision: data.filesRevision } : {}),
      ...(data.checkpoint ? { checkpoint: data.checkpoint } : {}),
      env,
    });

    return Response.json(
      {
        ok: true,
        created,
        run: record,
        dedupeKey: computeConversationDedupeKey({
          action: data.action as ConversationRunAction,
          sourceMessageId: data.sourceMessageId,
          parentRunId,
          revision,
        }),
      },
      { status: created ? 201 : 200 },
    );
  } catch (error) {
    if (error instanceof ConversationRunError) {
      return jsonError(error.code, error.message, error.status);
    }

    return jsonError(
      'conversation_run_reservation_failed',
      error instanceof Error ? error.message : 'رزرو اجرای گفتگو ناموفق بود.',
      500,
    );
  }
}
