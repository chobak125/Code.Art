import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const searchSchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
  query: z.string().min(1).max(500),
  path: z.string().max(400).optional(),
  maxResults: z.number().int().min(1).max(200).optional().default(50),
  caseSensitive: z.boolean().optional().default(false),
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
    const raw = await readJsonBody(request, { maxBytes: 32 * 1024 });
    const parsed = searchSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست جستجو نامعتبر است.' },
        { status: 400 },
      );
    }

    const matches = await dockerOrchestrator.searchWorkspace(
      owner.ownerKey,
      parsed.data.workspaceId,
      {
        query: parsed.data.query,
        path: parsed.data.path,
        maxResults: parsed.data.maxResults,
        caseSensitive: parsed.data.caseSensitive,
      },
      env,
    );

    return Response.json({ matches });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در جستجوی فایل‌های پروژه' },
      { status: 500 },
    );
  }
}
