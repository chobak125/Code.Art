import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import { ProjectDatabaseRegistry, type ProjectDatabaseInstance } from '~/lib/.server/runtime/project-db-registry';
import { executeInstanceRestOperation } from '~/lib/.server/runtime/project-db-tenant';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

const restSchema = z.object({
  projectId: z.string().uuid().optional(),
  workspaceId: z.string().min(1).max(80).optional(),
  table: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/),
  operation: z.enum(['select', 'insert', 'update', 'delete']),
  filters: z.record(z.string(), z.unknown()).optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

/**
 * Phase 7 — structured REST access to the isolated project database.
 *
 * Two callers are allowed, and only two:
 *
 * 1. **The signed-in owner**, addressed by `workspaceId` (or `projectId`).
 *    The instance is resolved inside the owner's scope, so a foreign instance
 *    id resolves to nothing.
 * 2. **The published runtime**, addressed by the instance id plus the runtime
 *    token. The token is compared against the stored hash in constant time; the
 *    plaintext token only ever exists inside the isolated runtime.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const isRuntimeRequest = request.headers.get('x-codeart-runtime') === 'published-app';
  const owner = isRuntimeRequest ? null : await resolveWorkspaceOwner(request, env);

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

    const db = await ensureDatabaseReady(env);
    const registry = new ProjectDatabaseRegistry(db, env);

    const instanceId = parsed.data.projectId || request.headers.get('x-codeart-project-id') || '';
    const workspaceId = sanitizeIdSegment(parsed.data.workspaceId || '', 'default');

    let instance: ProjectDatabaseInstance | null = null;

    if (isRuntimeRequest) {
      if (!instanceId) {
        return Response.json({ error: true, message: 'شناسه نمونه دیتابیس الزامی است.' }, { status: 401 });
      }

      const runtimeToken = request.headers.get('x-codeart-runtime-token') || '';

      if (!runtimeToken) {
        return Response.json({ error: true, message: 'توکن runtime الزامی است.' }, { status: 401 });
      }

      /*
       * The runtime is addressed by instance id alone, because it runs outside
       * the owner's session. It must present the runtime token, and the token
       * is verified against the stored hash before the instance is used.
       */
      const candidate = await registry.findByInstanceId(instanceId);

      if (!candidate) {
        return Response.json({ error: true, message: 'پروژه دیتابیس یافت نشد.' }, { status: 404 });
      }

      if (!(await registry.verifyRuntimeToken(candidate.id, runtimeToken))) {
        return Response.json({ error: true, message: 'درخواست runtime معتبر نیست.' }, { status: 401 });
      }

      instance = candidate;
    } else {
      if (!owner) {
        return Response.json({ error: true, message: 'دسترسی به دیتابیس این پروژه مجاز نیست.' }, { status: 403 });
      }

      instance = instanceId
        ? await registry.findScoped(owner.ownerKey, workspaceId, instanceId)
        : await registry.findByProject(owner.ownerKey, workspaceId);

      if (!instance) {
        return Response.json({ error: true, message: 'دیتابیس داخلی این پروژه راه‌اندازی نشده است.' }, { status: 404 });
      }
    }

    if (instance.status !== 'ready') {
      return Response.json(
        { error: true, code: 'database_unavailable', message: `دیتابیس داخلی پروژه در وضعیت ${instance.status} است.` },
        { status: 503 },
      );
    }

    const result = await executeInstanceRestOperation({
      instance,
      table: parsed.data.table,
      operation: parsed.data.operation,
      filters: parsed.data.filters,
      values: parsed.data.values,
      limit: parsed.data.limit,
      env,
      db,
    });

    return Response.json({ ok: true, ...result });
  } catch (error) {
    const code = (error as { code?: string }).code;

    return Response.json(
      {
        error: true,
        code: code ?? 'database_rest_failed',
        message: error instanceof Error ? error.message : 'خطای اجرای عملیات دیتابیس',
      },
      { status: code === 'database_unavailable' ? 503 : 400 },
    );
  }
}
