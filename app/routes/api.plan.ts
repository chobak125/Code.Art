import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { getServerCodexStatus, runServerCodexQuickCompletion } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { loadPlanWorkspaceContext } from '~/lib/.server/llm/plan-workspace-context';
import { resolveProviderModelsForRouting } from '~/lib/.server/llm/resolve-routing-models';
import { streamText } from '~/lib/.server/llm/stream-text';
import { runAiDrivenWebResearch } from '~/lib/.server/llm/unified-web-research';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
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

  let workspaceContext: PlanWorkspaceContext | undefined;

  if (body.workspaceId) {
    const owner = await resolveWorkspaceOwner(request, env);

    if (owner instanceof Response) {
      return owner;
    }

    workspaceContext = await loadPlanWorkspaceContext({
      ownerKey: owner.ownerKey,
      workspaceId: body.workspaceId,
      prompt: body.prompt,
      clientFallback: body.workspaceContext,
      env,
    });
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
    { ok: true; plan: StructuredPlan; source: string; modelUsed: string } | { ok: false; status: number; error: string }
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
        return { ok: false, status: owner.status, error: 'برای تولید پلن ابتدا وارد حساب کاربری خود شوید.' };
      }

      const status = await getServerCodexStatus(owner.ownerKey, env);

      if (!status.installed || !status.loggedIn) {
        return { ok: false, status: 401, error: status.hintFa || 'اکانت Codex CLI متصل نیست.' };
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
        });

        let text = '';
        let reasoningBuf = '';
        let lastEmittedHeading = '';
        let lastReasoningEmitAt = 0;

        for await (const part of result.fullStream) {
          if (part.type === 'reasoning-delta' && typeof (part as any).text === 'string') {
            reasoningBuf += (part as any).text;

            const now = Date.now();

            if (now - lastReasoningEmitAt >= 200) {
              const snippet = reasoningBuf.replace(/\s+/g, ' ').trim();

              if (snippet.length > 0) {
                lastReasoningEmitAt = now;
                emitProgress?.({
                  label: 'llm-reasoning',
                  kind: 'thinking',
                  status: 'in-progress',
                  message: snippet.length > 140 ? `${snippet.slice(0, 137)}...` : snippet,
                  detail: snippet,
                });
              }
            }
          } else if (part.type === 'text-delta' && typeof (part as any).text === 'string') {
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

        if (reasoningBuf.trim()) {
          const finalSnippet = reasoningBuf.replace(/\s+/g, ' ').trim();
          emitProgress?.({
            label: 'llm-reasoning',
            kind: 'thinking',
            status: 'complete',
            message: finalSnippet.length > 140 ? `${finalSnippet.slice(0, 137)}...` : finalSnippet,
            detail: finalSnippet,
          });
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
