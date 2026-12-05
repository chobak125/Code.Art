import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator, getDockerRuntimeConfig } from '~/lib/.server/runtime/docker-orchestrator';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const execSchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
  command: z.string().min(1).max(400),
  args: z.array(z.string()).max(128).optional().default([]),
  cwd: z.string().max(400).optional(),
  env: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const config = getDockerRuntimeConfig(env);

  if (config.mode !== 'docker') {
    return Response.json({ error: true, message: 'موتور Docker در سرور فعال نیست.' }, { status: 400 });
  }

  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 128 * 1024 });
    const parsed = execSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'پارامترهای اجرای دستور نامعتبر است.' },
        { status: 400 },
      );
    }

    const { workspaceId, command, args, cwd, env: envVars } = parsed.data;

    const child = await dockerOrchestrator.spawnExecInContainer({
      ownerKey: owner.ownerKey,
      workspaceId,
      command,
      args,
      cwd,
      envVars,
      env,
    });

    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        let portRefreshTimer: ReturnType<typeof setTimeout> | undefined;

        const enqueueLine = (payload: Record<string, unknown>) => {
          if (closed) {
            return;
          }

          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
          } catch {
            closed = true;
          }
        };

        const schedulePortCheck = () => {
          if (portRefreshTimer) {
            return;
          }

          portRefreshTimer = setTimeout(() => {
            portRefreshTimer = undefined;
            void dockerOrchestrator.refreshPorts(owner.ownerKey, workspaceId, env).catch(() => undefined);
          }, 500);
        };

        child.stdout?.on('data', (chunk: Buffer) => {
          const text = Buffer.from(chunk).toString('utf8');
          enqueueLine({ type: 'stdout', data: text });

          if (/localhost:|127\.0\.0\.1:|listening|ready in/i.test(text)) {
            schedulePortCheck();
          }
        });

        child.stderr?.on('data', (chunk: Buffer) => {
          enqueueLine({ type: 'stderr', data: Buffer.from(chunk).toString('utf8') });
        });

        child.on('error', (err) => {
          enqueueLine({ type: 'stderr', data: err.message });
          enqueueLine({ type: 'exit', code: 1 });

          if (!closed) {
            closed = true;
            controller.close();
          }
        });

        child.on('close', (code) => {
          if (portRefreshTimer) {
            clearTimeout(portRefreshTimer);
          }

          void dockerOrchestrator.refreshPorts(owner.ownerKey, workspaceId, env).catch(() => undefined);
          enqueueLine({ type: 'exit', code: code ?? 0 });

          if (!closed) {
            closed = true;
            controller.close();
          }
        });

        request.signal.addEventListener(
          'abort',
          () => {
            if (portRefreshTimer) {
              clearTimeout(portRefreshTimer);
            }

            try {
              child.kill('SIGTERM');
            } catch {
              /* ignore */
            }
          },
          { once: true },
        );
      },
      cancel() {
        try {
          child.kill('SIGTERM');
        } catch {
          /* ignore */
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در اجرای دستور داخل کانتینر' },
      { status: 500 },
    );
  }
}
