import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  completeServerCodexOAuthCallback,
  getServerCodexStatus,
  logoutServerCodex,
  startServerCodexOAuthLogin,
} from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const codexActionSchema = z.object({
  action: z.enum(['start_login', 'complete_callback', 'logout', 'status']).default('status'),
  callbackUrl: z.string().trim().max(2048).optional(),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const status = await getServerCodexStatus(owner.ownerKey, env);

  return Response.json(status);
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const parsed = codexActionSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: true, message: 'درخواست نامعتبر است.' }, { status: 400 });
    }

    if (parsed.data.action === 'start_login') {
      const status = await startServerCodexOAuthLogin(owner.ownerKey, env);
      return Response.json(status);
    }

    if (parsed.data.action === 'complete_callback') {
      if (!parsed.data.callbackUrl) {
        return Response.json({ error: true, message: 'آدرس Callback الزامی است.' }, { status: 400 });
      }

      const status = await completeServerCodexOAuthCallback(owner.ownerKey, parsed.data.callbackUrl, env);

      return Response.json(status);
    }

    if (parsed.data.action === 'logout') {
      const status = await logoutServerCodex(owner.ownerKey, env);
      return Response.json(status);
    }

    const status = await getServerCodexStatus(owner.ownerKey, env);

    return Response.json(status);
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در عملیات Codex CLI' },
      { status: 500 },
    );
  }
}
