import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { isDatabaseConfigured } from '~/lib/.server/db/client';
import {
  approvePlanRevision,
  getApprovedPlanRevision,
  getCurrentPlanRevision,
  getPlanRevision,
  listPlanRevisions,
  PlanRepoError,
  savePlanRevision,
  toStructuredPlan,
} from '~/lib/.server/persistence/plan-repo';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

/**
 * Phase 9 — the durable plan surface.
 *
 * The route is the single owner-scoped entry point for plan persistence:
 *
 * - `GET /api/plans?workspaceId=…` — the current revision (restore).
 * - `GET /api/plans?workspaceId=…&planId=…&revision=…` — one exact revision.
 * - `GET /api/plans?workspaceId=…&history=1` — the revision history.
 * - `POST /api/plans` — save a plan (creates a new revision) or approve one.
 *
 * The browser keeps a cache, but the server record is the source of truth, so
 * a refresh, a logout/login, a device change and a reconnect all restore the
 * same plan.
 */

const workspaceSchema = z.string().trim().min(1).max(80);

const savePlanSchema = z.object({
  action: z.literal('save').default('save'),
  workspaceId: workspaceSchema,
  planId: z.string().trim().min(1).max(120).optional(),
  title: z.string().max(300).default(''),
  markdown: z.string().min(1).max(400_000),
  originalPrompt: z.string().max(40_000).default(''),
});

const approvePlanSchema = z.object({
  action: z.literal('approve'),
  workspaceId: workspaceSchema,
  planId: z.string().trim().min(1).max(120),
  revision: z.number().int().min(1).max(10_000),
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
  const planId = url.searchParams.get('planId')?.trim() || undefined;
  const revisionParam = url.searchParams.get('revision');
  const wantsHistory = url.searchParams.get('history') === '1';
  const wantsApproved = url.searchParams.get('approved') === '1';

  try {
    if (wantsApproved) {
      if (!planId) {
        return jsonError('invalid_request', 'شناسهٔ پلن برای تأیید الزامی است.', 400);
      }

      const approved = await getApprovedPlanRevision({
        ownerKey: owner.ownerKey,
        workspaceId,
        planId,
        env,
      });

      return Response.json({ ok: true, revision: approved, plan: approved ? toStructuredPlan(approved) : null });
    }

    if (wantsHistory) {
      const revisions = await listPlanRevisions({
        ownerKey: owner.ownerKey,
        workspaceId,
        planId,
        env,
      });

      return Response.json({ ok: true, revisions });
    }

    if (revisionParam && planId) {
      const revision = Number(revisionParam);

      if (!Number.isFinite(revision) || revision < 1) {
        return jsonError('invalid_request', 'شمارهٔ نسخهٔ پلن نامعتبر است.', 400);
      }

      const record = await getPlanRevision({
        ownerKey: owner.ownerKey,
        workspaceId,
        planId,
        revision,
        env,
      });

      if (!record) {
        return jsonError('plan_not_found', 'پلن موردنظر یافت نشد.', 404);
      }

      return Response.json({ ok: true, revision: record, plan: toStructuredPlan(record) });
    }

    const current = await getCurrentPlanRevision({ ownerKey: owner.ownerKey, workspaceId, planId, env });

    if (!current) {
      return Response.json({ ok: true, revision: null, plan: null });
    }

    return Response.json({ ok: true, revision: current, plan: toStructuredPlan(current) });
  } catch (error) {
    if (error instanceof PlanRepoError) {
      return jsonError(error.code, error.message, error.status);
    }

    return jsonError(
      'plan_read_failed',
      error instanceof Error ? error.message : 'خواندن پلن از سرور ناموفق بود.',
      500,
    );
  }
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return jsonError('method_not_allowed', 'متد مجاز نیست.', 405);
  }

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

  const action = (raw as { action?: unknown } | null)?.action;

  if (action === 'approve') {
    const parsed = approvePlanSchema.safeParse(raw);

    if (!parsed.success) {
      return jsonError('invalid_request', 'اطلاعات تأیید پلن نامعتبر است.', 400);
    }

    try {
      const record = await approvePlanRevision({
        ownerKey: owner.ownerKey,
        workspaceId: parsed.data.workspaceId,
        planId: parsed.data.planId,
        revision: parsed.data.revision,
        env,
      });

      return Response.json({ ok: true, revision: record, plan: toStructuredPlan(record) });
    } catch (error) {
      if (error instanceof PlanRepoError) {
        return jsonError(error.code, error.message, error.status);
      }

      return jsonError('plan_approval_failed', error instanceof Error ? error.message : 'تأیید پلن ناموفق بود.', 500);
    }
  }

  const parsed = savePlanSchema.safeParse(raw);

  if (!parsed.success) {
    return jsonError('invalid_request', 'اطلاعات ذخیرهٔ پلن نامعتبر است.', 400);
  }

  try {
    const record = await savePlanRevision({
      ownerKey: owner.ownerKey,
      workspaceId: parsed.data.workspaceId,
      planId: parsed.data.planId,
      title: parsed.data.title,
      markdown: parsed.data.markdown,
      originalPrompt: parsed.data.originalPrompt,
      env,
    });

    return Response.json({ ok: true, revision: record, plan: toStructuredPlan(record) });
  } catch (error) {
    if (error instanceof PlanRepoError) {
      return jsonError(error.code, error.message, error.status);
    }

    return jsonError(
      'plan_save_failed',
      error instanceof Error ? error.message : 'ذخیرهٔ پلن روی سرور ناموفق بود.',
      500,
    );
  }
}
