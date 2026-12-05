import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const fsRequestSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('mkdir'),
    workspaceId: z.string().min(1).max(80).default('default'),
    path: z.string(),
    recursive: z.boolean().optional().default(true),
  }),
  z.object({
    op: z.literal('writeFile'),
    workspaceId: z.string().min(1).max(80).default('default'),
    path: z.string().min(1),
    content: z.string(),
    isBase64: z.boolean().optional().default(false),
  }),
  z.object({
    op: z.literal('readFile'),
    workspaceId: z.string().min(1).max(80).default('default'),
    path: z.string().min(1),
  }),
  z.object({
    op: z.literal('readdir'),
    workspaceId: z.string().min(1).max(80).default('default'),
    path: z.string().default(''),
  }),
  z.object({
    op: z.literal('rm'),
    workspaceId: z.string().min(1).max(80).default('default'),
    path: z.string().min(1),
    recursive: z.boolean().optional().default(false),
    force: z.boolean().optional().default(false),
  }),
]);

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
    const raw = await readJsonBody(request, { maxBytes: 25 * 1024 * 1024 });
    const parsed = fsRequestSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست فایل‌سیستم نامعتبر است.' },
        { status: 400 },
      );
    }

    const data = parsed.data;

    switch (data.op) {
      case 'mkdir': {
        await dockerOrchestrator.fsMkdir(owner.ownerKey, data.workspaceId, data.path, data.recursive, env);
        return Response.json({ ok: true });
      }
      case 'writeFile': {
        await dockerOrchestrator.fsWriteFile(
          owner.ownerKey,
          data.workspaceId,
          data.path,
          data.content,
          data.isBase64,
          env,
        );
        return Response.json({ ok: true });
      }
      case 'readFile': {
        const result = await dockerOrchestrator.fsReadFile(owner.ownerKey, data.workspaceId, data.path, env);
        return Response.json(result);
      }
      case 'readdir': {
        const entries = await dockerOrchestrator.fsReaddir(owner.ownerKey, data.workspaceId, data.path, env);
        return Response.json({ entries });
      }
      case 'rm': {
        await dockerOrchestrator.fsRm(
          owner.ownerKey,
          data.workspaceId,
          data.path,
          { recursive: data.recursive, force: data.force },
          env,
        );
        return Response.json({ ok: true });
      }
      default: {
        return Response.json({ error: true, message: 'عملیات فایل‌سیستم پشتیبانی نمی‌شود.' }, { status: 400 });
      }
    }
  } catch (error) {
    const err = error as { code?: string; message?: string };
    const status = err?.code === 'ENOENT' ? 404 : err?.message?.includes('خارج از محدوده') ? 403 : 500;

    return Response.json(
      { error: true, code: err?.code, message: err?.message || 'خطا در عملیات فایل‌سیستم' },
      { status },
    );
  }
}
