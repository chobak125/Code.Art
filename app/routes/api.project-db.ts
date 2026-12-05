import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  deprovisionProjectDatabase,
  getProjectDatabase,
  provisionProjectDatabase,
  syncDatabaseEnvToWorkspace,
} from '~/lib/.server/project-db/manager';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

function toClientSummary(db: NonNullable<Awaited<ReturnType<typeof getProjectDatabase>>>, reveal = false) {
  return {
    id: db.id,
    workspaceId: db.workspaceId,
    dbName: db.dbName,
    dbUser: db.dbUser,
    apiKey: db.apiKey,
    status: db.status,
    maskedDsn: db.maskedDsn,
    ...(reveal ? { containerDsn: db.containerDsn } : {}),
    createdAt: db.createdAt,
    updatedAt: db.updatedAt,
  };
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  if (!isDatabaseConfigured(env)) {
    return Response.json({
      configured: false,
      database: null,
    });
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId') || 'default';
  const reveal = url.searchParams.get('reveal') === '1';

  try {
    const dbRecord = await getProjectDatabase(owner.ownerKey, workspaceId, env);

    return Response.json({
      configured: true,
      database: dbRecord ? toClientSummary(dbRecord, reveal) : null,
    });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در بررسی وضعیت دیتابیس پروژه' },
      { status: 500 },
    );
  }
}

const actionSchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
  action: z.enum(['provision', 'sync-env', 'deprovision']).default('provision'),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST' && request.method !== 'DELETE') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 }).catch(() => ({}));
    const parsed = actionSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست نامعتبر است.' },
        { status: 400 },
      );
    }

    const { workspaceId, action: op } = parsed.data;

    if (request.method === 'DELETE' || op === 'deprovision') {
      await deprovisionProjectDatabase(owner.ownerKey, workspaceId, env);
      return Response.json({ ok: true, database: null });
    }

    if (op === 'sync-env') {
      const existing = await getProjectDatabase(owner.ownerKey, workspaceId, env);

      if (!existing) {
        return Response.json(
          { error: true, message: 'دیتابیس داخلی برای این پروژه هنوز راه‌اندازی نشده است.' },
          { status: 404 },
        );
      }

      await syncDatabaseEnvToWorkspace(owner.ownerKey, workspaceId, existing, env);

      return Response.json({ ok: true, database: toClientSummary(existing, true) });
    }

    const record = await provisionProjectDatabase(owner.ownerKey, workspaceId, env);

    return Response.json({ ok: true, database: toClientSummary(record, true) });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در عملیات دیتابیس داخلی' },
      { status: 500 },
    );
  }
}
