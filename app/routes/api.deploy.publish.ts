import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { PublishDatabaseError } from '~/lib/.server/deployments/publish-database';
import {
  getPublishBaseDomain,
  getWorkspaceDeployment,
  publishWorkspaceApp,
  rollbackWorkspaceApp,
  unpublishWorkspaceApp,
} from '~/lib/.server/deployments/publish-manager';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const publishSchema = z.object({
  workspaceId: z.string().trim().min(1).max(80),
  slug: z.string().trim().max(60).optional(),
  deployMode: z.enum(['static', 'fullstack']).optional(),
  filesSnapshot: z
    .array(
      z.object({
        relativePath: z.string().min(1).max(400),
        content: z.string().max(400_000),
      }),
    )
    .max(250)
    .optional(),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId')?.trim() || 'default';

  const deployment = await getWorkspaceDeployment({
    ownerKey: owner.ownerKey,
    workspaceId,
    requestOrigin: url.origin,
    env,
  });

  return Response.json({
    ok: true,
    deployment,
    publishBaseDomain: getPublishBaseDomain(env),
  });
}

export async function action({ request, context }: ActionFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);

  if (request.method === 'DELETE') {
    const workspaceId = url.searchParams.get('workspaceId')?.trim() || 'default';
    const removed = await unpublishWorkspaceApp({ ownerKey: owner.ownerKey, workspaceId, env });

    return Response.json({ ok: true, removed });
  }

  if (request.method === 'PATCH') {
    try {
      const workspaceId = url.searchParams.get('workspaceId')?.trim() || 'default';

      const deployment = await rollbackWorkspaceApp({
        ownerKey: owner.ownerKey,
        workspaceId,
        requestOrigin: url.origin,
        env,
      });

      return Response.json({ ok: true, deployment, publishBaseDomain: getPublishBaseDomain(env) });
    } catch (error) {
      return Response.json(
        { ok: false, error: error instanceof Error ? error.message : 'بازگردانی نسخه قبلی ناموفق بود.' },
        { status: 400 },
      );
    }
  }

  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 12 * 1024 * 1024 });
    const parsed = publishSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: 'اطلاعات انتشار نامعتبر است.' }, { status: 400 });
    }

    const deployment = await publishWorkspaceApp({
      ownerKey: owner.ownerKey,
      userId: owner.userId ?? null,
      workspaceId: parsed.data.workspaceId,
      requestedSlug: parsed.data.slug,
      filesSnapshot: parsed.data.filesSnapshot,
      deployMode: parsed.data.deployMode,
      requestOrigin: url.origin,
      env,
    });

    return Response.json({
      ok: true,
      deployment,
      publishBaseDomain: getPublishBaseDomain(env),
    });
  } catch (error) {
    const code = error instanceof PublishDatabaseError ? error.code : undefined;

    return Response.json(
      {
        ok: false,
        code,
        error: error instanceof Error ? error.message : 'انتشار پروژه با خطا مواجه شد.',
      },
      { status: code === 'database_unavailable' || code === 'database_migration_failed' ? 503 : 500 },
    );
  }
}
