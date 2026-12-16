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
import { withSecurity } from '~/lib/security';

export interface NextStepSuggestion {
  id: string;
  label: string;
  prompt: string;
  category: 'feature' | 'data' | 'ux' | 'database';
}

const suggestionsSchema = z.object({
  recentMessages: z
    .array(
      z.object({
        role: z.string().max(32),
        text: z.string().max(4_000),
      }),
    )
    .max(12),
  filePaths: z.array(z.string().max(300)).max(150).optional().default([]),
  internalDbActive: z.boolean().optional().default(false),
  model: z.string().max(120).optional(),
  provider: z.string().max(120).optional(),
});

export function buildFallbackContextSuggestions(input: {
  recentMessages: Array<{ role: string; text: string }>;
  filePaths: string[];
  internalDbActive: boolean;
}): NextStepSuggestion[] {
  const combinedText = input.recentMessages.map((m) => m.text).join('\n');

  const isCryptoOrFinance = /(?:سیگنال|ترید|رمزارز|صرافی|فیوچرز|اسپات|btc|eth|crypto|trading|signal)/i.test(
    combinedText,
  );

  const hasChart = input.filePaths.some((p) => /chart|graph/i.test(p));
  const suggestions: NextStepSuggestion[] = [];

  if (isCryptoOrFinance) {
    suggestions.push({
      id: 'live-market-feed',
      label: 'اتصال قیمت لحظه‌ای از API صرافی',
      prompt:
        'سرویس دریافت قیمت لحظه‌ای و تغییرات ۲۴ ساعته رمزارزها را به API عمومی صرافی متصل کن، نشانگر وضعیت اتصال زنده/کش نمایش بده و در صورت محدودیت شبکه از Fallback امن استفاده کن تا قیمت‌ها و درصد سود/ضرر سیگنال‌ها به‌صورت پویا به‌روز شوند.',
      category: 'data',
    });
    suggestions.push({
      id: 'risk-calculator',
      label: 'افزودن ماشین‌حساب مدیریت ریسک و حجم',
      prompt:
        'یک ماشین‌حساب حرفه‌ای مدیریت ریسک و حجم پوزیشن (Position Size & Risk/Reward Calculator) در پنل اضافه کن که با وارد کردن موجودی حساب، درصد ریسک، قیمت ورود، حد ضرر و اهرم فیوچرز، حجم دقیق معامله و نسبت ریسک به ریوارد را محاسبه کند.',
      category: 'feature',
    });
  } else {
    suggestions.push({
      id: 'advanced-filters',
      label: 'افزودن فیلتر پیشرفته، جستجو و خروجی CSV',
      prompt:
        'بخش فیلتر چندمعیاره، جستجوی آنی، مرتب‌سازی ستون‌ها و دکمه خروجی گرفتن از داده‌ها با فرمت CSV را به برنامه اضافه کن و وضعیت فیلترها را در رابط کاربری به‌صورت تمیز نمایش بده.',
      category: 'feature',
    });
  }

  if (!hasChart) {
    suggestions.push({
      id: 'interactive-analytics',
      label: 'افزودن نمودار تحلیلی تعاملی Recharts',
      prompt:
        'یک بخش تحلیل بصری با نمودارهای تعاملی Recharts (دارای Tooltip فارسی، انتخاب بازه زمانی و واکنش‌گرا در تم تاریک و روشن) به داشبورد اضافه کن.',
      category: 'ux',
    });
  }

  if (input.internalDbActive) {
    suggestions.push({
      id: 'persist-internal-db',
      label: 'ذخیره‌سازی دائمی در دیتابیس داخلی PostgreSQL',
      prompt:
        'داده‌ها و تنظیمات کاربر را به‌جای ذخیره موقت مرورگر به دیتابیس داخلی PostgreSQL متصل کن و عملیات افزودن، ویرایش، حذف و خواندن تاریخچه را با مدیریت کامل خطا پیاده‌سازی کن.',
      category: 'database',
    });
  } else {
    suggestions.push({
      id: 'watchlist-notifications',
      label: 'افزودن علاقه‌مندی‌ها، اعلان و تاریخچه ماندگار',
      prompt:
        'امکان نشان‌گذاری (Watchlist / Favorites)، ثبت تاریخچه فعالیت‌های کاربر و نمایش اعلان‌های هوشمند Toast را با ذخیره‌سازی ماندگار در localStorage اضافه کن تا با رفرش صفحه حفظ شوند.',
      category: 'ux',
    });
  }

  return suggestions.slice(0, 4);
}

function parseJsonSuggestions(raw: string): NextStepSuggestion[] {
  const match = raw.match(/\[[\s\S]*\]/);

  if (!match) {
    return [];
  }

  try {
    const parsed = JSON.parse(match[0]);

    if (!Array.isArray(parsed)) {
      return [];
    }

    const seen = new Set<string>();

    return parsed
      .filter((item) => item && typeof item.label === 'string' && typeof item.prompt === 'string')
      .map((item, idx) => ({
        id: String(item.id || `sugg-${idx + 1}`),
        label: item.label.trim().slice(0, 65),
        prompt: item.prompt.trim().slice(0, 600),
        category:
          item.category === 'data' || item.category === 'ux' || item.category === 'database'
            ? item.category
            : 'feature',
      }))
      .filter((item) => {
        const key = `${item.label.toLocaleLowerCase()}\n${item.prompt.toLocaleLowerCase()}`.replace(/\s+/g, ' ').trim();

        if (seen.has(key)) {
          return false;
        }

        seen.add(key);

        return true;
      })
      .slice(0, 4);
  } catch {
    return [];
  }
}

export const action = withSecurity(suggestionsAction, {
  allowedMethods: ['POST'],
});

async function suggestionsAction({ request, context }: ActionFunctionArgs) {
  let body: z.infer<typeof suggestionsSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 128 * 1024 });
    const parsed = suggestionsSchema.safeParse(raw);

    if (!parsed.success) {
      return canonicalErrorResponse({
        code: 'invalid_request',
        message: 'درخواست پیشنهاد بعدی نامعتبر است.',
      });
    }

    body = parsed.data;
  } catch {
    return canonicalErrorResponse({
      code: 'invalid_request',
      message: 'خطا در خواندن درخواست پیشنهاد بعدی.',
    });
  }

  const scopedLimit = checkScopedRateLimit({
    endpoint: '/api/suggestions',
    ownerKey: 'local-workspace',
    model: body.model,
  });

  if (!scopedLimit.allowed) {
    return rateLimitResponse(scopedLimit);
  }

  const fallback = buildFallbackContextSuggestions({
    recentMessages: body.recentMessages,
    filePaths: body.filePaths,
    internalDbActive: body.internalDbActive,
  });

  if (body.filePaths.length === 0) {
    return Response.json({ suggestions: [], source: 'empty-workspace' });
  }

  // If pure CodexCLI (zero API keys needed), run a fast read-only completion on the Light Codex model
  if (body.provider === 'CodexCLI') {
    try {
      const env = context.cloudflare?.env as RuntimeEnv | undefined;
      const owner = await resolveWorkspaceOwner(request, env);

      if (!(owner instanceof Response)) {
        const status = await getServerCodexStatus(owner.ownerKey, env);

        if (status.installed && status.loggedIn) {
          const routed = routeTaskToModel({
            requestedModel: AUTO_MODEL_ID,
            availableModels: status.models ?? [],
            taskKind: 'suggestions',
          });
          const transcriptSnippet = body.recentMessages
            .slice(-4)
            .map((m) => `${m.role}: ${m.text.slice(0, 450)}`)
            .join('\n');
          const codexPrompt = [
            'You are CodeArt Product Advisor (Lovable-style next-step suggestions).',
            'Generate 3 to 4 high-value, concrete, domain-specific next-step suggestions in natural Persian.',
            'Return ONLY a valid JSON array with objects: { "id": string, "label": "short chip <= 50 chars", "prompt": "detailed actionable Persian build prompt", "category": "feature" | "data" | "ux" | "database" }.',
            `Internal PostgreSQL DB active: ${body.internalDbActive ? 'yes' : 'no'}`,
            `Current files (${body.filePaths.length}): ${body.filePaths.slice(0, 40).join(', ')}`,
            `Recent conversation:\n${transcriptSnippet}`,
          ].join('\n\n');

          const text = await runServerCodexQuickCompletion({
            ownerKey: owner.ownerKey,
            prompt: codexPrompt,
            model: routed.model,
            env,
            timeoutMs: 7_000,
          });

          const parsedSuggestions = text ? parseJsonSuggestions(text) : [];

          if (parsedSuggestions.length > 0) {
            return Response.json({
              suggestions: parsedSuggestions,
              source: 'codex-light',
              modelUsed: routed.model,
            });
          }
        }
      }
    } catch {
      // Gracefully fall through to context-aware fallback
    }

    return Response.json({ suggestions: fallback, source: 'context-synthesizer' });
  }

  if (!body.provider) {
    return Response.json({ suggestions: fallback, source: 'context-synthesizer' });
  }

  try {
    const env = context.cloudflare?.env as Record<string, string | undefined> | undefined;
    const llmManager = LLMManager.getInstance(env as any);
    const providerModels = await resolveProviderModelsForRouting(llmManager, body.provider, { serverEnv: env });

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
      estimatedPromptChars: 1_500,
      maxSteps: 1,
    });

    if (guard instanceof Response) {
      const errBody = (await guard
        .clone()
        .json()
        .catch(() => ({}))) as { message?: string; code?: string };

      return canonicalErrorResponse({
        code: (errBody.code as never) ?? 'provider_unavailable',
        message: errBody.message || 'دسترسی یا اعتبار لازم برای تولید پیشنهاد در دسترس نیست.',
        status: guard.status,
        source: 'llm-ai',
      });
    }

    const transcriptSnippet = body.recentMessages
      .slice(-4)
      .map((m) => `${m.role}: ${m.text.slice(0, 450)}`)
      .join('\n');

    const promptText = [
      `[Model: ${routed.model}]`,
      `[Provider: ${body.provider}]`,
      'You are CodeArt Product Advisor (similar to Lovable next-step suggestions).',
      'Based on the user conversation, current workspace files, and active capabilities, generate 3 to 4 high-value, concrete, domain-specific next-step feature suggestions in natural Persian.',
      'Return ONLY a valid JSON array with objects: { "id": string, "label": "short chip title <= 50 chars", "prompt": "detailed actionable Persian build prompt ready to send", "category": "feature" | "data" | "ux" | "database" }.',
      `Internal PostgreSQL DB active: ${body.internalDbActive ? 'yes' : 'no'}`,
      `Current files (${body.filePaths.length}): ${body.filePaths.slice(0, 40).join(', ')}`,
      `Recent conversation:\n${transcriptSnippet}`,
    ].join('\n\n');

    try {
      const result = await streamText({
        messages: [{ role: 'user', parts: [{ type: 'text', text: promptText }] }],
        env: guard.serverEnv as any,
        apiKeys: guard.apiKeys,
        providerSettings: guard.providerSettings,
        options: { maxOutputTokens: 700 },
      });

      const text = await result.text;
      const usage = await Promise.resolve(result.usage).catch(() => undefined);
      await guard.settle({
        promptTokens: usage?.inputTokens ?? 0,
        completionTokens: usage?.outputTokens ?? 0,
        totalTokens: usage?.totalTokens ?? 0,
      });

      const parsedSuggestions = parseJsonSuggestions(text);

      return Response.json({
        suggestions: parsedSuggestions.length > 0 ? parsedSuggestions : fallback,
        source: parsedSuggestions.length > 0 ? 'llm-ai' : 'context-synthesizer',
        modelUsed: routed.model,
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
