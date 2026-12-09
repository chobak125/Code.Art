import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { auditPreviewUrl, PreviewAuditUnavailableError } from '~/lib/.server/runtime/preview-auditor';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const auditSchema = z.object({
  workspaceId: z.string().trim().min(1).max(80),
  port: z.number().int().min(1024).max(65535),
  path: z.string().max(200).optional().default('/'),
  rtlExpected: z.boolean().optional().default(false),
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

    const normalizedSubPath = parsed.data.path.startsWith('/') ? parsed.data.path : `/${parsed.data.path}`;
    const previewOrigin = process.env.CODEART_PREVIEW_ORIGIN?.trim().replace(/\/+$/, '');
    const auditSecret = env?.CODEART_PREVIEW_AUDIT_SECRET || process.env.CODEART_PREVIEW_AUDIT_SECRET;
    const reqUrl = new URL(request.url);

    if (!previewOrigin || new URL(previewOrigin).origin === reqUrl.origin) {
      throw new PreviewAuditUnavailableError('CODEART_PREVIEW_ORIGIN must be configured to a separate origin.');
    }

    if (!auditSecret) {
      throw new PreviewAuditUnavailableError('CODEART_PREVIEW_AUDIT_SECRET is required for isolated preview auditing.');
    }

    const targetPreviewUrl = `${previewOrigin}/preview/${encodeURIComponent(parsed.data.workspaceId)}/${parsed.data.port}${normalizedSubPath}`;

    const result = await auditPreviewUrl(targetPreviewUrl, {
      headers: {
        'x-codeart-preview-audit': auditSecret,
        'x-codeart-preview-owner': owner.ownerKey,
      },
      rtlExpected: parsed.data.rtlExpected,
    });

    return Response.json({ ok: true, audit: result });
  } catch (error) {
    if (error instanceof PreviewAuditUnavailableError) {
      return Response.json({ ok: false, state: 'unavailable', error: error.message }, { status: 503 });
    }

    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : 'Preview audit failed' },
      { status: 500 },
    );
  }
}
