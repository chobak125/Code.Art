import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { getServerCodexStatus, runServerCodexQuickCompletion } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { resolveProviderModelsForRouting } from '~/lib/.server/llm/resolve-routing-models';
import { streamText } from '~/lib/.server/llm/stream-text';
import { runPreBuildWebContext } from '~/lib/.server/llm/unified-web-research';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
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
  rateLimit: false,
});

async function planAction({ request, context }: ActionFunctionArgs) {
  let body: z.infer<typeof planRequestSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 192 * 1024 });
    const parsed = planRequestSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: 'درخواست تولید پلن نامعتبر است.' }, { status: 400 });
    }

    body = parsed.data;
  } catch {
    return Response.json({ error: 'خطا در خواندن درخواست پلن.' }, { status: 400 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const isRevision = Boolean(body.currentPlan);
  const baseOriginalPrompt = body.currentPlan?.originalPrompt || body.prompt;
  const prevVersion = body.currentPlan?.version ?? 0;

  const wantsNdjson = (request.headers.get('accept') || '').includes('application/x-ndjson');

  const executePlanPipeline = async (
    emitProgress?: (evt: {
      label: string;
      kind: 'thinking' | 'command' | 'info';
      status: 'in-progress' | 'complete';
      message: string;
    }) => void,
  ): Promise<
    { ok: true; plan: StructuredPlan; source: string; modelUsed: string } | { ok: false; status: number; error: string }
  > => {
    const buildLlmPromptWithResearch = async () => {
      let webResearchContext: string | undefined;

      if (!isRevision && body.webSearchEnabled !== false) {
        emitProgress?.({
          label: 'plan-research',
          kind: 'thinking',
          status: 'in-progress',
          message: 'تحلیل درخواست و بررسی بنچ‌مارک‌ها و الگوهای تخصصی...',
        });
        webResearchContext = await runPreBuildWebContext(
          body.prompt,
          env as Record<string, string | undefined> | undefined,
        );
        emitProgress?.({
          label: 'plan-research',
          kind: 'thinking',
          status: 'complete',
          message: 'تحلیل اولیه و جمع‌آوری زمینه تخصصی تکمیل شد',
        });
      }

      const basePrompt = isRevision
        ? buildPlanRevisionPrompt({
            currentPlan: body.currentPlan as StructuredPlan,
            revisionFeedback: body.prompt,
          })
        : buildPlanGenerationPrompt({
            userPrompt: body.prompt,
            conversationSummary: body.conversationSummary,
            webResearchContext,
          });

      return `${basePrompt}\n\nIMPORTANT EXECUTION RULE: Do NOT run shell commands and do NOT inspect local workspace files. Directly output the complete, deep Markdown implementation plan right now.`;
    };

    // 1. Codex CLI (Web / VPS)
    if (body.provider === 'CodexCLI') {
      const owner = await resolveWorkspaceOwner(request, env);

      if (owner instanceof Response) {
        return { ok: false, status: owner.status, error: 'برای تولید پلن ابتدا وارد حساب کاربری خود شوید.' };
      }

      const status = await getServerCodexStatus(owner.ownerKey, env);

      if (!status.installed || !status.loggedIn) {
        return { ok: false, status: 401, error: status.hintFa || 'اکانت Codex CLI متصل نیست.' };
      }

      const llmPrompt = await buildLlmPromptWithResearch();

      const routed = routeTaskToModel({
        requestedModel: body.model === AUTO_MODEL_ID || !body.model ? 'codex-auto' : body.model,
        availableModels: status.models ?? [],
        taskKind: 'greenfield-build',
      });

      emitProgress?.({
        label: 'plan-architect',
        kind: 'thinking',
        status: 'in-progress',
        message: isRevision
          ? 'فکر کردن و بازبینی ساختار پلن بر اساس اصلاحات شما...'
          : 'فکر کردن و تدوین معماری کامل محصول، دیتابیس و نقشه اجرا...',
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

      emitProgress?.({
        label: 'plan-architect',
        kind: 'thinking',
        status: 'complete',
        message: 'تدوین سند پلن اجرایی به پایان رسید',
      });

      const structured = rawText ? parseMarkdownPlanResponse(rawText, baseOriginalPrompt, prevVersion) : null;

      if (structured) {
        return { ok: true, plan: structured, source: 'codex', modelUsed: routed.model };
      }

      return {
        ok: false,
        status: 502,
        error: 'پاسخ کامل پلن از مدل دریافت نشد (زمان تحلیل طولانی شد یا خروجی ناقص بود). لطفاً دوباره امتحان کنید.',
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
          .catch(() => ({}))) as { message?: string };
        return { ok: false, status: guard.status, error: errBody.message || 'خطا در بررسی دسترسی یا اعتبار.' };
      }

      try {
        const llmPrompt = await buildLlmPromptWithResearch();
        emitProgress?.({
          label: 'plan-architect',
          kind: 'thinking',
          status: 'in-progress',
          message: isRevision
            ? 'فکر کردن و بازبینی پلن اجرایی...'
            : 'فکر کردن و تدوین معماری کامل محصول، دیتابیس و نقشه اجرا...',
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
        });

        const text = await result.text;
        const usage = await Promise.resolve(result.usage).catch(() => undefined);
        await guard.settle({
          promptTokens: usage?.inputTokens ?? 0,
          completionTokens: usage?.outputTokens ?? 0,
          totalTokens: usage?.totalTokens ?? 0,
        });

        emitProgress?.({
          label: 'plan-architect',
          kind: 'thinking',
          status: 'complete',
          message: 'تدوین سند پلن اجرایی به پایان رسید',
        });

        const structured = parseMarkdownPlanResponse(text, baseOriginalPrompt, prevVersion);

        if (structured) {
          return { ok: true, plan: structured, source: 'llm', modelUsed: routed.model };
        }

        return { ok: false, status: 502, error: 'خروجی پلن کامل نبود. لطفاً دوباره امتحان کنید.' };
      } catch (error) {
        await guard.settle({ promptTokens: 0, completionTokens: 0, failed: true });

        return {
          ok: false,
          status: 502,
          error: error instanceof Error ? error.message : 'خطا در ارتباط با مدل برای تولید پلن.',
        };
      }
    }

    return { ok: false, status: 400, error: 'هیچ ارائه‌دهنده فعالی برای تولید پلن متصل نیست.' };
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
              emit({ type: 'plan', plan: outcome.plan, source: outcome.source, modelUsed: outcome.modelUsed });
            } else {
              emit({ type: 'error', error: outcome.error, status: outcome.status });
            }
          } catch (err) {
            emit({ type: 'error', error: err instanceof Error ? err.message : 'خطا در تولید پلن اجرایی.' });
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
    return Response.json({ plan: outcome.plan, source: outcome.source, modelUsed: outcome.modelUsed });
  }

  return Response.json({ error: outcome.error }, { status: outcome.status });
}
