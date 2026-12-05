import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  ChatRepoError,
  createUserChatWithNextId,
  listUserChats,
  saveUserChat,
} from '~/lib/.server/persistence/chats-repo';

const saveChatSchema = z.object({
  mode: z.enum(['create', 'upsert']).optional().default('upsert'),
  id: z.string().min(1).max(128).optional(),
  urlId: z.string().min(1).max(128).optional(),
  description: z.string().max(300).optional(),
  messages: z.array(z.any()),
  metadata: z.record(z.string(), z.unknown()).optional(),
  timestamp: z.string().optional(),
  ensureUrlId: z.boolean().optional(),
  projectId: z.string().uuid().nullable().optional(),
  snapshot: z.record(z.string(), z.unknown()).optional(),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ chats: [] });
  }

  const session = await requireAuthenticatedUser(request, env);
  const chats = await listUserChats(session.user.id, env);

  return Response.json({ chats });
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const session = await requireAuthenticatedUser(request, env);

  try {
    const raw = await readJsonBody(request, { maxBytes: 12 * 1024 * 1024 });
    const parsed = saveChatSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'اطلاعات گفتگو نامعتبر است.' },
        { status: 400 },
      );
    }

    const data = parsed.data;

    if (data.mode === 'create' || !data.id) {
      const created = await createUserChatWithNextId(
        {
          userId: session.user.id,
          messages: data.messages as any,
          urlId: data.urlId,
          description: data.description,
          metadata: data.metadata as any,
          ensureUrlId: data.ensureUrlId,
          projectId: data.projectId,
          snapshot: data.snapshot as any,
        },
        env,
      );

      return Response.json(created, { status: 201 });
    }

    const saved = await saveUserChat(
      {
        userId: session.user.id,
        id: data.id,
        urlId: data.urlId,
        description: data.description,
        messages: data.messages as any,
        metadata: data.metadata as any,
        timestamp: data.timestamp,
        projectId: data.projectId,
      },
      env,
    );

    return Response.json({ chat: saved, id: saved.id, urlId: saved.urlId }, { status: 200 });
  } catch (error) {
    if (error instanceof ChatRepoError) {
      return Response.json({ error: true, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در ذخیره گفتگو' },
      { status: 500 },
    );
  }
}
