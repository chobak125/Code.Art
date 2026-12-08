import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  ChatRepoError,
  deleteUserChat,
  duplicateUserChat,
  forkUserChat,
  getArchivedUserChatSnapshot,
  getUserChat,
  updateUserChatDescription,
  updateUserChatProject,
  updateUserChatSnapshot,
} from '~/lib/.server/persistence/chats-repo';

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const session = await requireAuthenticatedUser(request, env);
  const chatId = params.id;

  if (!chatId) {
    return Response.json({ error: true, message: 'شناسه گفتگو ارسال نشده است.' }, { status: 400 });
  }

  const chat = await getUserChat(session.user.id, chatId, env);

  if (!chat) {
    return Response.json({ error: true, message: 'گفتگو یافت نشد.' }, { status: 404 });
  }

  return Response.json({ chat });
}

export async function action({ request, params, context }: ActionFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const session = await requireAuthenticatedUser(request, env);
  const chatId = params.id;

  if (!chatId) {
    return Response.json({ error: true, message: 'شناسه گفتگو ارسال نشده است.' }, { status: 400 });
  }

  try {
    if (request.method === 'DELETE') {
      await deleteUserChat(session.user.id, chatId, env);

      return Response.json({ ok: true });
    }

    if (request.method === 'PATCH') {
      const body = (await readJsonBody(request, { maxBytes: 12 * 1024 * 1024 })) as {
        description?: string;
        snapshot?: Record<string, unknown>;
        projectId?: string | null;
      };

      if (typeof body.description === 'string') {
        await updateUserChatDescription(session.user.id, chatId, body.description, env);
      }

      if (body.snapshot && typeof body.snapshot === 'object') {
        await updateUserChatSnapshot(session.user.id, chatId, body.snapshot as any, env);
      }

      if (body.projectId !== undefined) {
        await updateUserChatProject(session.user.id, chatId, body.projectId, env);
      }

      return Response.json({ ok: true });
    }

    if (request.method === 'POST') {
      const body = (await readJsonBody(request, { maxBytes: 128 * 1024 })) as {
        action?: 'fork' | 'duplicate' | 'archived-snapshot';
        messageId?: string;
        messageIds?: string[];
      };

      if (body.action === 'archived-snapshot') {
        const ids = Array.isArray(body.messageIds)
          ? body.messageIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
          : [];

        const snapshot = await getArchivedUserChatSnapshot(session.user.id, chatId, ids, env);

        return Response.json({ snapshot: snapshot ?? null });
      }

      if (body.action === 'fork') {
        if (!body.messageId) {
          return Response.json({ error: true, message: 'شناسه پیام برای انشعاب الزامی است.' }, { status: 400 });
        }

        const result = await forkUserChat(session.user.id, chatId, body.messageId, env);

        return Response.json(result, { status: 201 });
      }

      if (body.action === 'duplicate') {
        const result = await duplicateUserChat(session.user.id, chatId, env);

        return Response.json(result, { status: 201 });
      }

      return Response.json({ error: true, message: 'عملیات نامعتبر است.' }, { status: 400 });
    }

    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  } catch (error) {
    if (error instanceof ChatRepoError) {
      return Response.json({ error: true, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در عملیات گفتگو' },
      { status: 500 },
    );
  }
}
