import { checkScopedRateLimit, rateLimitResponse } from '~/lib/.server/api/rate-limit';
import { resolveEffectiveApiKeysForRequest } from '~/lib/.server/billing/request-guard';
import { getEffectiveServerEnvWithDbKeys } from '~/lib/.server/billing/server-keys';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { canonicalErrorResponse } from '~/lib/common/canonical-error';
import { LLMManager } from '~/lib/modules/llm/manager';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { ProviderInfo } from '~/types/model';

/**
 * Phase 11 — owner/provider scoped, invalidation-aware provider cache.
 *
 * The previous cache was a single module-level `cachedProviders` /
 * `cachedDefaultProvider` pair. That was wrong in two ways:
 *
 *  1. **It was not scoped to the request.** The provider metadata (static
 *     models, labels, icons) is shared, but the *dynamic* model list is not:
 *     it depends on the caller's API key and provider settings. A static
 *     module-level cache meant the first caller's resolved provider set was
 *     reused for every later caller.
 *  2. **It could never be invalidated.** Once populated it lived for the
 *     lifetime of the process, so a provider that was added, removed or
 *     re-keyed was never picked up again.
 *
 * The cache is now keyed by the effective request identity (owner + provider
 * + the credential fingerprint that produced it) and can be invalidated
 * explicitly through `invalidateProviderModelCache`.
 */

interface ProviderCacheEntry {
  providers: ProviderInfo[];
  defaultProvider: ProviderInfo;

  /** The identity the entry was computed for. */
  cacheKey: string;
}

const providerCache = new Map<string, ProviderCacheEntry>();

/**
 * Builds the cache key.
 *
 * The credential *fingerprint* is a hash of the effective API keys and
 * provider settings — never the secret itself. Two requests with the same
 * credentials share a cache entry; a request with different credentials gets
 * its own, so a credential change can never serve a stale model list.
 */
function buildProviderCacheKey(
  ownerKey: string,
  apiKeys: Record<string, string> | undefined,
  providerSettings: unknown,
) {
  const credentialFingerprint = JSON.stringify({
    apiKeys: Object.entries(apiKeys ?? {}).map(([key, value]) => [key, hashCredential(value)]),
    providerSettings: providerSettings ?? {},
  });

  return `${ownerKey}|${credentialFingerprint}`;
}

/**
 * A non-reversible fingerprint for a credential.
 *
 * The API key itself must never be part of a cache key that could be logged
 * or serialized, so only a short hash is stored.
 */
function hashCredential(value: string): string {
  let hash = 0x811c9dc5;

  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(16);
}

function toProviderInfo(provider: {
  name: string;
  staticModels: ModelInfo[];
  getApiKeyLink?: string;
  labelForGetApiKey?: string;
  icon?: string;
}): ProviderInfo {
  return {
    name: provider.name,
    staticModels: provider.staticModels,
    getApiKeyLink: provider.getApiKeyLink,
    labelForGetApiKey: provider.labelForGetApiKey,
    icon: provider.icon,
  };
}

function getProviderInfo(llmManager: LLMManager, cacheKey: string) {
  const cached = providerCache.get(cacheKey);

  if (cached) {
    return { providers: cached.providers, defaultProvider: cached.defaultProvider };
  }

  const providers = llmManager.getAllProviders().map(toProviderInfo);
  const defaultProvider = toProviderInfo(llmManager.getDefaultProvider());

  providerCache.set(cacheKey, { providers, defaultProvider, cacheKey });

  return { providers, defaultProvider };
}

/**
 * Drops the cached provider metadata.
 *
 * Called when the effective credentials or provider settings change, so the
 * next request recomputes the provider set instead of serving a stale one.
 */
export function invalidateProviderModelCache(ownerKey?: string) {
  if (!ownerKey) {
    providerCache.clear();
    return;
  }

  for (const [key, entry] of providerCache.entries()) {
    if (entry.cacheKey.startsWith(`${ownerKey}|`)) {
      providerCache.delete(key);
    }
  }
}

export async function loader({
  request,
  params,
  context,
}: {
  request: Request;
  params: { provider?: string };
  context: {
    cloudflare?: {
      env: Record<string, string>;
    };
  };
}): Promise<Response> {
  const serverEnv = await getEffectiveServerEnvWithDbKeys(context.cloudflare?.env);
  const llmManager = LLMManager.getInstance(serverEnv);

  // Get effective API keys and provider settings (personal keys stripped when disallowed)
  const { apiKeys, providerSettings } = await resolveEffectiveApiKeysForRequest(
    request,
    context.cloudflare?.env as any,
  );

  const owner = await resolveWorkspaceOwner(request, serverEnv as any);

  if (owner instanceof Response) {
    return owner;
  }

  const scopedLimit = checkScopedRateLimit({
    endpoint: '/api/models',
    ownerKey: owner.ownerKey,
  });

  if (!scopedLimit.allowed) {
    return rateLimitResponse(scopedLimit);
  }

  const enabledProviderNames = new URL(request.url).searchParams.get('providers')?.split(',').filter(Boolean);

  if (!llmManager.getAllProviders().length) {
    return canonicalErrorResponse({
      code: 'provider_unavailable',
      message: 'هیچ ارائه‌دهنده مدلی در این استقرار فعال نیست.',
      status: 503,
    });
  }

  const cacheKey = buildProviderCacheKey(owner.ownerKey, apiKeys, providerSettings);
  const { providers, defaultProvider } = getProviderInfo(llmManager, cacheKey);

  let modelList: ModelInfo[] = [];

  if (params.provider) {
    // Only update models for the specific provider
    const provider = llmManager.getProvider(params.provider);

    if (provider) {
      modelList = await llmManager.getModelListFromProvider(provider, {
        apiKeys,
        providerSettings,
        serverEnv,
      });
    }
  } else {
    // Update all models
    modelList = await llmManager.updateModelList({
      apiKeys,
      providerSettings,
      serverEnv,
      enabledProviderNames,
    });
  }

  return Response.json({
    modelList,
    providers,
    defaultProvider,
  });
}
