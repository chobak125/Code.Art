import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { readWorkspaceFilesSnapshot } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator, getDockerRuntimeConfig } from '~/lib/.server/runtime/docker-orchestrator';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { getWorkspaceHostDir } from '~/lib/.server/runtime/workspace-paths';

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

  const body = (await readJsonBody(request, { maxBytes: 16 * 1024 }).catch(() => ({}))) as {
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
