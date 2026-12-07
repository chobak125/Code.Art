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
  buildSmartDiscoveryPlan,
  type DiscoveryPlan,
  type DiscoveryQuestion,
} from '~/lib/orchestrator/smart-discovery';
import { withSecurity } from '~/lib/security';

export type { DiscoveryPlan, DiscoveryQuestion };
export { buildSmartDiscoveryPlan };

const clarifySchema = z.object({
  prompt: z.string().trim().min(1).max(20_000),
  provider: z.string().max(120).optional(),
  model: z.string().max(120).optional(),
});

function parseDynamicDiscoveryJson(raw: string): DiscoveryPlan | null {
  const match = raw.match(/\{[\s\S]*\}/);

  if (!match) {
    return null;
  }

  try {
    const parsed = JSON.parse(match[0]) as Partial<DiscoveryPlan>;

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
        question: q.question.trim().slice(0, 160),
        options: q.options
          .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
          .slice(0, 4)
          .map((o) => o.trim().slice(0, 95)),
        multiSelect: Boolean(q.multiSelect),
        allowCustomText: true,
      }))
      .filter((q) => q.options.length >= 2);

    if (questions.length === 0) {
      return null;
    }

    return {
      needsClarification: true,
      understanding: parsed.understanding.trim().slice(0, 260),
      questions,
    };
  } catch {
    return null;
  }
}

function buildClarifyLlmPrompt(userPrompt: string): string {
  return [
    'You are CodeArt Senior Product Discovery Architect (Lovable-style interactive step-by-step discovery).',
    'Analyze the user prompt deeply and generate 3 to 4 sharp, domain-specific clarifying questions in natural Persian covering:',
    '1) Target audience / market / business rules',
    '2) Core user flows & must-have MVP features (multiSelect: true)',
    '3) Visual identity & UX style tailored to this exact domain',
    '4) Data persistence / backend / integrations on CodeArt Cloud (PostgreSQL + Node.js/TypeScript)',
    'NEVER ask generic filler questions. Tailor every single question and option specifically to the exact product the user described.',
    'Return ONLY valid JSON matching this schema:',
    '{ "needsClarification": true, "understanding": "1-2 sentence Persian summary of the user goal", "questions": [ { "id": "q1", "category": "audience" | "product" | "design" | "architecture", "question": "concise Persian question", "multiSelect": false, "options": ["option 1", "option 2", "option 3"] } ] }',
    '',
    `<user_request>\n${userPrompt.trim()}\n</user_request>`,
  ].join('\n');
}

export const action = withSecurity(clarifyAction, {
  allowedMethods: ['POST'],
});

async function clarifyAction({ request, context }: ActionFunctionArgs) {
  let body: z.infer<typeof clarifySchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 64 * 1024 });
    const parsed = clarifySchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ needsClarification: false, understanding: '', questions: [] }, { status: 400 });
    }

    body = parsed.data;
  } catch {
    return Response.json({ needsClarification: false, understanding: '', questions: [] }, { status: 200 });
  }

  const fallback = buildSmartDiscoveryPlan(body.prompt);

  if (!fallback.needsClarification) {
    return Response.json(fallback);
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  // 1. Dynamic LLM discovery for Codex CLI (using Light Codex model)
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
            timeoutMs: 8_500,
          });

          const dynamicPlan = rawText ? parseDynamicDiscoveryJson(rawText) : null;

          if (dynamicPlan) {
            return Response.json({ ...dynamicPlan, source: 'codex-light' });
          }
        }
      }
    } catch {
      /* fallback cleanly */
    }

    return Response.json({ ...fallback, source: 'fallback' });
  }

  // 2. Dynamic LLM discovery for any API provider (using Light API model)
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
        estimatedPromptChars: body.prompt.length + 600,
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
          options: { maxOutputTokens: 700 },
        });

        const text = await result.text;
        const dynamicPlan = parseDynamicDiscoveryJson(text);

        if (dynamicPlan) {
          return Response.json({ ...dynamicPlan, source: 'llm-light' });
        }
      }
    } catch {
      /* fallback cleanly */
    }
  }

  return Response.json({ ...fallback, source: 'fallback' });
}
