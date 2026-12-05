import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { readWorkspaceEnvVars, writeWorkspaceEnvVars } from '~/lib/.server/project-db/manager';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

function isSensitiveEnvKey(key: string): boolean {
  return /secret|password|token|key|database_url|dsn/i.test(key);
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId') || 'default';
  const reveal = url.searchParams.get('reveal') === '1';

  const vars = await readWorkspaceEnvVars(owner.ownerKey, workspaceId, env);

  const entries = Object.entries(vars).map(([key, value]) => ({
    key,
    value: reveal || !isSensitiveEnvKey(key) ? value : '••••••••••••',
    sensitive: isSensitiveEnvKey(key),
  }));

  return Response.json({ entries });
}

const envUpdateSchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
  action: z.enum(['set', 'delete', 'replace']).default('set'),
  key: z
    .string()
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'نام متغیر باید با حرف یا _ شروع شود و فقط شامل حروف انگلیسی، عدد و _ باشد.')
    .max(128)
    .optional(),
  value: z.string().max(4096).optional(),
  variables: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string().max(4096)).optional(),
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
    const raw = await readJsonBody(request, { maxBytes: 64 * 1024 });
    const parsed = envUpdateSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'ساختار متغیر محیطی نامعتبر است.' },
        { status: 400 },
      );
    }

    const { workspaceId, action: op, key, value, variables } = parsed.data;
    const current = await readWorkspaceEnvVars(owner.ownerKey, workspaceId, env);

    if (op === 'replace' && variables) {
      await writeWorkspaceEnvVars(owner.ownerKey, workspaceId, variables, env);
    } else if (op === 'delete' && key) {
      delete current[key];
      await writeWorkspaceEnvVars(owner.ownerKey, workspaceId, current, env);
    } else if (op === 'set' && key) {
      current[key] = value ?? '';
      await writeWorkspaceEnvVars(owner.ownerKey, workspaceId, current, env);
    } else {
      return Response.json({ error: true, message: 'نام متغیر الزامی است.' }, { status: 400 });
    }

    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'ذخیره فایل env. ناموفق بود.' },
      { status: 500 },
    );
  }
}
