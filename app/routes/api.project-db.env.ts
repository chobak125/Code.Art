import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { readWorkspaceEnvVars, writeWorkspaceEnvVars } from '~/lib/.server/runtime/project-db-provisioning';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

function isSensitiveEnvKey(key: string): boolean {
  return /secret|password|token|key|database_url|dsn/i.test(key);
}

/**
 * Phase 7 — the managed database credential is never readable.
 *
 * The workspace `.env` holds the runtime connection string and the runtime
 * token. Even with `reveal=1`, those managed keys are always masked: the
 * credential belongs to the server-side vault and to the isolated runtime, and
 * a browser must never be able to read it back.
 */
const MANAGED_PROTECTED_KEYS = new Set(['DATABASE_URL', 'CODEART_DB_PROJECT_TOKEN']);

function maskManagedValue(key: string, value: string, reveal: boolean): string {
  if (MANAGED_PROTECTED_KEYS.has(key)) {
    return '••••••••••••';
  }

  return reveal || !isSensitiveEnvKey(key) ? value : '••••••••••••';
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const workspaceId = sanitizeIdSegment(url.searchParams.get('workspaceId') || 'default', 'default');
  const reveal = url.searchParams.get('reveal') === '1';

  const vars = await readWorkspaceEnvVars(owner.ownerKey, workspaceId, env);

  const entries = Object.entries(vars).map(([key, value]) => ({
    key,
    value: maskManagedValue(key, value, reveal),
    sensitive: isSensitiveEnvKey(key) || MANAGED_PROTECTED_KEYS.has(key),
    managed: MANAGED_PROTECTED_KEYS.has(key),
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
    const projectId = sanitizeIdSegment(workspaceId, 'default');
    const current = await readWorkspaceEnvVars(owner.ownerKey, projectId, env);

    if (op === 'replace' && variables) {
      await writeWorkspaceEnvVars(owner.ownerKey, projectId, variables, env);
    } else if (op === 'delete' && key) {
      delete current[key];
      await writeWorkspaceEnvVars(owner.ownerKey, projectId, current, env);
    } else if (op === 'set' && key) {
      /*
       * The managed database credential is server-owned. A browser may not
       * overwrite it, otherwise it could redirect the runtime at a database
       * the owner does not control.
       */
      if (MANAGED_PROTECTED_KEYS.has(key)) {
        return Response.json(
          {
            error: true,
            code: 'database_managed_env_readonly',
            message: 'متغیرهای مدیریت‌شده دیتابیس فقط سمت سرور قابل تغییر هستند.',
          },
          { status: 403 },
        );
      }

      current[key] = value ?? '';
      await writeWorkspaceEnvVars(owner.ownerKey, projectId, current, env);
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
