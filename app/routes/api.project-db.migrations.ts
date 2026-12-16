import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  listAppliedProjectMigrations,
  listProjectMigrationFiles,
  rollbackProjectMigrations,
  runProjectMigrations,
  ProjectMigrationServiceError,
} from '~/lib/.server/runtime/project-db-migration-service';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

/**
 * Phase 7 — project migration control surface.
 *
 * The route only ever works inside the caller's own owner + project scope, and
 * it never returns a DSN, a password or a runtime token. A failed migration is
 * reported as a failure; the instance is put into `migration-failed` by the
 * runner and every later query against it fails closed.
 */

const requestSchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
});

function statusForError(code: string | undefined): number {
  switch (code) {
    case 'database_unavailable':
    case 'database_unavailable_error':
      return 503;
    case 'database_access_denied':
      return 403;
    case 'database_not_found':
      return 404;
    case 'database_destroyed':
      return 410;
    default:
      return 400;
  }
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const projectId = sanitizeIdSegment(url.searchParams.get('workspaceId') || 'default', 'default');

  try {
    const files = await listProjectMigrationFiles({ ownerKey: owner.ownerKey, projectId, env });

    return Response.json({ ok: true, files });
  } catch (error) {
    const code = (error as { code?: string }).code;

    return Response.json(
      {
        error: true,
        code: code ?? 'migration_list_failed',
        message: error instanceof Error ? error.message : 'خواندن لیست migrationها ناموفق بود.',
      },
      { status: statusForError(code) },
    );
  }
}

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
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 }).catch(() => ({}));
    const parsed = requestSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست نامعتبر است.' },
        { status: 400 },
      );
    }

    const operation = new URL(request.url).searchParams.get('operation') || 'run';
    const projectId = sanitizeIdSegment(parsed.data.workspaceId, 'default');
    const db = await ensureDatabaseReady(env);
    const scope = { ownerKey: owner.ownerKey, projectId, env, db };

    if (operation === 'list') {
      const [files, applied] = await Promise.all([
        listProjectMigrationFiles(scope),
        listAppliedProjectMigrations(scope),
      ]);

      return Response.json({ ok: true, files, applied });
    }

    if (operation === 'rollback') {
      const result = await rollbackProjectMigrations(scope);

      return Response.json({ ok: result.state === 'ready', result });
    }

    const result = await runProjectMigrations(scope);

    return Response.json({ ok: result.state === 'ready', result });
  } catch (error) {
    const code = error instanceof ProjectMigrationServiceError ? error.code : (error as { code?: string }).code;

    return Response.json(
      {
        error: true,
        code: code ?? 'migration_failed',
        message: error instanceof Error ? error.message : 'اجرای migrationها ناموفق بود.',
      },
      { status: statusForError(code) },
    );
  }
}
