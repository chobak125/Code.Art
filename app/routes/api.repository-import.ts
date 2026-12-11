import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import {
  cleanupRepositoryWorkspace,
  importRepository,
  listRepositoryWorkspaces,
  readRepositoryImportManifest,
  rollbackRepositoryWorkspace,
} from '~/lib/.server/runtime/repository-import-service';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const fileSchema = z.object({
  relativePath: z.string().min(1).max(1_024),
  content: z.string(),
  encoding: z.enum(['utf8', 'base64']),
  size: z.number().int().nonnegative(),
});

const importSchema = z.object({
  workspaceId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  source: z.enum(['folder', 'zip', 'git']),
  sourceName: z.string().min(1).max(300),
  files: z.array(fileSchema).min(1).max(4_000),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId');

  if (!workspaceId) {
    return Response.json({ workspaces: await listRepositoryWorkspaces(owner.ownerKey, env) });
  }

  try {
    const manifest = await readRepositoryImportManifest(owner.ownerKey, workspaceId, env);
    return Response.json({ manifest });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'manifest نامعتبر است.' },
      { status: 400 },
    );
  }
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست.' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 550 * 1024 * 1024 });

    if (raw && typeof raw === 'object' && 'action' in raw) {
      const control = z
        .object({ action: z.enum(['rollback', 'cleanup']), workspaceId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/) })
        .safeParse(raw);

      if (!control.success) {
        return Response.json({ error: true, message: 'درخواست مدیریت workspace نامعتبر است.' }, { status: 400 });
      }

      if (control.data.action === 'cleanup') {
        await dockerOrchestrator
          .stopWorkspaceContainer(owner.ownerKey, control.data.workspaceId)
          .catch(() => undefined);
        await dockerOrchestrator
          .removeWorkspaceContainer(owner.ownerKey, control.data.workspaceId)
          .catch(() => undefined);
        await cleanupRepositoryWorkspace(owner.ownerKey, control.data.workspaceId, env);

        return Response.json({ ok: true, action: 'cleanup', workspaceId: control.data.workspaceId });
      }

      await dockerOrchestrator.stopWorkspaceContainer(owner.ownerKey, control.data.workspaceId).catch(() => undefined);

      const manifest = await rollbackRepositoryWorkspace(owner.ownerKey, control.data.workspaceId, env);
      await dockerOrchestrator
        .removeWorkspaceContainer(owner.ownerKey, control.data.workspaceId)
        .catch(() => undefined);

      return Response.json({ ok: true, action: 'rollback', manifest });
    }

    const parsed = importSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست import نامعتبر است.' },
        { status: 400 },
      );
    }

    const tracked = dockerOrchestrator.getTrackedWorkspace(owner.ownerKey, parsed.data.workspaceId);

    if (tracked) {
      await dockerOrchestrator.stopWorkspaceContainer(owner.ownerKey, parsed.data.workspaceId);
    }

    try {
      const result = await importRepository({ ...parsed.data, ownerKey: owner.ownerKey, env });

      if (tracked) {
        await dockerOrchestrator.removeWorkspaceContainer(owner.ownerKey, parsed.data.workspaceId);
      }

      return Response.json({ ok: true, ...result }, { status: result.replacedWorkspace ? 200 : 201 });
    } catch (error) {
      if (tracked) {
        await dockerOrchestrator
          .ensureWorkspaceContainer(owner.ownerKey, parsed.data.workspaceId, env)
          .catch(() => undefined);
      }

      throw error;
    }
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'import repository ناموفق بود.' },
      { status: 400 },
    );
  }
}
