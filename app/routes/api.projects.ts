import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  ChatRepoError,
  createUserProject,
  deleteUserProject,
  listUserProjects,
  updateUserProject,
} from '~/lib/.server/persistence/chats-repo';

const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'نام پروژه الزامی است').max(120),
  slug: z.string().trim().max(120).optional(),
  description: z.string().trim().max(500).optional(),
  activeChatId: z.string().max(128).optional(),
});

const patchProjectSchema = z.object({
  id: z.string().uuid('شناسه پروژه نامعتبر است'),
  name: z.string().trim().min(1, 'نام پروژه نمی‌تواند خالی باشد').max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ projects: [] });
  }

  const session = await requireAuthenticatedUser(request, env);
  const projects = await listUserProjects(session.user.id, env);

  return Response.json({ projects });
}

export async function action({ request, context }: ActionFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const session = await requireAuthenticatedUser(request, env);

  try {
    if (request.method === 'POST') {
      const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
      const parsed = createProjectSchema.safeParse(raw);

      if (!parsed.success) {
        return Response.json(
          { error: true, message: parsed.error.issues[0]?.message || 'اطلاعات پروژه نامعتبر است.' },
          { status: 400 },
        );
      }

      const project = await createUserProject(session.user.id, parsed.data, env);

      return Response.json({ project }, { status: 201 });
    }

    if (request.method === 'PATCH') {
      const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
      const parsed = patchProjectSchema.safeParse(raw);

      if (!parsed.success) {
        return Response.json(
          { error: true, message: parsed.error.issues[0]?.message || 'اطلاعات بروزرسانی پروژه نامعتبر است.' },
          { status: 400 },
        );
      }

      const project = await updateUserProject(
        session.user.id,
        parsed.data.id,
        { name: parsed.data.name, description: parsed.data.description },
        env,
      );

      return Response.json({ project }, { status: 200 });
    }

    if (request.method === 'DELETE') {
      const url = new URL(request.url);

      let projectId = url.searchParams.get('id');

      if (!projectId) {
        const raw = (await readJsonBody(request, { maxBytes: 4 * 1024 }).catch(() => ({}))) as { id?: string };
        projectId = raw.id ?? null;
      }

      if (!projectId) {
        return Response.json({ error: true, message: 'شناسه پروژه الزامی است.' }, { status: 400 });
      }

      await deleteUserProject(session.user.id, projectId, env);

      return Response.json({ ok: true });
    }

    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  } catch (error) {
    if (error instanceof ChatRepoError) {
      return Response.json({ error: true, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در مدیریت پروژه' },
      { status: 500 },
    );
  }
}
