import type { LoaderFunctionArgs } from 'react-router';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  listInstanceTables,
  readInstanceTableRows,
  resolveScopedInstance,
} from '~/lib/.server/runtime/project-db-tenant';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

/**
 * Phase 7 — table listing and preview for the isolated project database.
 *
 * The instance is resolved inside the caller's owner + project scope, so a
 * project can only ever read the schema of its own database.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const projectId = sanitizeIdSegment(url.searchParams.get('workspaceId') || 'default', 'default');
  const tableName = url.searchParams.get('table');
  const limit = Number(url.searchParams.get('limit') || 50);

  try {
    const db = await ensureDatabaseReady(env);
    const instance = await resolveScopedInstance({ ownerKey: owner.ownerKey, projectId, env, db });

    if (!instance) {
      return Response.json(
        { error: true, code: 'database_not_found', message: 'دیتابیس داخلی این پروژه راه‌اندازی نشده است.' },
        { status: 404 },
      );
    }

    if (tableName) {
      const preview = await readInstanceTableRows({ instance, tableName, limit, env, db });

      return Response.json({ table: tableName, ...preview });
    }

    const tables = await listInstanceTables({ instance, env, db });

    return Response.json({ tables });
  } catch (error) {
    const code = (error as { code?: string }).code;

    return Response.json(
      {
        error: true,
        code: code ?? 'database_tables_failed',
        message: error instanceof Error ? error.message : 'خطا در دریافت اطلاعات جداول',
      },
      { status: code === 'database_unavailable' ? 503 : 400 },
    );
  }
}
