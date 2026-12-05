import type { LoaderFunctionArgs } from 'react-router';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator, getDockerRuntimeConfig } from '~/lib/.server/runtime/docker-orchestrator';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const config = getDockerRuntimeConfig(env);
  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId') || 'default';

  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return Response.json({
      mode: config.mode,
      dockerAvailable: config.mode === 'docker' ? await dockerOrchestrator.isDockerDaemonAvailable() : false,
      workspaceId,
      state: 'uninitialized',
      ports: [],
      limits: {
        cpus: config.cpus,
        memory: config.memory,
        pids: config.pidsLimit,
        maxDiskMb: config.maxDiskMb,
      },
    });
  }

  const dockerAvailable = config.mode === 'docker' ? await dockerOrchestrator.isDockerDaemonAvailable() : false;
  const tracked = dockerOrchestrator.getTrackedWorkspace(owner.ownerKey, workspaceId);

  return Response.json({
    mode: config.mode,
    dockerAvailable,
    workspaceId: tracked?.workspaceId || workspaceId,
    containerName: tracked?.containerName,
    state: tracked?.state || 'uninitialized',
    ports: tracked?.ports || [],
    limits: {
      cpus: config.cpus,
      memory: config.memory,
      pids: config.pidsLimit,
      maxDiskMb: config.maxDiskMb,
    },
  });
}
