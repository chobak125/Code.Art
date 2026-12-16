import {
  BillingError,
  type AuxiliaryUsageCall,
  type CreditReservation,
  reserveCreditsForRequest,
  settleCreditReservation,
} from './credits';
import { estimateReservationCredits } from './pricing';
import { getEffectiveServerEnvWithDbKeys } from './server-keys';
import { resolvePlatformPolicy } from '~/lib/.server/auth/platform-policy';
import { getSessionFromRequest } from '~/lib/.server/auth/session';
import { getActiveUserEntitlements, getUserWithActiveSubscription } from '~/lib/.server/auth/users';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import type { BilledMode } from '~/lib/.server/db/types';
import { ProjectQuotaExceededError, reserveInfrastructureQuota } from '~/lib/.server/runtime/project-db-quota';
import { getApiKeysFromCookie, getProviderSettingsFromCookie } from '~/lib/api/cookies';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('billing.guard');

export interface PreparedLlmExecution {
  apiKeys: Record<string, string>;
  providerSettings: Record<string, any>;
  serverEnv: Record<string, string>;
  canUsePersonalApiKeys: boolean;
  billedMode: BilledMode;
  userId?: string;
  userRole?: 'user' | 'admin';
  settle: (usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens?: number;
    failed?: boolean;
    runId?: string | null;
    auxiliaryCalls?: AuxiliaryUsageCall[];
    usageSource?: string;
  }) => Promise<number | undefined>;
}

export async function resolveEffectiveApiKeysForRequest(
  request: Request,
  env?: RuntimeEnv,
): Promise<{
  apiKeys: Record<string, string>;
  providerSettings: Record<string, any>;
  canUsePersonalApiKeys: boolean;
}> {
  const cookieHeader = request.headers.get('Cookie');
  const rawApiKeys = getApiKeysFromCookie(cookieHeader);
  const providerSettings = getProviderSettingsFromCookie(cookieHeader);

  const session = await getSessionFromRequest(request, env);
  const details = session ? await getUserWithActiveSubscription(session.user.id, env) : null;
  const entitlements = session ? await getActiveUserEntitlements(session.user.id, env) : undefined;

  const policy = resolvePlatformPolicy(session, request, env, {
    hasActiveSubscription: Boolean(details?.subscription),
    personalApi: entitlements?.personalApi,
    codex: entitlements?.codex,
  });

  return {
    apiKeys: policy.canUsePersonalApiKeys ? rawApiKeys : {},
    providerSettings,
    canUsePersonalApiKeys: policy.canUsePersonalApiKeys,
  };
}

export async function prepareGuardedLlmExecution(input: {
  request: Request;
  env?: RuntimeEnv;
  provider: string;
  model: string;
  chatId?: string | null;
  estimatedPromptChars?: number;
  maxSteps?: number;
  projectDatabase?: { isProvisioned?: boolean } | null;
}): Promise<PreparedLlmExecution | Response> {
  const cookieHeader = input.request.headers.get('Cookie');
  const rawApiKeys = getApiKeysFromCookie(cookieHeader);
  const providerSettings = getProviderSettingsFromCookie(cookieHeader);

  const session = await getSessionFromRequest(input.request, input.env);
  const details = session ? await getUserWithActiveSubscription(session.user.id, input.env) : null;
  const entitlements = session ? await getActiveUserEntitlements(session.user.id, input.env) : undefined;

  const policy = resolvePlatformPolicy(session, input.request, input.env, {
    hasActiveSubscription: Boolean(details?.subscription),
    personalApi: entitlements?.personalApi,
    codex: entitlements?.codex,
  });

  const effectiveApiKeys = policy.canUsePersonalApiKeys ? rawApiKeys : {};
  const serverEnv = await getEffectiveServerEnvWithDbKeys(input.env);

  if (!policy.billingEnforced) {
    return {
      apiKeys: effectiveApiKeys,
      providerSettings,
      serverEnv,
      canUsePersonalApiKeys: policy.canUsePersonalApiKeys,
      billedMode: 'open',
      settle: async () => undefined,
    };
  }

  if (!session) {
    return Response.json(
      {
        error: true,
        code: 'unauthorized',
        statusCode: 401,
        isRetryable: false,
        provider: input.provider || 'unknown',
        message: 'برای استفاده از دستیار هوش مصنوعی، ابتدا وارد حساب کاربری خود شوید یا ثبت‌نام کنید.',
      },
      { status: 401 },
    );
  }

  const hasPersonalKeyForProvider = Boolean(
    policy.canUsePersonalApiKeys && input.provider && rawApiKeys?.[input.provider]?.trim(),
  );

  let billedMode: BilledMode = 'credits';

  if (session.user.role === 'admin') {
    billedMode = 'admin_exempt';
  } else if (hasPersonalKeyForProvider) {
    billedMode = 'byok';
  }

  let reservation: CreditReservation;

  try {
    reservation = await reserveCreditsForRequest(
      {
        userId: session.user.id,
        estimatedCredits: estimateReservationCredits({
          provider: input.provider,
          model: input.model,
          estimatedPromptChars: input.estimatedPromptChars,
          maxSteps: input.maxSteps,
        }),
        billedMode,
        description: `رزرو اعتبار برای مدل ${input.model}`,
      },
      input.env,
    );
  } catch (error) {
    if (error instanceof BillingError) {
      return Response.json(
        {
          error: true,
          code: error.code,
          statusCode: error.status,
          isRetryable: false,
          provider: input.provider || 'unknown',
          message: error.message,
        },
        { status: error.status },
      );
    }

    throw error;
  }

  /*
   * Phase 7 — infrastructure quota.
   *
   * A request that runs against a provisioned project database consumes shared
   * server capacity, so it is metered per owner. The reservation is refused
   * (402) rather than silently downgraded when the owner's budget is spent.
   */
  if (input.projectDatabase?.isProvisioned) {
    try {
      await reserveInfrastructureQuota({ ownerKey: session.user.id, env: input.env });
    } catch (error) {
      if (error instanceof ProjectQuotaExceededError) {
        return Response.json(
          {
            error: true,
            code: error.code,
            statusCode: 402,
            isRetryable: false,
            provider: input.provider || 'unknown',
            message: error.message,
          },
          { status: 402 },
        );
      }

      throw error;
    }
  }

  let settled = false;

  const settle = async (usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens?: number;
    failed?: boolean;
    runId?: string | null;
    auxiliaryCalls?: AuxiliaryUsageCall[];
    usageSource?: string;
  }): Promise<number | undefined> => {
    if (settled) {
      return undefined;
    }

    settled = true;

    try {
      const result = await settleCreditReservation(
        {
          reservation,
          chatId: input.chatId ?? null,
          provider: input.provider,
          model: input.model,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          failed: usage.failed,
          runId: usage.runId,
          auxiliaryCalls: usage.auxiliaryCalls,
          usageSource: usage.usageSource,
        },
        input.env,
      );

      return result.balanceAfterSettle;
    } catch (error) {
      logger.error('Failed to settle credit reservation:', error);
      return undefined;
    }
  };

  return {
    apiKeys: effectiveApiKeys,
    providerSettings,
    serverEnv,
    canUsePersonalApiKeys: policy.canUsePersonalApiKeys,
    billedMode: reservation.billedMode,
    userId: session.user.id,
    userRole: session.user.role,
    settle,
  };
}
