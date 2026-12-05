import type { LoaderFunction } from 'react-router';
import { resolveEffectiveApiKeysForRequest } from '~/lib/.server/billing/request-guard';

export const loader: LoaderFunction = async ({ request, context }) => {
  /*
   * Export only keys supplied by this browser session when personal API keys are allowed.
   * Server environment keys belong to the deployment owner and must never be exposed.
   */
  const { apiKeys } = await resolveEffectiveApiKeysForRequest(request, context?.cloudflare?.env as any);

  return Response.json(apiKeys, {
    headers: { 'Cache-Control': 'no-store' },
  });
};
