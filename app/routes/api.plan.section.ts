import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { checkScopedRateLimit, rateLimitResponse } from '~/lib/.server/api/rate-limit';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import { openPlanModelChannel } from '~/lib/.server/llm/plan-model';
import { loadPlanWorkspaceContext } from '~/lib/.server/llm/plan-workspace-context';
import { getCurrentPlanRevision, savePlanRevision } from '~/lib/.server/persistence/plan-repo';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { formatPlanWorkspaceContext } from '~/lib/common/project-context';
import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';
import {
  buildSectionRevisionPrompt,
  findPlanSection,
  mergeSectionRevision,
  normalizeRevisedSection,
  SECTION_REVISION_MAX_ATTEMPTS,
  splitPlanSections,
} from '~/lib/orchestrator/plan-sections';
import { withSecurity } from '~/lib/security';

/**
 * Phase 15 — section-scoped plan comments.
 *
 * The whole point of this route is that a comment changes **one** section. That
 * is guaranteed structurally instead of by asking the model nicely:
 *
 * - The document of record is the **server revision**, never the copy the
 *   browser holds, so ids and offsets cannot be forged by a stale client.
 * - The model only ever receives one section and returns one section.
 * - The replacement is validated (`normalizeRevisedSection`) and merged by a
 *   deterministic splice that then verifies every other section byte-for-byte.
 * - `revise` returns a preview and stores nothing; only `commit` creates a
 *   revision, and it re-derives the merge server-side from the section text it
 *   handed out. A stale preview is rejected instead of silently applied.
 */

const sectionRequestSchema = z
  .object({
    mode: z.enum(['revise', 'commit']),
    workspaceId: z.string().trim().min(1).max(80),
    planId: z.string().trim().min(1).max(120),
    baseRevision: z.number().int().min(1).max(10_000),
    sectionId: z.string().trim().min(1).max(120),
    comment: z.string().trim().max(4_000).optional(),
    selectedText: z.string().max(4_000).optional(),
    revisedSection: z.string().max(40_000).optional(),
    provider: z.string().max(120).optional(),
    model: z.string().max(120).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'revise' && !value.comment) {
      ctx.addIssue({ code: 'custom', path: ['comment'], message: 'comment is required for a revision' });
    }

    if (value.mode === 'commit' && !value.revisedSection) {
      ctx.addIssue({ code: 'custom', path: ['revisedSection'], message: 'revisedSection is required for a commit' });
    }
  });

function jsonError(code: string, message: string, status: number): Response {
  return Response.json({ ok: false, code, error: message }, { status });
}

export const action = withSecurity(planSectionAction, { allowedMethods: ['POST'] });

async function planSectionAction({ request, context }: ActionFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  let body: z.infer<typeof sectionRequestSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 128 * 1024 });
    const parsed = sectionRequestSchema.safeParse(raw);

    if (!parsed.success) {
      return jsonError('invalid_request', 'درخواست بازنویسی بخش پلن نامعتبر است.', 400);
    }

    body = parsed.data;
  } catch {
    return jsonError('invalid_request', 'خطا در خواندن درخواست بازنویسی بخش.', 400);
  }

  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  if (!isDatabaseConfigured(env)) {
    return jsonError('database_unavailable', 'پایگاه داده پیکربندی نشده است.', 503);
  }

  const scopedLimit = checkScopedRateLimit({
    endpoint: '/api/plan/section',
    ownerKey: owner.ownerKey,
    model: body.model,
  });

  if (!scopedLimit.allowed) {
    return rateLimitResponse(scopedLimit);
  }

  /*
   * Fail closed on a stale base revision. Commenting on a document the user is
   * no longer looking at would silently rewrite the wrong text, so the client
   * is told to reload instead.
   */
  const current = await getCurrentPlanRevision({
    ownerKey: owner.ownerKey,
    workspaceId: body.workspaceId,
    planId: body.planId,
    env,
  }).catch(() => null);

  if (!current) {
    return jsonError('plan_not_found', 'پلن موردنظر روی سرور یافت نشد.', 404);
  }

  if (current.revision !== body.baseRevision) {
    return jsonError(
      'plan_revision_stale',
      'نسخه‌ای که روی آن نظر نوشتید دیگر نسخهٔ جاری نیست. لطفاً پلن را بازخوانی کنید.',
      409,
    );
  }

  const sections = splitPlanSections(current.markdown);
  const section = findPlanSection(sections, body.sectionId);

  if (!section) {
    return jsonError('plan_section_not_found', 'بخش موردنظر در نسخهٔ جاری پلن پیدا نشد.', 409);
  }

  const plan: StructuredPlan = {
    id: current.planId,
    title: current.title,
    markdown: current.markdown,
    originalPrompt: current.originalPrompt,
    version: current.revision,
  };

  if (body.mode === 'commit') {
    const merged = mergeSectionRevision({
      markdown: plan.markdown,
      sections,
      sectionId: section.id,
      revisedSection: body.revisedSection ?? '',
    });

    if (!merged.ok) {
      return jsonError('section_merge_failed', merged.error || 'ادغام بخش بازنویسی‌شده ممکن نشد.', 422);
    }

    const nextHeading = /^#{1,6}\s+(.+?)\s*#*\s*$/m.exec(body.revisedSection ?? '')?.[1]?.trim();
    const title = section.level === 1 && nextHeading ? nextHeading.slice(0, 200) : plan.title;

    try {
      const record = await savePlanRevision({
        ownerKey: owner.ownerKey,
        workspaceId: body.workspaceId,
        planId: plan.id,
        title,
        markdown: merged.markdown,
        originalPrompt: plan.originalPrompt,
        env,
      });

      return Response.json({
        ok: true,
        mode: 'committed',
        plan: {
          id: record.planId,
          title: record.title,
          markdown: record.markdown,
          originalPrompt: record.originalPrompt,
          version: record.revision,
        },
        sectionId: section.id,
        untouchedSectionIds: merged.untouchedSectionIds,
        changedSections: 1,
      });
    } catch (error) {
      return jsonError(
        'plan_save_failed',
        error instanceof Error ? error.message : 'ذخیرهٔ نسخهٔ جدید پلن ناموفق بود.',
        500,
      );
    }
  }

  const workspaceContext = await loadPlanWorkspaceContext({
    ownerKey: owner.ownerKey,
    workspaceId: body.workspaceId,
    prompt: body.comment ?? '',
    env,
  }).catch(() => undefined);

  const formattedWorkspaceContext = formatPlanWorkspaceContext(workspaceContext);

  const opened = await openPlanModelChannel({
    request,
    env,
    provider: body.provider,
    model: body.model,
    estimatedPromptChars: section.text.length + (body.comment?.length ?? 0) + 1_000,
  });

  if (!opened.ok) {
    return jsonError(opened.code, opened.error, opened.status);
  }

  const { channel } = opened;

  let rejection: string | undefined;
  let acceptedSection: string | undefined;
  let mergedMarkdown: string | undefined;
  let untouchedSectionIds: string[] = [];

  try {
    /*
     * One bounded retry that carries the exact validation error back to the
     * model. If it still refuses, the user gets the reason instead of an
     * endless loop or a silently rewritten plan.
     */
    for (let attempt = 0; attempt < SECTION_REVISION_MAX_ATTEMPTS; attempt++) {
      const prompt = `${buildSectionRevisionPrompt({
        plan,
        section,
        comment: body.comment ?? '',
        selectedText: body.selectedText,
        workspaceContext: formattedWorkspaceContext,
      })}${
        rejection
          ? `\n\nPREVIOUS ATTEMPT WAS REJECTED: ${rejection}\nCorrect exactly that and output only the revised section again.`
          : ''
      }\n\nThis route is read-only: do NOT run shell commands and do NOT modify files.`;

      const completion = await channel.complete({ prompt, maxOutputTokens: 2_000 });

      if (!completion.ok) {
        return jsonError(completion.code, completion.error, completion.status);
      }

      /*
       * Normalize first so the preview the user accepts is byte-identical to the
       * block the merge will splice in.
       */
      const normalized = normalizeRevisedSection(completion.text, section);

      if (!normalized.text) {
        rejection = normalized.error;
        continue;
      }

      const merged = mergeSectionRevision({
        markdown: plan.markdown,
        sections,
        sectionId: section.id,
        revisedSection: normalized.text,
      });

      if (merged.ok) {
        acceptedSection = normalized.text;
        mergedMarkdown = merged.markdown;
        untouchedSectionIds = merged.untouchedSectionIds;
        break;
      }

      rejection = merged.error;
    }
  } finally {
    await channel.settle({ failed: !mergedMarkdown });
  }

  if (!mergedMarkdown || !acceptedSection) {
    return jsonError(
      'section_revision_rejected',
      rejection || 'بازنویسی این بخش موفقیت‌آمیز نبود. لطفاً نظر را کوتاه‌تر یا مشخص‌تر بنویسید.',
      422,
    );
  }

  return Response.json({
    ok: true,
    mode: 'preview',
    planId: plan.id,
    baseRevision: plan.version,
    section: {
      id: section.id,
      heading: section.heading,
      level: section.level,
      previousText: section.text.trim(),
      revisedText: acceptedSection,
    },
    mergedMarkdown,
    untouchedSectionIds,
    changedSections: 1,
  });
}
