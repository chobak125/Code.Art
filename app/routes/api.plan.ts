import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { checkScopedRateLimit, rateLimitResponse } from '~/lib/.server/api/rate-limit';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { getServerCodexStatus, runServerCodexQuickCompletion } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { loadPlanWorkspaceContext } from '~/lib/.server/llm/plan-workspace-context';
import { resolveProviderModelsForRouting } from '~/lib/.server/llm/resolve-routing-models';
import { streamText } from '~/lib/.server/llm/stream-text';
import { runAiDrivenWebResearch } from '~/lib/.server/llm/unified-web-research';
import { summarizeReasoning } from '~/lib/.server/orchestration/canonical-events';
import { savePlanRevision } from '~/lib/.server/persistence/plan-repo';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { canonicalErrorResponse, classifyError, type CanonicalErrorCode } from '~/lib/common/canonical-error';
import { formatPlanWorkspaceContext, type PlanWorkspaceContext } from '~/lib/common/project-context';
import { LLMManager } from '~/lib/modules/llm/manager';
import { AUTO_MODEL_ID, routeTaskToModel } from '~/lib/modules/llm/model-router';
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

  const executePlanPipeline = async (
    emitProgress?: (evt: {
      label: string;
      kind: 'thinking' | 'command' | 'info';
      status: 'in-progress' | 'complete';
      message: string;
      detail?: string;
    }) => void,
  ): Promise<
    | { ok: true; plan: StructuredPlan; source: string; modelUsed: string }
    | { ok: false; status: number; error: string; code: CanonicalErrorCode }
  > => {
    const buildLlmPromptWithResearch = async (
      decideSearchWithAi?: (decisionPrompt: string) => Promise<string | null>,
      decisionTimeoutMs?: number,
    ) => {
      let webResearchContext: string | undefined;

      if (!isRevision && body.webSearchEnabled !== false && decideSearchWithAi) {
        webResearchContext = await runAiDrivenWebResearch({
          userPrompt: body.prompt,
          conversationSummary: body.conversationSummary,
          decideWithAi: decideSearchWithAi,
          decisionTimeoutMs,
          env: env as Record<string, string | undefined> | undefined,
          onSearchQuery: (query) => {
            emitProgress?.({
              label: `web-search-${query.slice(0, 24)}`,
              kind: 'info',
              status: 'complete',
              message: `جستجوی وب: ${query}`,
            });
          },
        });
      }

      const basePrompt = isRevision
        ? buildPlanRevisionPrompt({
            currentPlan: body.currentPlan as StructuredPlan,
            workspaceContext: formattedWorkspaceContext,
            revisionFeedback: body.prompt,
          })
        : buildPlanGenerationPrompt({
            userPrompt: body.prompt,
            conversationSummary: body.conversationSummary,
            webResearchContext,
            workspaceContext: formattedWorkspaceContext,
          });

      return `${basePrompt}\n\nIMPORTANT EXECUTION RULE: This route is read-only. Do NOT run shell commands and do NOT modify files. Use only the bounded workspace context supplied above, then directly output the complete Markdown implementation plan.`;
    };

    // 1. Codex CLI (Web / VPS)
    if (body.provider === 'CodexCLI') {
      const owner = await resolveWorkspaceOwner(request, env);

      if (owner instanceof Response) {
        return {
          ok: false,
          status: owner.status,
          error: 'برای تولید پلن ابتدا وارد حساب کاربری خود شوید.',
          code: 'unauthorized',
        };
      }

      const status = await getServerCodexStatus(owner.ownerKey, env);

      if (!status.installed || !status.loggedIn) {
        return {
          ok: false,
          status: 401,
          error: status.hintFa || 'اکانت Codex CLI متصل نیست.',
          code: 'provider_unavailable',
        };
      }

      const lightRouted = routeTaskToModel({
        requestedModel: AUTO_MODEL_ID,
        availableModels: status.models ?? [],
        taskKind: 'suggestions',
      });
      const llmPrompt = await buildLlmPromptWithResearch(
        (decisionPrompt) =>
          runServerCodexQuickCompletion({
            ownerKey: owner.ownerKey,
            prompt: decisionPrompt,
            model: lightRouted.model,
            env,
            timeoutMs: 7_500,
            retries: 0,
          }),
        8_000,
      );

      const routed = routeTaskToModel({
        requestedModel: body.model === AUTO_MODEL_ID || !body.model ? 'codex-auto' : body.model,
        availableModels: status.models ?? [],
        taskKind: 'greenfield-build',
      });

      const rawText = await runServerCodexQuickCompletion({
        ownerKey: owner.ownerKey,
        prompt: llmPrompt,
        model: routed.model,
        env,
        timeoutMs: 120_000,
        retries: 0,
        onProgress: emitProgress,
      });

      const structured = rawText ? parseMarkdownPlanResponse(rawText, baseOriginalPrompt, prevVersion) : null;

      if (structured) {
        return { ok: true, plan: structured, source: 'codex', modelUsed: routed.model };
      }

      return {
        ok: false,
        status: 502,
        error: 'پاسخ کامل پلن از مدل دریافت نشد (زمان تحلیل طولانی شد یا خروجی ناقص بود). لطفاً دوباره امتحان کنید.',
        code: 'upstream_error',
      };
    }

    // 2. User API Keys & Admin Site Credit Models
    if (body.provider) {
      const manager = LLMManager.getInstance(env as any);
      const providerModels = await resolveProviderModelsForRouting(manager, body.provider, { serverEnv: env });

      const routed = routeTaskToModel({
        requestedModel: body.model || AUTO_MODEL_ID,
        availableModels: providerModels,
        taskKind: 'greenfield-build',
      });

      const guard = await prepareGuardedLlmExecution({
        request,
        env: env as any,
        provider: body.provider,
        model: routed.model,
        estimatedPromptChars: body.prompt.length + 2_500,
        maxSteps: 1,
      });

      if (guard instanceof Response) {
        const errBody = (await guard
          .clone()
          .json()
          .catch(() => ({}))) as { message?: string; code?: CanonicalErrorCode };
        return {
          ok: false,
          status: guard.status,
          error: errBody.message || 'خطا در بررسی دسترسی یا اعتبار.',
          code: errBody.code ?? (guard.status === 402 ? 'internal_error' : 'provider_unavailable'),
        };
      }

      try {
        const lightRouted = routeTaskToModel({
          requestedModel: AUTO_MODEL_ID,
          availableModels: providerModels,
          taskKind: 'suggestions',
        });
        const llmPrompt = await buildLlmPromptWithResearch(async (decisionPrompt) => {
          const decisionRes = await streamText({
            messages: [
              {
                role: 'user',
                parts: [
                  {
                    type: 'text',
                    text: `[Model: ${lightRouted.model}]\n\n[Provider: ${body.provider}]\n\n${decisionPrompt}`,
                  },
                ],
              },
            ],
            env: guard.serverEnv as any,
            apiKeys: guard.apiKeys,
            providerSettings: guard.providerSettings,
            options: { maxOutputTokens: 120 },
          });

          return await decisionRes.text;
        });

        const result = await streamText({
          messages: [
            {
              role: 'user',
              parts: [
                {
                  type: 'text',
                  text: `[Model: ${routed.model}]\n\n[Provider: ${body.provider}]\n\n${llmPrompt}`,
                },
              ],
            },
          ],
          env: guard.serverEnv as any,
          apiKeys: guard.apiKeys,
          providerSettings: guard.providerSettings,
          options: { maxOutputTokens: 4_000 },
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
        });

        let text = '';
        let lastEmittedHeading = '';

        for await (const part of result.fullStream) {
          if (part.type === 'text-delta' && typeof (part as any).text === 'string') {
            text += (part as any).text;

            // Emit real Markdown section headings generated by the model itself
            const headingMatches = text.match(/^##\s+(.+)$/gm);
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
          }
        }

        if (!text) {
          text = await result.text;
        }

        const usage = await Promise.resolve(result.usage).catch(() => undefined);
        await guard.settle({
          promptTokens: usage?.inputTokens ?? 0,
          completionTokens: usage?.outputTokens ?? 0,
          totalTokens: usage?.totalTokens ?? 0,
        });

        const structured = parseMarkdownPlanResponse(text, baseOriginalPrompt, prevVersion);

        if (structured) {
          return { ok: true, plan: structured, source: 'llm', modelUsed: routed.model };
        }

        return {
          ok: false,
          status: 502,
          error: 'خروجی پلن کامل نبود. لطفاً دوباره امتحان کنید.',
          code: 'upstream_error',
        };
      } catch (error) {
        await guard.settle({ promptTokens: 0, completionTokens: 0, failed: true });

        const classified = classifyError(error);

        return {
          ok: false,
          status: classified.code === 'timeout' ? 408 : 502,
          error: error instanceof Error ? error.message : 'خطا در ارتباط با مدل برای تولید پلن.',
          code: classified.code,
        };
      }
    }

    return {
      ok: false,
      status: 400,
      error: 'هیچ ارائه‌دهنده فعالی برای تولید پلن متصل نیست.',
      code: 'provider_unavailable',
    };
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
              const owner = await resolveWorkspaceOwner(request, env);

              if (!(owner instanceof Response)) {
                outcome.plan = await persistGeneratedPlan(outcome.plan, owner.ownerKey);
              }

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
    const owner = await resolveWorkspaceOwner(request, env);

    if (!(owner instanceof Response)) {
      outcome.plan = await persistGeneratedPlan(outcome.plan, owner.ownerKey);
    }

    return Response.json({ plan: outcome.plan, source: outcome.source, modelUsed: outcome.modelUsed });
  }

  return canonicalErrorResponse({ code: outcome.code, message: outcome.error, status: outcome.status });
}
