import type { LoaderFunctionArgs } from 'react-router';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import { listProjectTables, readProjectTableRows } from '~/lib/.server/project-db/manager';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  if (!isDatabaseConfigured(env)) {
    return Response.json({ tables: [], rows: [], columns: [] });
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId') || 'default';
  const tableName = url.searchParams.get('table');
  const limit = Number(url.searchParams.get('limit') || 50);

  try {
    if (tableName) {
      const preview = await readProjectTableRows(owner.ownerKey, workspaceId, tableName, limit, env);
      return Response.json({ table: tableName, ...preview });
    }

    const tables = await listProjectTables(owner.ownerKey, workspaceId, env);

    return Response.json({ tables });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در دریافت اطلاعات جداول' },
      { status: 400 },
    );
  }
}
