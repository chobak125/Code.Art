import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { getServerCodexStatus, runServerCodexQuickCompletion } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { streamText } from '~/lib/.server/llm/stream-text';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { LLMManager } from '~/lib/modules/llm/manager';
import { AUTO_MODEL_ID, routeTaskToModel } from '~/lib/modules/llm/model-router';
import {
  shouldAskDiscoveryQuestions,
  type DiscoveryPlan,
  type DiscoveryQuestion,
} from '~/lib/orchestrator/smart-discovery';
import { withSecurity } from '~/lib/security';

export type { DiscoveryPlan, DiscoveryQuestion };

const clarifySchema = z.object({
  prompt: z.string().trim().min(1).max(20_000),
  provider: z.string().max(120).optional(),
  model: z.string().max(120).optional(),
  mode: z.enum(['build', 'plan', 'discuss']).optional().default('plan'),
});

const NO_CLARIFICATION: DiscoveryPlan = {
  needsClarification: false,
  understanding: '',
  questions: [],
};

function parseDynamicDiscoveryJson(raw: string): DiscoveryPlan | null {
  const match = raw.match(/\{[\s\S]*\}/);

  if (!match) {
    return null;
  }

  try {
    const parsed = JSON.parse(match[0]) as Partial<DiscoveryPlan>;

    if (parsed.needsClarification === false) {
      return NO_CLARIFICATION;
    }

    if (typeof parsed.understanding !== 'string' || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return null;
    }

    const questions: DiscoveryQuestion[] = parsed.questions
      .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length >= 2)
      .slice(0, 4)
      .map((q, idx) => ({
        id: String(q.id || `q-${idx + 1}`),
        category:
          q.category === 'product' ||
          q.category === 'audience' ||
          q.category === 'design' ||
          q.category === 'architecture'
            ? q.category
            : undefined,
        question: q.question.trim().slice(0, 180),
        options: q.options
          .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
          .slice(0, 4)
          .map((o) => o.trim().slice(0, 100)),
        multiSelect: Boolean(q.multiSelect),
        allowCustomText: true,
      }))
      .filter((q) => q.options.length >= 2);

    if (questions.length === 0) {
      return NO_CLARIFICATION;
    }

    return {
      needsClarification: true,
      understanding: parsed.understanding.trim().slice(0, 300),
      questions,
    };
  } catch {
    return null;
  }
}

function buildClarifyLlmPrompt(userPrompt: string): string {
  return [
    'You are a senior product & software architect (operating like Lovable Plan Mode).',
    'Carefully analyze the user request below and decide whether there are genuine ambiguities or high-impact product/design/architecture decisions that MUST be clarified before designing or building.',
    '- If the prompt is already crystal clear and specific, return `{ "needsClarification": false, "understanding": "", "questions": [] }`.',
    '- If there ARE genuine ambiguities, generate ONLY the 1 to 4 highest-impact questions tailored 100% specifically to THIS exact request (never generic template questions!).',
    '- Tailor each question and its clickable options directly to the domain, workflows, edge cases, design direction, or technical tradeoffs of this exact request. Use `multiSelect: true` when multiple choices make sense.',
    '- Write all text in natural Persian (unless the user wrote in English).',
    '- Return ONLY valid JSON matching:',
    '{ "needsClarification": true | false, "understanding": "1-2 sentence summary of the user goal", "questions": [ { "id": "q1", "category": "product" | "audience" | "design" | "architecture", "question": "sharp domain-specific question", "multiSelect": false, "options": ["tailored option 1", "tailored option 2", "tailored option 3"] } ] }',
    '',
    `<user_request>\n${userPrompt.trim()}\n</user_request>`,
  ].join('\n');
}

export const action = withSecurity(clarifyAction, {
  allowedMethods: ['POST'],
  rateLimit: false,
});

async function clarifyAction({ request, context }: ActionFunctionArgs) {
  let body: z.infer<typeof clarifySchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 64 * 1024 });
    const parsed = clarifySchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(NO_CLARIFICATION, { status: 400 });
    }

    body = parsed.data;
  } catch {
    return Response.json(NO_CLARIFICATION, { status: 200 });
  }

  if (!shouldAskDiscoveryQuestions(body.prompt, body.mode)) {
    return Response.json(NO_CLARIFICATION);
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  // 1. Dynamic AI analysis for Codex CLI (with generous 25s timeout so it never falls back prematurely)
  if (body.provider === 'CodexCLI') {
    try {
      const owner = await resolveWorkspaceOwner(request, env);

      if (!(owner instanceof Response)) {
        const status = await getServerCodexStatus(owner.ownerKey, env);

        if (status.installed && status.loggedIn) {
          const routed = routeTaskToModel({
            requestedModel: AUTO_MODEL_ID,
            availableModels: status.models ?? [],
            taskKind: 'suggestions',
          });
          const rawText = await runServerCodexQuickCompletion({
            ownerKey: owner.ownerKey,
            prompt: buildClarifyLlmPrompt(body.prompt),
            model: routed.model,
            env,
            timeoutMs: 45_000,
          });

          const dynamicPlan = rawText ? parseDynamicDiscoveryJson(rawText) : null;

          if (dynamicPlan) {
            return Response.json({ ...dynamicPlan, source: 'codex-ai' });
          }
        }
      }
    } catch {
      /* never show static canned questions on error — proceed directly */
    }

    return Response.json(NO_CLARIFICATION);
  }

  // 2. Dynamic AI analysis for User API Keys & Admin Site Credit Models
  if (body.provider) {
    try {
      const manager = LLMManager.getInstance(env as any);
      const providerModels = manager.getStaticModelList().filter((m) => m.provider === body.provider);

      const routed = routeTaskToModel({
        requestedModel: body.model || AUTO_MODEL_ID,
        availableModels: providerModels,
        taskKind: 'suggestions',
      });
      const guard = await prepareGuardedLlmExecution({
        request,
        env: env as any,
        provider: body.provider,
        model: routed.model,
        estimatedPromptChars: body.prompt.length + 700,
        maxSteps: 1,
      });

      if (!(guard instanceof Response)) {
        const result = await streamText({
          messages: [
            {
              role: 'user',
              parts: [
                {
                  type: 'text',
                  text: `[Model: ${routed.model}]\n\n[Provider: ${body.provider}]\n\n${buildClarifyLlmPrompt(body.prompt)}`,
                },
              ],
            },
          ],
          env: guard.serverEnv as any,
          apiKeys: guard.apiKeys,
          providerSettings: guard.providerSettings,
          options: { maxOutputTokens: 900 },
        });

        const text = await result.text;
        const dynamicPlan = parseDynamicDiscoveryJson(text);

        if (dynamicPlan) {
          return Response.json({ ...dynamicPlan, source: 'llm-ai' });
        }
      }
    } catch {
      /* never show static canned questions on error — proceed directly */
    }
  }

  return Response.json(NO_CLARIFICATION);
}
