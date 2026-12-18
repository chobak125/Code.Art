import { resolveProviderModelsForRouting } from './resolve-routing-models';
import { streamText } from './stream-text';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { getServerCodexStatus, runServerCodexQuickCompletion } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import type { CanonicalEventInput } from '~/lib/.server/orchestration/canonical-events';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { CANONICAL_ERROR_CODES, classifyError, type CanonicalErrorCode } from '~/lib/common/canonical-error';
import { LLMManager } from '~/lib/modules/llm/manager';
import { AUTO_MODEL_ID, routeTaskToModel, type ModelTaskKind } from '~/lib/modules/llm/model-router';

/**
 * The single model channel for plan work.
 *
 * Plan generation, plan revision and per-section revision all need the same
 * thing: resolve the user's provider once, reserve credits once, run one or
 * more completions, and settle the reservation with the **total** usage of all
 * of them. Without this module each route would re-implement the guard, the
 * routing and the stream draining, and a research agent making extra light
 * calls would silently bill nothing for them.
 *
 * Two rules are enforced here rather than at the call sites:
 *
 * 1. The credit guard is opened exactly once per request and settled exactly
 *    once, with the accumulated usage of every completion on the channel.
 * 2. Every completion reports its `finishReason`, because a plan that was cut
 *    off by the output cap used to be reported as "the answer was incomplete"
 *    with no way to tell truncation apart from a malformed answer.
 */

export interface PlanModelAccess {
  request: Request;
  env?: RuntimeEnv;
  provider?: string;
  model?: string;

  /** Rough prompt-size estimate used only for the credit reservation. */
  estimatedPromptChars?: number;
}

export interface PlanCompletionInput {
  prompt: string;
  taskKind?: ModelTaskKind;

  /**
   * Explicit output ceiling. When it is omitted the model's own documented
   * completion limit applies, which is what the long planning call needs — the
   * old hard-coded 4 000 token cap silently truncated plans and the route then
   * reported a vague "incomplete answer".
   */
  maxOutputTokens?: number;

  /** Codex CLI only — the wall-clock budget of one quick completion. */
  timeoutMs?: number;

  /** Called with the accumulated text after every delta so routes can stream progress. */
  onDelta?: (accumulatedText: string) => void;
  onCanonicalEvent?: (event: CanonicalEventInput) => void;
  onProgress?: (evt: {
    label: string;
    kind: 'thinking' | 'command' | 'info';
    status: 'in-progress' | 'complete';
    message: string;
    detail?: string;
  }) => void;
}

export type PlanCompletionFailure = {
  ok: false;
  status: number;
  error: string;
  code: CanonicalErrorCode;
};

export type PlanCompletion =
  | {
      ok: true;
      text: string;
      modelUsed: string;
      finishReason?: string;

      /** True when the model hit the output cap, so the text is provably partial. */
      truncated: boolean;
    }
  | PlanCompletionFailure;

export interface PlanModelChannel {
  source: 'codex' | 'llm';
  model: string;
  complete(input: PlanCompletionInput): Promise<PlanCompletion>;

  /** Fire-and-forget light completion used by the research agents. */
  completeText(input: PlanCompletionInput): Promise<string | null>;

  /** Settles the credit reservation with the accumulated usage. Idempotent. */
  settle(options?: { failed?: boolean }): Promise<void>;
}

type ChannelOutcome = { ok: true; channel: PlanModelChannel } | PlanCompletionFailure;

function failure(error: unknown, fallbackMessage: string): PlanCompletionFailure {
  const classified = classifyError(error);
  const message = error instanceof Error && error.message ? error.message : fallbackMessage;

  return {
    ok: false,
    status: classified.code === 'timeout' ? 408 : 502,
    error: message.slice(0, 500),
    code: classified.code,
  };
}

function isCanonicalErrorCode(value: unknown): value is CanonicalErrorCode {
  return typeof value === 'string' && (CANONICAL_ERROR_CODES as readonly string[]).includes(value);
}

/*
 * Codex CLI runs every completion as a fresh `codex exec` subprocess, so its
 * wall-clock budget has to absorb process cold-start plus a reasoning model's
 * thinking phase before any plan text is emitted. The API-oriented caps
 * (7.5s light / 120s plan) were far too tight for that: a strong model still
 * "thinking" at ~118s was killed mid-reasoning, produced no final Markdown, and
 * surfaced as the misleading "پاسخ کامل از مدل دریافت نشد". These are floors —
 * an explicit larger `timeoutMs` always wins, and a completion that finishes
 * early still returns immediately, so planning stays as fast as the model is.
 */
const CODEX_LIGHT_TIMEOUT_MS = 60_000;
const CODEX_PLAN_TIMEOUT_MS = 300_000;

async function openCodexChannel(access: PlanModelAccess, taskKind: ModelTaskKind): Promise<ChannelOutcome> {
  const owner = await resolveWorkspaceOwner(access.request, access.env);

  if (owner instanceof Response) {
    const body = (await owner
      .clone()
      .json()
      .catch(() => ({}))) as { message?: string; code?: unknown };

    return {
      ok: false,
      status: owner.status,
      error: body.message || 'برای تولید پلن ابتدا وارد حساب کاربری خود شوید.',
      code: isCanonicalErrorCode(body.code) ? body.code : 'unauthorized',
    };
  }

  const status = await getServerCodexStatus(owner.ownerKey, access.env);

  if (!status.installed || !status.loggedIn) {
    return {
      ok: false,
      status: 401,
      error: status.hintFa || 'اکانت Codex CLI متصل نیست.',
      code: 'provider_unavailable',
    };
  }

  const availableModels = status.models ?? [];
  const requestedModel = access.model === AUTO_MODEL_ID || !access.model ? 'codex-auto' : access.model;
  const primary = routeTaskToModel({ requestedModel, availableModels, taskKind });

  const complete: PlanModelChannel['complete'] = async (input) => {
    /*
     * Light work (research agents) must not reuse the strong planning model, and
     * an explicit per-call task kind keeps the router in charge of the choice.
     */
    const routed =
      input.taskKind && input.taskKind !== taskKind
        ? routeTaskToModel({ requestedModel: AUTO_MODEL_ID, availableModels, taskKind: input.taskKind })
        : primary;

    try {
      const isLightCall = input.taskKind === 'suggestions';

      const timeoutMs = Math.max(input.timeoutMs ?? 0, isLightCall ? CODEX_LIGHT_TIMEOUT_MS : CODEX_PLAN_TIMEOUT_MS);

      const text = await runServerCodexQuickCompletion({
        ownerKey: owner.ownerKey,
        prompt: input.prompt,
        model: routed.model,
        env: access.env,
        timeoutMs,
        retries: 0,
        onProgress: input.onProgress,
      });

      if (!text) {
        return {
          ok: false,
          status: 502,
          error: isLightCall
            ? 'پاسخ مدل برای این بخش کامل نشد.'
            : 'زمان تحلیل مدل طولانی شد و پلن کامل تولید نشد. دوباره تلاش کنید یا درخواست را کوچک‌تر/مدل سبک‌تر انتخاب کنید.',
          code: 'upstream_error',
        };
      }

      return { ok: true, text, modelUsed: routed.model, truncated: false };
    } catch (error) {
      return failure(error, 'خطا در ارتباط با Codex CLI برای تولید پلن.');
    }
  };

  return {
    ok: true,
    channel: {
      source: 'codex',
      model: primary.model,
      complete,
      async completeText(input) {
        const result = await complete(input);

        return result.ok ? result.text : null;
      },
      async settle() {
        /* Codex CLI bills outside the platform credit ledger. */
      },
    },
  };
}

async function openProviderChannel(access: PlanModelAccess, taskKind: ModelTaskKind): Promise<ChannelOutcome> {
  const provider = access.provider;

  if (!provider) {
    return {
      ok: false,
      status: 400,
      error: 'هیچ ارائه‌دهنده فعالی برای تولید پلن متصل نیست.',
      code: 'provider_unavailable',
    };
  }

  const manager = LLMManager.getInstance(access.env as any);
  const providerModels = await resolveProviderModelsForRouting(manager, provider, { serverEnv: access.env });

  const routed = routeTaskToModel({
    requestedModel: access.model || AUTO_MODEL_ID,
    availableModels: providerModels,
    taskKind,
  });

  const guard = await prepareGuardedLlmExecution({
    request: access.request,
    env: access.env as any,
    provider,
    model: routed.model,
    estimatedPromptChars: access.estimatedPromptChars ?? 4_000,
    maxSteps: 1,
  });

  if (guard instanceof Response) {
    const body = (await guard
      .clone()
      .json()
      .catch(() => ({}))) as {
      message?: string;
      code?: unknown;
    };

    return {
      ok: false,
      status: guard.status,
      error: body.message || 'خطا در بررسی دسترسی یا اعتبار.',
      code: isCanonicalErrorCode(body.code)
        ? body.code
        : guard.status === 402
          ? 'internal_error'
          : 'provider_unavailable',
    };
  }

  const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  let settled = false;

  const complete: PlanModelChannel['complete'] = async (input) => {
    /*
     * Research and decision calls are auxiliary: they must not pay for the
     * strong planning model, so an explicit light task kind re-routes them on
     * the same guarded channel instead of opening a second reservation.
     */
    const model =
      input.taskKind && input.taskKind !== taskKind
        ? routeTaskToModel({
            requestedModel: AUTO_MODEL_ID,
            availableModels: providerModels,
            taskKind: input.taskKind,
          }).model
        : routed.model;

    try {
      const result = await streamText({
        messages: [
          {
            role: 'user',
            parts: [
              {
                type: 'text',
                text: `[Model: ${model}]\n\n[Provider: ${provider}]\n\n${input.prompt}`,
              },
            ],
          },
        ],
        env: guard.serverEnv as any,
        apiKeys: guard.apiKeys,
        providerSettings: guard.providerSettings,
        options: input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {},
        onCanonicalEvent: input.onCanonicalEvent,
      });

      let text = '';

      for await (const part of result.fullStream) {
        if (part.type === 'text-delta' && typeof (part as any).text === 'string') {
          text += (part as any).text;
          input.onDelta?.(text);
        }
      }

      if (!text) {
        text = await result.text;
      }

      const partUsage = await Promise.resolve(result.usage).catch(() => undefined);
      const finishReason = await Promise.resolve(result.finishReason).catch(() => undefined);

      usage.promptTokens += partUsage?.inputTokens ?? 0;
      usage.completionTokens += partUsage?.outputTokens ?? 0;
      usage.totalTokens += partUsage?.totalTokens ?? (partUsage?.inputTokens ?? 0) + (partUsage?.outputTokens ?? 0);

      return {
        ok: true as const,
        text,
        modelUsed: model,
        finishReason,
        truncated: finishReason === 'length',
      };
    } catch (error) {
      return failure(error, 'خطا در ارتباط با مدل برای تولید پلن.');
    }
  };

  return {
    ok: true,
    channel: {
      source: 'llm',
      model: routed.model,
      complete,
      async completeText(input) {
        const result = await complete(input);

        return result.ok ? result.text : null;
      },
      async settle(options) {
        if (settled) {
          return;
        }

        settled = true;

        await guard
          .settle(
            options?.failed
              ? { promptTokens: 0, completionTokens: 0, failed: true }
              : {
                  promptTokens: usage.promptTokens,
                  completionTokens: usage.completionTokens,
                  totalTokens: usage.totalTokens,
                },
          )
          .catch(() => undefined);
      },
    },
  };
}

/**
 * Opens exactly one model channel for a plan request.
 *
 * The route calls this once, runs every completion it needs through the
 * returned channel, and settles it on every exit path.
 */
export async function openPlanModelChannel(
  access: PlanModelAccess,
  taskKind: ModelTaskKind = 'greenfield-build',
): Promise<ChannelOutcome> {
  if (access.provider === 'CodexCLI') {
    return openCodexChannel(access, taskKind);
  }

  return openProviderChannel(access, taskKind);
}
