import type { LoaderFunctionArgs } from 'react-router';
import { resolvePlatformPolicy } from '~/lib/.server/auth/platform-policy';
import { getSessionFromRequest } from '~/lib/.server/auth/session';
import { getActiveUserEntitlements, getUserWithActiveSubscription } from '~/lib/.server/auth/users';
import type { RuntimeEnv } from '~/lib/.server/db/client';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const session = await getSessionFromRequest(request, env);

  if (!session) {
    const policy = resolvePlatformPolicy(null, request, env);
    return Response.json({
      authenticated: false,
      user: null,
      subscription: null,
      policy,
    });
  }

  const details = await getUserWithActiveSubscription(session.user.id, env);
  const entitlements = await getActiveUserEntitlements(session.user.id, env);

  const policy = resolvePlatformPolicy(session, request, env, {
    hasActiveSubscription: Boolean(details?.subscription),
    personalApi: entitlements.personalApi,
    codex: entitlements.codex,
  });

  return Response.json({
    authenticated: true,
    user: details?.user || session.user,
    subscription: details?.subscription || null,
    policy,
  });
}
