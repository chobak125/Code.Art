import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { checkScopedRateLimit, rateLimitResponse } from '~/lib/.server/api/rate-limit';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { getServerCodexStatus, runServerCodexQuickCompletion } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { resolveProviderModelsForRouting } from '~/lib/.server/llm/resolve-routing-models';
import { streamText } from '~/lib/.server/llm/stream-text';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { canonicalErrorResponse, classifyError } from '~/lib/common/canonical-error';
import { LLMManager } from '~/lib/modules/llm/manager';
import { AUTO_MODEL_ID, routeTaskToModel } from '~/lib/modules/llm/model-router';
import {
  shouldAskDiscoveryQuestions,
  type DiscoveryOption,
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
  conversationSummary: z.string().max(12_000).optional(),
});

const NO_CLARIFICATION: DiscoveryPlan = {
  needsClarification: false,
  understanding: '',
  questions: [],
};

export function parseDynamicDiscoveryJson(raw: string): DiscoveryPlan | null {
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
      .slice(0, 1)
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
          .map((o): string | DiscoveryOption | null => {
            if (typeof o === 'string' && o.trim().length > 0) {
              return o.trim().slice(0, 100);
            }

            if (o && typeof o === 'object' && typeof (o as any).label === 'string' && (o as any).label.trim()) {
              const rawSwatches = Array.isArray((o as any).swatches)
                ? ((o as any).swatches as unknown[]).filter(
                    (c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c),
                  )
                : undefined;

              return {
                label: String((o as any).label)
                  .trim()
                  .slice(0, 100),
                description:
                  typeof (o as any).description === 'string'
                    ? String((o as any).description)
                        .trim()
                        .slice(0, 140)
                    : undefined,
                swatches: rawSwatches && rawSwatches.length > 0 ? rawSwatches.slice(0, 4) : undefined,
              };
            }

            return null;
          })
          .filter((o): o is string | DiscoveryOption => o !== null)
          .slice(0, 4),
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

export function buildClarifyLlmPrompt(userPrompt: string, conversationSummary?: string): string {
  return [
    'You are CodeArt Senior Product & Design Architect (operating like Lovable Plan Mode).',
    'Carefully analyze the user request (and any prior conversation context below) and decide whether there are genuine ambiguities or high-impact product, visual design, or architecture decisions that should be clarified before planning or building.',
    '',
    'CRITICAL RULES:',
    '- READ `<prior_conversation>` CAREFULLY FIRST! NEVER ask about anything already stated, researched, or decided in the prior conversation (for example, never ask "what kind of system is this?" if the prior conversation already established it is a salon booking system!).',
    '- If the prior conversation + current request already give enough clarity to produce a great plan/build, return `{ "needsClarification": false, "understanding": "", "questions": [] }`.',
    '- NEVER ask obvious questions about the app language or target country/region! Infer it automatically from the prompt language (if the prompt is in Persian, assume Persian UI / Jalali / Toman / Iran market by default unless the user mentions another market; if English, assume English).',
    '- Ask ONLY when one unresolved decision would materially change the requested product, workflow, data model, integration boundary, or irreversible architecture. Harmless visual or technical choices must be inferred using safe defaults.',
    '- If clarification is required, generate exactly ONE short, focused question for the highest-impact unresolved decision. Never ask a generic questionnaire and never force a design/palette question unless visual direction is itself the material ambiguity.',
    '- Use `multiSelect: true` when selecting multiple features/modules makes sense.',
    '- Write all text in natural Persian (unless the user wrote in English).',
    '- Return ONLY valid JSON matching:',
    '{ "needsClarification": true | false, "understanding": "1-2 sentence summary", "questions": [ { "id": "q1", "category": "product" | "audience" | "design" | "architecture", "question": "sharp domain-specific question", "multiSelect": false, "options": ["option text" | { "label": "Style Name", "description": "short vibe", "swatches": ["#111827", "#10b981", "#f8fafc"] }] } ] }',
    conversationSummary ? `\n<prior_conversation>\n${conversationSummary.trim()}\n</prior_conversation>` : '',
    `\n<user_request>\n${userPrompt.trim()}\n</user_request>`,
  ]
    .filter(Boolean)
    .join('\n');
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
      return canonicalErrorResponse({
        code: 'invalid_request',
        message: 'درخواست Clarify نامعتبر است.',
      });
    }

    body = parsed.data;
  } catch {
    return canonicalErrorResponse({
      code: 'invalid_request',
      message: 'خطا در خواندن درخواست Clarify.',
    });
  }

  if (!shouldAskDiscoveryQuestions(body.prompt, body.mode)) {
    /*
     * "No clarification is needed" is a legitimate success, not a failure.
     * It keeps the 200 status and the sentinel body so the client can carry
     * on without asking anything.
     */
    return Response.json({ ...NO_CLARIFICATION, source: 'context-synthesizer' });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  /*
   * Owner-scoped budget for the auxiliary engines.
   *
   * Clarify used to opt out of rate limiting entirely, so a caller could
   * trigger an unbounded number of provider round-trips through this route.
   */
  const scopedLimit = checkScopedRateLimit({
    endpoint: '/api/clarify',
    ownerKey: 'local-workspace',
    model: body.model,
  });

  if (!scopedLimit.allowed) {
    return rateLimitResponse(scopedLimit);
  }

  /*
   * A failure of the clarification engine must NOT be reported as
   * "no clarification needed".
   *
   * Before Phase 11 every error path returned the `NO_CLARIFICATION`
   * sentinel with a 200 status, so a timeout or a missing credential was
   * indistinguishable from a perfectly clear request. The client silently
   * proceeded to build without ever asking the clarifying question.
   *
   * The rule now is:
   *  - the engine produced a valid plan  → return it (200);
   *  - the engine produced no plan because nothing needs clarifying → return
   *    the sentinel (200);
   *  - the engine failed                → return the canonical error
   *    envelope with a retryable code and a non-2xx status.
   */
  let lastFailure: { code: string; message: string; status: number } | null = null;

  // 1. Dynamic AI analysis for Codex CLI (with generous 25s timeout so it never falls back prematurely)
  if (body.provider === 'CodexCLI') {
    try {
      const owner = await resolveWorkspaceOwner(request, env);

      if (owner instanceof Response) {
        return owner;
      }

      const status = await getServerCodexStatus(owner.ownerKey, env);

      if (status.installed && status.loggedIn) {
        const routed = routeTaskToModel({
          requestedModel: AUTO_MODEL_ID,
          availableModels: status.models ?? [],
          taskKind: 'suggestions',
        });
        const rawText = await runServerCodexQuickCompletion({
          ownerKey: owner.ownerKey,
          prompt: buildClarifyLlmPrompt(body.prompt, body.conversationSummary),
          model: routed.model,
          env,
          timeoutMs: 45_000,
        });

        const dynamicPlan = rawText ? parseDynamicDiscoveryJson(rawText) : null;

        if (dynamicPlan) {
          return Response.json({ ...dynamicPlan, source: 'codex-ai' });
        }

        lastFailure = {
          code: 'upstream_error',
          message: 'پاسخ معتبر از موتور Clarify دریافت نشد.',
          status: 502,
        };
      } else {
        lastFailure = {
          code: 'provider_unavailable',
          message: status.hintFa || 'اکانت Codex CLI متصل نیست.',
          status: 503,
        };
      }
    } catch (error) {
      const classified = classifyError(error);
      lastFailure = {
        code: classified.code,
        message: classified.message,
        status: classified.code === 'timeout' ? 408 : 502,
      };
    }

    if (lastFailure) {
      return canonicalErrorResponse({
        code: lastFailure.code as never,
        message: lastFailure.message,
        status: lastFailure.status,
        source: 'codex-ai',
      });
    }

    return Response.json({ ...NO_CLARIFICATION, source: 'codex-ai' });
  }

  // 2. Dynamic AI analysis for User API Keys & Admin Site Credit Models
  if (body.provider) {
    try {
      const manager = LLMManager.getInstance(env as any);
      const providerModels = await resolveProviderModelsForRouting(manager, body.provider, { serverEnv: env });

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

      if (guard instanceof Response) {
        const errBody = (await guard
          .clone()
          .json()
          .catch(() => ({}))) as { message?: string; code?: string };

        return canonicalErrorResponse({
          code: (errBody.code as never) ?? 'provider_unavailable',
          message: errBody.message || 'دسترسی یا اعتبار لازم برای اجرای Clarify در دسترس نیست.',
          status: guard.status,
          source: 'llm-ai',
        });
      }

      try {
        const result = await streamText({
          messages: [
            {
              role: 'user',
              parts: [
                {
                  type: 'text',
                  text: `[Model: ${routed.model}]\n\n[Provider: ${body.provider}]\n\n${buildClarifyLlmPrompt(body.prompt, body.conversationSummary)}`,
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
        const usage = await Promise.resolve(result.usage).catch(() => undefined);
        await guard.settle({
          promptTokens: usage?.inputTokens ?? 0,
          completionTokens: usage?.outputTokens ?? 0,
          totalTokens: usage?.totalTokens ?? 0,
        });

        const dynamicPlan = parseDynamicDiscoveryJson(text);

        if (dynamicPlan) {
          return Response.json({ ...dynamicPlan, source: 'llm-ai' });
        }

        return canonicalErrorResponse({
          code: 'upstream_error',
          message: 'پاسخ معتبر از موتور Clarify دریافت نشد.',
          status: 502,
          source: 'llm-ai',
        });
      } catch (err) {
        await guard.settle({ promptTokens: 0, completionTokens: 0, failed: true });
        throw err;
      }
    } catch (error) {
      const classified = classifyError(error);

      return canonicalErrorResponse({
        code: classified.code,
        message: classified.message,
        status: classified.code === 'timeout' ? 408 : 502,
        source: 'llm-ai',
      });
    }
  }

  /*
   * No provider was selected at all. This is a configuration problem, not a
   * "nothing to clarify" answer, so it must not be reported as the
   * `NO_CLARIFICATION` sentinel.
   */
  return canonicalErrorResponse({
    code: 'provider_unavailable',
    message: 'هیچ ارائه‌دهنده فعالی برای اجرای Clarify انتخاب نشده است.',
    status: 400,
    source: 'llm-ai',
  });
}
