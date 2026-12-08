import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { auditPreviewUrl } from '~/lib/.server/runtime/preview-auditor';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const auditSchema = z.object({
  workspaceId: z.string().trim().min(1).max(80),
  port: z.number().int().min(1024).max(65535),
  path: z.string().max(200).optional().default('/'),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const parsed = auditSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: 'پارامترهای بررسی پیش‌نمایش نامعتبر است.' }, { status: 400 });
    }

    const reqUrl = new URL(request.url);
    const normalizedSubPath = parsed.data.path.startsWith('/') ? parsed.data.path : `/${parsed.data.path}`;
    const targetPreviewUrl = `${reqUrl.origin}/preview/${encodeURIComponent(parsed.data.workspaceId)}/${parsed.data.port}${normalizedSubPath}`;

    const forwardHeaders: Record<string, string> = {};
    const cookieHeader = request.headers.get('cookie');
    const authHeader = request.headers.get('authorization');

    if (cookieHeader) {
      forwardHeaders.Cookie = cookieHeader;
    }

    if (authHeader) {
      forwardHeaders.Authorization = authHeader;
    }

    const result = await auditPreviewUrl(targetPreviewUrl, { headers: forwardHeaders });

    return Response.json({ ok: true, audit: result });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : 'Preview audit failed' },
      { status: 500 },
    );
  }
}
