import type { LoaderFunctionArgs } from 'react-router';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { checkDomainForOnDemandTls } from '~/lib/.server/deployments/publish-manager';

/**
 * Caddy / ACME On-Demand TLS verification endpoint.
 * Reverse proxy calls `GET /api/internal/tls-check?domain=app.example.com` before issuing SSL.
 * Returns HTTP 200 if domain is an authorized published CodeArt deployment, HTTP 403 otherwise.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const url = new URL(request.url);
  const domain = url.searchParams.get('domain')?.trim() || '';

  if (!domain) {
    return new Response('Missing domain', { status: 400 });
  }

  const allowed = await checkDomainForOnDemandTls(domain, env);

  return new Response(allowed ? 'OK' : 'Forbidden', { status: allowed ? 200 : 403 });
}
