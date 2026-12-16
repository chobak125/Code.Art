import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import { resolveScopedInstance, executeInstanceSql } from '~/lib/.server/runtime/project-db-tenant';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

const querySchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
  sql: z.string().min(1).max(100_000),
});

/**
 * Phase 7 — raw SQL against the isolated project database.
 *
 * The instance is resolved **within the caller's owner + project scope**, so
 * the query runs against the caller's own tenant database or it does not run
 * at all.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 128 * 1024 });
    const parsed = querySchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'متن کوئری نامعتبر است.' },
        { status: 400 },
      );
    }

    const projectId = sanitizeIdSegment(parsed.data.workspaceId, 'default');
    const db = await ensureDatabaseReady(env);
    const instance = await resolveScopedInstance({ ownerKey: owner.ownerKey, projectId, env, db });

    if (!instance) {
      return Response.json(
        { error: true, code: 'database_not_found', message: 'دیتابیس داخلی این پروژه راه‌اندازی نشده است.' },
        { status: 404 },
      );
    }

    const result = await executeInstanceSql({ instance, sql: parsed.data.sql, env, db });

    return Response.json({ ok: true, result });
  } catch (error) {
    const code = (error as { code?: string }).code;

    return Response.json(
      {
        error: true,
        code: code ?? 'database_query_failed',
        message: error instanceof Error ? error.message : 'اجرای کوئری SQL ناموفق بود.',
      },
      { status: code === 'database_unavailable' ? 503 : 400 },
    );
  }
}
