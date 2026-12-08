import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { attachAndVerifyCustomDomain, getPublishBaseDomain } from '~/lib/.server/deployments/publish-manager';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const domainSchema = z.object({
  workspaceId: z.string().trim().min(1).max(80),
  customDomain: z.string().trim().min(3).max(253),
  verifyNow: z.boolean().optional().default(true),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 32 * 1024 });
    const parsed = domainSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: 'دامنه واردشده معتبر نیست.' }, { status: 400 });
    }

    const url = new URL(request.url);

    const result = await attachAndVerifyCustomDomain({
      ownerKey: owner.ownerKey,
      workspaceId: parsed.data.workspaceId,
      customDomain: parsed.data.customDomain,
      verifyNow: parsed.data.verifyNow,
      requestOrigin: url.origin,
      env,
    });

    return Response.json({
      ok: true,
      ...result,
      publishBaseDomain: getPublishBaseDomain(env),
    });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : 'خطا در اتصال دامنه اختصاصی.' },
      { status: 400 },
    );
  }
}
