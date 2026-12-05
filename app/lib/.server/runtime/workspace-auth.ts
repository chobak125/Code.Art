import { getBillingMode } from '~/lib/.server/auth/platform-policy';
import { getSessionFromRequest } from '~/lib/.server/auth/session';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';

export interface WorkspaceOwnerContext {
  ownerKey: string;
  userId?: string;
  isAdmin: boolean;
}

export async function resolveWorkspaceOwner(
  request: Request,
  env?: RuntimeEnv,
): Promise<WorkspaceOwnerContext | Response> {
  const dbConfigured = isDatabaseConfigured(env);
  const session = await getSessionFromRequest(request, env);

  if (session) {
    return {
      ownerKey: session.user.id,
      userId: session.user.id,
      isAdmin: session.user.role === 'admin',
    };
  }

  if (dbConfigured && getBillingMode(env) === 'credits') {
    return Response.json(
      {
        error: true,
        code: 'unauthorized',
        message: 'برای دسترسی به فضای اجرای پروژه، ابتدا وارد حساب کاربری خود شوید.',
      },
      { status: 401 },
    );
  }

  return {
    ownerKey: 'local-workspace',
    isAdmin: false,
  };
}
