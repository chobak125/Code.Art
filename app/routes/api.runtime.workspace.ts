import { promises as fs } from 'node:fs';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { readWorkspaceFilesSnapshot } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator, getDockerRuntimeConfig } from '~/lib/.server/runtime/docker-orchestrator';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import {
  pushWorkspaceContinuation,
  readWorkspaceContinuationSnapshot,
} from '~/lib/.server/runtime/workspace-continuation';
import { getWorkspaceHostDir } from '~/lib/.server/runtime/workspace-paths';

const continuationFileSchema = z.object({
  relativePath: z.string().min(1).max(500),
  content: z.string().max(800_000),
  isBinary: z.boolean(),
});
const continuationManifestSchema = z.object({
  version: z.literal(1),
  complete: z.boolean(),
  files: z.array(
    z.object({
      relativePath: z.string().min(1).max(500),
      revision: z.string().regex(/^[a-f0-9]{64}$/),
      size: z
        .number()
        .int()
        .min(0)
        .max(512 * 1024),
      isBinary: z.boolean(),
    }),
  ),
});
const continuationPushSchema = z.object({
  action: z.literal('continue-push'),
  workspaceId: z.string().min(1).max(80),
  baseManifest: continuationManifestSchema.nullable().optional(),
  localSnapshot: z.object({
    manifest: continuationManifestSchema,
    files: z.array(continuationFileSchema).max(250),
  }),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId') || 'default';
  const tracked = dockerOrchestrator.getTrackedWorkspace(owner.ownerKey, workspaceId);

  if (url.searchParams.get('snapshot') === '1') {
    const hostDir = getWorkspaceHostDir(owner.ownerKey, workspaceId, env);
    const files = await readWorkspaceFilesSnapshot(hostDir).catch(() => []);

    return Response.json({ workspace: tracked || null, files });
  }

  if (url.searchParams.get('continuation') === '1') {
    const hostDir = getWorkspaceHostDir(owner.ownerKey, workspaceId, env);
    const snapshot = await readWorkspaceContinuationSnapshot(hostDir);

    return Response.json({ workspace: tracked || null, snapshot });
  }

  return Response.json({ workspace: tracked || null });
}

export async function action({ request, context }: ActionFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const config = getDockerRuntimeConfig(env);

  if (config.mode !== 'docker') {
    return Response.json({ error: true, message: 'موتور Docker در تنظیمات فعلی سرور فعال نیست.' }, { status: 400 });
  }

  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const rawBody = await readJsonBody(request, { maxBytes: 5 * 1024 * 1024 }).catch(() => ({}));
  const continuationPush = continuationPushSchema.safeParse(rawBody);

  if (continuationPush.success) {
    const hostDir = getWorkspaceHostDir(owner.ownerKey, continuationPush.data.workspaceId, env);
    await fs.mkdir(hostDir, { recursive: true });

    try {
      const result = await pushWorkspaceContinuation({
        workspaceDir: hostDir,
        baseManifest: continuationPush.data.baseManifest,
        localSnapshot: continuationPush.data.localSnapshot,
        maxWorkspaceBytes: config.maxDiskMb * 1024 * 1024,
      });
      return Response.json({ ok: true, ...result });
    } catch (error) {
      const details = error as Error & { code?: string; conflicts?: unknown[] };

      if (details.code === 'WORKSPACE_CONFLICT') {
        return Response.json(
          { error: true, code: details.code, message: details.message, conflicts: details.conflicts ?? [] },
          { status: 409 },
        );
      }

      throw error;
    }
  }

  const body = rawBody as {
    workspaceId?: string;
    action?: 'ensure' | 'stop' | 'remove' | 'refresh-ports';
  };

  const workspaceId = body.workspaceId || 'default';

  try {
    if (request.method === 'DELETE' || body.action === 'remove') {
      await dockerOrchestrator.removeWorkspaceContainer(owner.ownerKey, workspaceId);

      return Response.json({ ok: true, state: 'uninitialized' });
    }

    if (body.action === 'stop') {
      await dockerOrchestrator.stopWorkspaceContainer(owner.ownerKey, workspaceId);

      return Response.json({ ok: true, state: 'stopped' });
    }

    if (body.action === 'refresh-ports') {
      const portInfo = await dockerOrchestrator.refreshPorts(owner.ownerKey, workspaceId, env);

      return Response.json({ ok: true, ...portInfo });
    }

    const record = await dockerOrchestrator.ensureWorkspaceContainer(owner.ownerKey, workspaceId, env);

    return Response.json({
      ok: true,
      workspace: {
        workspaceId: record.workspaceId,
        containerName: record.containerName,
        state: record.state,
        ports: record.ports,
        openPorts: record.openPorts,
      },
    });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در مدیریت کانتینر پروژه' },
      { status: 500 },
    );
  }
}
