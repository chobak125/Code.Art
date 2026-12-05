import type { LoaderFunctionArgs } from 'react-router';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator, getDockerRuntimeConfig } from '~/lib/.server/runtime/docker-orchestrator';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const config = getDockerRuntimeConfig(env);

  if (config.mode !== 'docker') {
    return Response.json({ error: true, message: 'موتور Docker در سرور فعال نیست.' }, { status: 400 });
  }

  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId') || 'default';
  const record = await dockerOrchestrator.ensureWorkspaceContainer(owner.ownerKey, workspaceId, env);

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const sendEvent = (payload: Record<string, unknown>) => {
        if (closed) {
          return;
        }

        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      sendEvent({
        type: 'ready',
        workspaceId: record.workspaceId,
        ports: record.ports,
        openPorts: record.openPorts,
      });

      const unsubscribe = dockerOrchestrator.subscribe(owner.ownerKey, workspaceId, (event) => {
        sendEvent(event);
      });

      const portTimer = setInterval(() => {
        void dockerOrchestrator.refreshPorts(owner.ownerKey, workspaceId, env).catch(() => undefined);
      }, 2500);

      const keepAliveTimer = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(': keepalive\n\n'));
          } catch {
            closed = true;
          }
        }
      }, 15_000);

      const cleanup = () => {
        if (closed) {
          return;
        }

        closed = true;
        clearInterval(portTimer);
        clearInterval(keepAliveTimer);
        unsubscribe();

        try {
          controller.close();
        } catch {
          /* ignore */
        }
      };

      request.signal.addEventListener('abort', cleanup, { once: true });
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
