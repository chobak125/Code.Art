import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { executeProjectSql } from '~/lib/.server/project-db/manager';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const querySchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
  sql: z.string().min(1).max(100_000),
});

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

    const result = await executeProjectSql(owner.ownerKey, parsed.data.workspaceId, parsed.data.sql, env);

    return Response.json({ ok: true, result });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'اجرای کوئری SQL ناموفق بود.' },
      { status: 400 },
    );
  }
}
