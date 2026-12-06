import type { LoaderFunction } from 'react-router';
import { resolveEffectiveApiKeysForRequest } from '~/lib/.server/billing/request-guard';
import { getEffectiveServerEnvWithDbKeys } from '~/lib/.server/billing/server-keys';
import { LLMManager } from '~/lib/modules/llm/manager';

export const loader: LoaderFunction = async ({ context, request }) => {
  const url = new URL(request.url);
  const provider = url.searchParams.get('provider');

  if (!provider) {
    return Response.json({ isSet: false });
  }

  const effectiveEnv = await getEffectiveServerEnvWithDbKeys(context?.cloudflare?.env as any);
  const llmManager = LLMManager.getInstance(effectiveEnv);
  const providerInstance = llmManager.getProvider(provider);

  if (!providerInstance || !providerInstance.config.apiTokenKey) {
    return Response.json({ isSet: false });
  }

  const envVarName = providerInstance.config.apiTokenKey;

  // Resolve client-supplied keys only when personal API key mode is permitted for this client
  const { apiKeys } = await resolveEffectiveApiKeysForRequest(request, context?.cloudflare?.env as any);

  /*
   * Check API key in order of precedence:
   * 1. Client-side personal API keys (from cookies)
   * 2. Admin-configured database server keys / env vars
   * 3. LLMManager environment variables
   */
  const isSet = !!(apiKeys?.[provider] || effectiveEnv[envVarName] || llmManager.env[envVarName]);

  return Response.json({ isSet });
};
