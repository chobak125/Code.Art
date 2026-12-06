import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { createWebCodexStream, getServerCodexStatus } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const codexChatSchema = z.object({
  prompt: z.string().trim().min(1).max(100_000),
  model: z.string().trim().max(120).optional().default('codex-auto'),
  workspaceId: z.string().trim().min(1).max(80).optional().default('default'),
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

  const status = await getServerCodexStatus(owner.ownerKey, env);

  if (!status.installed) {
    return Response.json({ error: true, code: 'codex_not_installed', message: status.hintFa }, { status: 400 });
  }

  if (!status.loggedIn) {
    return Response.json({ error: true, code: 'codex_not_logged_in', message: status.hintFa }, { status: 401 });
  }

  let parsedBody: z.infer<typeof codexChatSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 256 * 1024 });
    const parsed = codexChatSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: true, message: 'متن پیام یا پارامترها نامعتبر است.' }, { status: 400 });
    }

    parsedBody = parsed.data;
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در خواندن درخواست' },
      { status: 400 },
    );
  }

  const stream = await createWebCodexStream({
    ownerKey: owner.ownerKey,
    workspaceId: parsedBody.workspaceId,
    prompt: parsedBody.prompt,
    model: parsedBody.model,
    env,
    signal: request.signal,
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}
