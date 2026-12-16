import { getBillingMode } from '~/lib/.server/auth/platform-policy';
import { getSessionFromRequest } from '~/lib/.server/auth/session';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import { canonicalErrorResponse } from '~/lib/common/canonical-error';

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
    return canonicalErrorResponse({
      code: 'unauthorized',
      message: 'برای دسترسی به فضای اجرای پروژه، ابتدا وارد حساب کاربری خود شوید.',
      action: 'login',
    });
  }

  return {
    ownerKey: 'local-workspace',
    isAdmin: false,
  };
}
