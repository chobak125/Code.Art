import type { LoaderFunctionArgs } from 'react-router';
import { resolvePlatformPolicy } from '~/lib/.server/auth/platform-policy';
import { getSessionFromRequest } from '~/lib/.server/auth/session';
import { getUserWithActiveSubscription } from '~/lib/.server/auth/users';
import type { RuntimeEnv } from '~/lib/.server/db/client';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const session = await getSessionFromRequest(request, env);
  const policy = resolvePlatformPolicy(session, request, env);

  if (!session) {
    return Response.json({
      authenticated: false,
      user: null,
      subscription: null,
      policy,
    });
  }

  const details = await getUserWithActiveSubscription(session.user.id, env);

  return Response.json({
    authenticated: true,
    user: details?.user || session.user,
    subscription: details?.subscription || null,
    policy,
  });
}
