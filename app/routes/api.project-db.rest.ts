import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { executeProjectRestOperation, getProjectDatabaseById } from '~/lib/.server/project-db/manager';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const restSchema = z.object({
  projectId: z.string().uuid().optional(),
  apiKey: z.string().min(8).max(128).optional(),
  table: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/),
  operation: z.enum(['select', 'insert', 'update', 'delete']),
  filters: z.record(z.string(), z.unknown()).optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const runtimeRequest = request.headers.get('x-codeart-runtime') === 'published-app';
  const owner = runtimeRequest ? null : await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 256 * 1024 });
    const parsed = restSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست REST نامعتبر است.' },
        { status: 400 },
      );
    }

    const projectId = parsed.data.projectId || request.headers.get('x-codeart-project-id') || '';
    const suppliedApiKey = parsed.data.apiKey || request.headers.get('x-codeart-project-key') || '';

    if (!projectId) {
      return Response.json({ error: true, message: 'شناسه پروژه الزامی است.' }, { status: 401 });
    }

    const project = await getProjectDatabaseById(projectId, env);

    if (!project || project.status !== 'active') {
      return Response.json({ error: true, message: 'پروژه دیتابیس یافت نشد.' }, { status: 404 });
    }

    if (!runtimeRequest && (!owner || project.ownerKey !== owner.ownerKey)) {
      return Response.json({ error: true, message: 'دسترسی به دیتابیس این پروژه مجاز نیست.' }, { status: 403 });
    }

    if (
      runtimeRequest &&
      request.headers.get('origin') &&
      request.headers.get('x-codeart-runtime-token') !== project.apiKey
    ) {
      return Response.json({ error: true, message: 'درخواست runtime معتبر نیست.' }, { status: 401 });
    }

    if (!runtimeRequest && suppliedApiKey && suppliedApiKey !== project.apiKey) {
      return Response.json({ error: true, message: 'کلید پروژه نامعتبر است.' }, { status: 403 });
    }

    const apiKey = project.apiKey;

    const result = await executeProjectRestOperation({
      projectId,
      apiKey,
      table: parsed.data.table,
      operation: parsed.data.operation,
      filters: parsed.data.filters,
      values: parsed.data.values,
      limit: parsed.data.limit,
      env,
    });

    return Response.json({ ok: true, ...result });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطای اجرای عملیات دیتابیس' },
      { status: 400 },
    );
  }
}
