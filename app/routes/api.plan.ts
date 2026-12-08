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

  const buildLlmPromptWithResearch = async () => {
    const webResearchContext =
      !isRevision && body.webSearchEnabled !== false
        ? await runPreBuildWebContext(body.prompt, env as Record<string, string | undefined> | undefined)
        : undefined;

    return isRevision
      ? buildPlanRevisionPrompt({
          currentPlan: body.currentPlan as StructuredPlan,
          revisionFeedback: body.prompt,
        })
      : buildPlanGenerationPrompt({
          userPrompt: body.prompt,
          conversationSummary: body.conversationSummary,
          webResearchContext,
        });
  };

  // 1. Codex CLI (Web / VPS) — Strong/Auto Codex model with full 180s budget for deep research + planning
  if (body.provider === 'CodexCLI') {
    const owner = await resolveWorkspaceOwner(request, env);

    if (owner instanceof Response) {
      return owner;
    }

    const status = await getServerCodexStatus(owner.ownerKey, env);

    if (!status.installed || !status.loggedIn) {
      return Response.json({ error: status.hintFa || 'اکانت Codex CLI متصل نیست.' }, { status: 401 });
    }

    const llmPrompt = await buildLlmPromptWithResearch();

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
      timeoutMs: 180_000,
      retries: 0,
    });

    const structured = rawText ? parseMarkdownPlanResponse(rawText, baseOriginalPrompt, prevVersion) : null;

    if (structured) {
      return Response.json({ plan: structured, source: 'codex', modelUsed: routed.model });
    }

    return Response.json(
      { error: 'پاسخ کامل پلن از مدل دریافت نشد (احتمالاً زمان تحلیل طولانی شد). لطفاً دوباره امتحان کنید.' },
      { status: 502 },
    );
  }

  // 2. User API Keys & Admin Site Credit Models (handled transparently by prepareGuardedLlmExecution)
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
      return guard;
    }

    try {
      const llmPrompt = await buildLlmPromptWithResearch();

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

      const structured = parseMarkdownPlanResponse(text, baseOriginalPrompt, prevVersion);

      if (structured) {
        return Response.json({ plan: structured, source: 'llm', modelUsed: routed.model });
      }
    } catch (error) {
      await guard.settle({ promptTokens: 0, completionTokens: 0, failed: true });

      return Response.json(
        { error: error instanceof Error ? error.message : 'خطا در ارتباط با مدل برای تولید پلن.' },
        { status: 502 },
      );
    }
  }

  return Response.json({ error: 'هیچ ارائه‌دهنده فعالی برای تولید پلن متصل نیست.' }, { status: 400 });
}
