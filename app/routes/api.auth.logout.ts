import type { ActionFunctionArgs } from 'react-router';
import { buildClearSessionCookieHeader, revokeSessionFromRequest } from '~/lib/.server/auth/session';
import type { RuntimeEnv } from '~/lib/.server/db/client';

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  await revokeSessionFromRequest(request, env);

  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        'Set-Cookie': buildClearSessionCookieHeader(request),
      },
    },
  );
}
