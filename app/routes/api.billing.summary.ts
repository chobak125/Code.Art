import type { LoaderFunctionArgs } from 'react-router';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import { getUserBillingSummary } from '~/lib/.server/billing/credits';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ ledger: [], usageLogs: [], orders: [] });
  }

  const session = await requireAuthenticatedUser(request, env);
  const summary = await getUserBillingSummary(session.user.id, env);

  return Response.json(summary);
}
