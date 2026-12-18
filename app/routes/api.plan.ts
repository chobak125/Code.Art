import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { checkScopedRateLimit, rateLimitResponse } from '~/lib/.server/api/rate-limit';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { openPlanModelChannel, type PlanModelChannel } from '~/lib/.server/llm/plan-model';
import { runPlanResearch } from '~/lib/.server/llm/plan-research';
import { loadPlanWorkspaceContext } from '~/lib/.server/llm/plan-workspace-context';
import { summarizeReasoning } from '~/lib/.server/orchestration/canonical-events';
import { savePlanRevision } from '~/lib/.server/persistence/plan-repo';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { canonicalErrorResponse, classifyError, type CanonicalErrorCode } from '~/lib/common/canonical-error';
import { formatPlanWorkspaceContext, type PlanWorkspaceContext } from '~/lib/common/project-context';
import {
  buildPlanGenerationPrompt,
  buildPlanRevisionPrompt,
  parseMarkdownPlanResponse,
  type StructuredPlan,
} from '~/lib/orchestrator/plan-protocol';
import { withSecurity } from '~/lib/security';

const planRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(40_000),
  provider: z.string().max(120).optional(),
  model: z.string().max(120).optional(),
  conversationSummary: z.string().max(12_000).optional(),
  webSearchEnabled: z.boolean().optional().default(true),
  workspaceId: z.string().trim().min(1).max(80).optional(),
  projectContext: z
    .object({
      version: z.literal(1),
      exists: z.boolean(),
      fileCount: z.number().int().min(0).max(100_000),
      paths: z.array(z.string().max(1024)).max(300),
      manifestPaths: z.array(z.string().max(1024)).max(24),
      frameworks: z.array(z.string().max(64)).max(24),
    })
    .optional(),
  workspaceContext: z
    .object({
      version: z.literal(1),
      files: z.array(z.object({ path: z.string().max(1024), content: z.string().max(12_000) })).max(12),
      truncated: z.boolean(),
    })
    .optional(),
  currentPlan: z
    .object({
      id: z.string().max(120),
      title: z.string().max(200),
      markdown: z.string().max(40_000),
      originalPrompt: z.string().max(40_000),
      version: z.number().int().min(1).max(100),
    })
    .optional(),
});

export const action = withSecurity(planAction, {
  allowedMethods: ['POST'],
});

interface PlanProgressEvent {
  label: string;
  kind: 'thinking' | 'command' | 'info';
  status: 'in-progress' | 'complete';
  message: string;
  detail?: string;
}

type PlanOutcome =
  | { ok: true; plan: StructuredPlan; source: string; modelUsed: string }
  | { ok: false; status: number; error: string; code: CanonicalErrorCode };

/**
 * One read-only research pass, reused by generation and full-plan revision.
 *
 * The investigators are the difference between a plan that guesses and a plan
 * that knows: what already exists in the project, what the domain actually
 * requires, and which current technical facts would otherwise be wrong. Each
 * one is bounded and fails soft, so a dead search provider degrades the
 * evidence rather than blocking the user.
 */
async function collectPlanResearch(input: {
  channel: PlanModelChannel;
  emitProgress?: (evt: PlanProgressEvent) => void;
  userPrompt: string;
  conversationSummary?: string;
  workspaceContext?: PlanWorkspaceContext;
  webSearchEnabled: boolean;
  env?: RuntimeEnv;
}): Promise<string | undefined> {
  const report = await runPlanResearch({
    userPrompt: input.userPrompt,
    conversationSummary: input.conversationSummary,
    workspaceContext: input.workspaceContext,
    env: input.env as Record<string, string | undefined> | undefined,
    webSearchEnabled: input.webSearchEnabled,
    runLightCompletion: (prompt) =>
      input.channel.completeText({ prompt, taskKind: 'suggestions', maxOutputTokens: 1_500, timeoutMs: 10_000 }),
    onEvent: (event) => {
      /*
       * The progress contract has two wire states, so a non-run investigation is
       * marked in its message instead of being shown as a finished success.
       */
      const outcome = event.status === 'failed' ? 'ناموفق' : event.status === 'skipped' ? 'رد شده' : '';

      input.emitProgress?.({
        label: `research-${event.agent}`,
        kind: 'info',
        status: event.status === 'in-progress' ? 'in-progress' : 'complete',
        message: outcome ? `${event.message} — ${outcome}` : event.message,
        detail: event.detail,
      });
    },
  }).catch(() => null);

  return report?.block?.trim() ? report.block : undefined;
}

async function planAction({ request, context }: ActionFunctionArgs) {
  let body: z.infer<typeof planRequestSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 192 * 1024 });
    const parsed = planRequestSchema.safeParse(raw);

    if (!parsed.success) {
      return canonicalErrorResponse({
        code: 'invalid_request',
        message: 'درخواست تولید پلن نامعتبر است.',
      });
    }

    body = parsed.data;
  } catch {
    return canonicalErrorResponse({
      code: 'invalid_request',
      message: 'خطا در خواندن درخواست پلن.',
    });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const isRevision = Boolean(body.currentPlan);
  const baseOriginalPrompt = body.currentPlan?.originalPrompt || body.prompt;
  const prevVersion = body.currentPlan?.version ?? 0;

  const wantsNdjson = (request.headers.get('accept') || '').includes('application/x-ndjson');

  let workspaceContext: PlanWorkspaceContext | undefined;
  let ownerKey = 'local-workspace';

  if (body.workspaceId) {
    const owner = await resolveWorkspaceOwner(request, env);

    if (owner instanceof Response) {
      return owner;
    }

    ownerKey = owner.ownerKey;

    workspaceContext = await loadPlanWorkspaceContext({
      ownerKey: owner.ownerKey,
      workspaceId: body.workspaceId,
      prompt: body.prompt,
      clientFallback: body.workspaceContext,
      env,
    });
  }

  /*
   * Owner/model scoped budget.
   *
   * Plan generation used to opt out of the rate limiter entirely, which made
   * it the most expensive endpoint in the product completely unbounded. The
   * budget is evaluated per owner and per selected model so one caller cannot
   * drain a shared model pool.
   */
  const scopedLimit = checkScopedRateLimit({
    endpoint: '/api/plan',
    ownerKey,
    model: body.model,
  });

  if (!scopedLimit.allowed) {
    return rateLimitResponse(scopedLimit);
  }

  const formattedWorkspaceContext = formatPlanWorkspaceContext(workspaceContext);

  const executePlanPipeline = async (emitProgress?: (evt: PlanProgressEvent) => void): Promise<PlanOutcome> => {
    const opened = await openPlanModelChannel({
      request,
      env,
      provider: body.provider,
      model: body.model,
      estimatedPromptChars: body.prompt.length + (formattedWorkspaceContext?.length ?? 0) + 2_500,
    });

    if (!opened.ok) {
      return { ok: false, status: opened.status, error: opened.error, code: opened.code };
    }

    const { channel } = opened;

    try {
      const researchBlock = isRevision
        ? undefined
        : await collectPlanResearch({
            channel,
            emitProgress,
            userPrompt: body.prompt,
            conversationSummary: body.conversationSummary,
            workspaceContext,
            webSearchEnabled: body.webSearchEnabled !== false,
            env,
          });

      const basePrompt = isRevision
        ? buildPlanRevisionPrompt({
            currentPlan: body.currentPlan as StructuredPlan,
            workspaceContext: formattedWorkspaceContext,
            revisionFeedback: body.prompt,
          })
        : buildPlanGenerationPrompt({
            userPrompt: body.prompt,
            conversationSummary: body.conversationSummary,
            researchBlock,
            workspaceContext: formattedWorkspaceContext,
          });

      const llmPrompt = `${basePrompt}\n\nIMPORTANT EXECUTION RULE: This route is read-only. Do NOT run shell commands and do NOT modify files. Use only the bounded workspace context supplied above, then directly output the complete Markdown implementation plan.`;

      let lastEmittedHeading = '';

      const completion = await channel.complete({
        prompt: llmPrompt,
        onDelta: (accumulated) => {
          // Emit real Markdown section headings generated by the model itself
          const headingMatches = accumulated.match(/^##\s+(.+)$/gm);
          const latestHeading = headingMatches?.[headingMatches.length - 1]?.replace(/^##\s+/, '').trim();

          if (latestHeading && latestHeading !== lastEmittedHeading) {
            lastEmittedHeading = latestHeading;
            emitProgress?.({
              label: `plan-section-${headingMatches?.length ?? 1}`,
              kind: 'info',
              status: 'complete',
              message: latestHeading,
            });
          }
        },
        onCanonicalEvent: (event) => {
          if (!event.type.startsWith('thinking.')) {
            return;
          }

          const payload = event.payload as { id?: string; summary?: string };
          const summary = summarizeReasoning(payload.summary) || 'در حال آماده‌سازی پلن...';
          emitProgress?.({
            label: `llm-reasoning-${payload.id ?? 'model'}`,
            kind: 'thinking',
            status: event.type === 'thinking.completed' ? 'complete' : 'in-progress',
            message: summary,
            detail: summary,
          });
        },
        onProgress: emitProgress,
      });

      if (!completion.ok) {
        return { ok: false, status: completion.status, error: completion.error, code: completion.code };
      }

      /*
       * A truncated answer is a different failure from a malformed one. It used
       * to be reported as "the plan was not complete" with no hint that the
       * output cap was the cause, so the user retried the same doomed request.
       */
      if (completion.truncated) {
        return {
          ok: false,
          status: 502,
          error:
            'پلن در میانهٔ خروجی و به‌دلیل سقف طول پاسخ مدل ناقص ماند. درخواست را کوچک‌تر کنید یا مدل دیگری انتخاب کنید.',
          code: 'upstream_error',
        };
      }

      const structured = parseMarkdownPlanResponse(completion.text, baseOriginalPrompt, prevVersion);

      if (structured) {
        return { ok: true, plan: structured, source: channel.source, modelUsed: completion.modelUsed };
      }

      return {
        ok: false,
        status: 502,
        error: isRevision
          ? 'پاسخ بازبینی پلن کامل نبود. لطفاً دوباره امتحان کنید.'
          : 'پاسخ کامل پلن از مدل دریافت نشد (زمان تحلیل طولانی شد یا خروجی ناقص بود). لطفاً دوباره امتحان کنید.',
        code: 'upstream_error',
      };
    } catch (error) {
      const classified = classifyError(error);

      return {
        ok: false,
        status: classified.code === 'timeout' ? 408 : 502,
        error: error instanceof Error ? error.message : 'خطا در ارتباط با مدل برای تولید پلن.',
        code: classified.code,
      };
    } finally {
      await channel.settle();
    }
  };

  /*
   * Phase 9 — the generated plan is persisted as a **server-side revision**
   * before it is handed to the client. The client cache is only a copy of
   * this record, so a refresh, a logout/login, a device change and a
   * reconnect all restore the same plan.
   */
  const persistGeneratedPlan = async (plan: StructuredPlan, ownerKey: string): Promise<StructuredPlan> => {
    if (!body.workspaceId) {
      return plan;
    }

    try {
      const record = await savePlanRevision({
        ownerKey,
        workspaceId: body.workspaceId,
        planId: plan.id,
        title: plan.title,
        markdown: plan.markdown,
        originalPrompt: plan.originalPrompt,
        env,
      });

      return { ...plan, version: record.revision };
    } catch {
      // A persistence failure must not lose the plan the user is looking at.
      return plan;
    }
  };

  const resolveOwnerAndPersist = async (plan: StructuredPlan): Promise<StructuredPlan> => {
    const owner = await resolveWorkspaceOwner(request, env);

    if (owner instanceof Response) {
      return plan;
    }

    return persistGeneratedPlan(plan, owner.ownerKey);
  };

  if (wantsNdjson) {
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const emit = (payload: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
          } catch {
            /* stream closed */
          }
        };

        void (async () => {
          try {
            const outcome = await executePlanPipeline((evt) => emit({ type: 'progress', ...evt }));

            if (outcome.ok) {
              outcome.plan = await resolveOwnerAndPersist(outcome.plan);

              emit({ type: 'plan', plan: outcome.plan, source: outcome.source, modelUsed: outcome.modelUsed });
            } else {
              emit({ type: 'error', error: outcome.error, status: outcome.status, code: outcome.code });
            }
          } catch (err) {
            const classified = classifyError(err);
            emit({
              type: 'error',
              error: err instanceof Error ? err.message : 'خطا در تولید پلن اجرایی.',
              status: classified.code === 'timeout' ? 408 : 500,
              code: classified.code,
            });
          } finally {
            try {
              controller.close();
            } catch {
              /* ignore */
            }
          }
        })();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      },
    });
  }

  const outcome = await executePlanPipeline();

  if (outcome.ok) {
    const plan = await resolveOwnerAndPersist(outcome.plan);

    return Response.json({ plan, source: outcome.source, modelUsed: outcome.modelUsed });
  }

  return canonicalErrorResponse({ code: outcome.code, message: outcome.error, status: outcome.status });
}
