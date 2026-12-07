import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { getServerCodexStatus, runServerCodexQuickCompletion } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { streamText } from '~/lib/.server/llm/stream-text';
import { runPreBuildWebContext } from '~/lib/.server/llm/unified-web-research';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { LLMManager } from '~/lib/modules/llm/manager';
import { AUTO_MODEL_ID, routeTaskToModel } from '~/lib/modules/llm/model-router';
import {
  buildPlanGenerationPrompt,
  parseStructuredPlanJson,
  type StructuredPlan,
} from '~/lib/orchestrator/plan-protocol';
import { withSecurity } from '~/lib/security';

const planRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(40_000),
  provider: z.string().max(120).optional(),
  model: z.string().max(120).optional(),
  conversationSummary: z.string().max(12_000).optional(),
  webSearchEnabled: z.boolean().optional().default(true),
});

/**
 * If the AI returned a real, rich plan in Markdown/prose instead of strict JSON,
 * preserve the AI's actual words verbatim inside an editable Plan View — NEVER replace with static boilerplate!
 */
function parseOrPreserveAiPlan(rawText: string, originalPrompt: string): StructuredPlan | null {
  const trimmed = rawText.trim();

  if (trimmed.length < 40) {
    return null;
  }

  const parsed = parseStructuredPlanJson(trimmed, originalPrompt);

  if (parsed) {
    return parsed;
  }

  return {
    id: `plan-${Date.now()}`,
    title: 'پلن اجرایی پیشنهادی هوش مصنوعی',
    summary: 'تولیدشده توسط هوش مصنوعی — می‌توانید متن زیر را مستقیماً ویرایش و سپس تأیید کنید.',
    originalPrompt,
    sections: [
      {
        id: 'ai-plan',
        title: 'جزئیات کامل پلن',
        content: trimmed.slice(0, 8_000),
      },
    ],
  };
}

export const action = withSecurity(planAction, {
  allowedMethods: ['POST'],
  rateLimit: false,
});

async function planAction({ request, context }: ActionFunctionArgs) {
  let body: z.infer<typeof planRequestSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 128 * 1024 });
    const parsed = planRequestSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: 'درخواست تولید پلن نامعتبر است.' }, { status: 400 });
    }

    body = parsed.data;
  } catch {
    return Response.json({ error: 'خطا در خواندن درخواست پلن.' }, { status: 400 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  const webResearchContext =
    body.webSearchEnabled !== false
      ? await runPreBuildWebContext(body.prompt, env as Record<string, string | undefined> | undefined)
      : undefined;

  const llmPrompt = buildPlanGenerationPrompt({
    userPrompt: body.prompt,
    conversationSummary: body.conversationSummary,
    webResearchContext,
  });

  // 1. Codex CLI (Web / VPS) — Strong/Auto Codex model, read-only sandbox
  if (body.provider === 'CodexCLI') {
    const owner = await resolveWorkspaceOwner(request, env);

    if (owner instanceof Response) {
      return owner;
    }

    const status = await getServerCodexStatus(owner.ownerKey, env);

    if (!status.installed || !status.loggedIn) {
      return Response.json({ error: status.hintFa || 'اکانت Codex CLI متصل نیست.' }, { status: 401 });
    }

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
      timeoutMs: 90_000,
    });

    const structured = rawText ? parseOrPreserveAiPlan(rawText, body.prompt) : null;

    if (structured) {
      return Response.json({ plan: structured, source: 'codex', modelUsed: routed.model });
    }

    return Response.json(
      { error: 'پاسخی از Codex CLI برای ساخت پلن دریافت نشد. لطفاً دوباره امتحان کنید.' },
      { status: 502 },
    );
  }

  // 2. API Providers OR Admin-configured Site Credit Models (handled transparently by prepareGuardedLlmExecution)
  if (body.provider) {
    const manager = LLMManager.getInstance(env as any);
    const providerModels = manager.getStaticModelList().filter((m) => m.provider === body.provider);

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
      estimatedPromptChars: llmPrompt.length,
      maxSteps: 1,
    });

    if (guard instanceof Response) {
      return guard;
    }

    try {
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
        options: { maxOutputTokens: 2_600 },
      });

      const text = await result.text;
      const structured = parseOrPreserveAiPlan(text, body.prompt);

      if (structured) {
        return Response.json({ plan: structured, source: 'llm', modelUsed: routed.model });
      }
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? error.message : 'خطا در ارتباط با مدل هوش مصنوعی برای ساخت پلن.' },
        { status: 502 },
      );
    }
  }

  return Response.json({ error: 'هیچ ارائه‌دهنده هوش مصنوعی فعالی برای تولید پلن متصل نیست.' }, { status: 400 });
}
