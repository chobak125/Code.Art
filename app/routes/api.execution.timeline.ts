import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  getUserExecutionTimeline,
  listUserExecutionTimelines,
  saveUserExecutionTimeline,
  TimelineRepoError,
} from '~/lib/.server/persistence/timeline-repo';

const entrySchema = z.object({
  id: z.string().min(1).max(200),
  kind: z.string().min(1).max(40),
  status: z.enum(['in-progress', 'complete']),
  startedAt: z.number().int().nonnegative(),
  completedAt: z.number().int().nonnegative().optional(),
  durationSec: z.number().int().nonnegative().optional(),
  title: z.string().min(1).max(2000),
  detail: z.string().max(20_000).optional(),
  filePath: z.string().max(500).optional(),
  command: z.string().max(2000).optional(),
  addedLines: z.number().int().optional(),
  removedLines: z.number().int().optional(),
  diffPreview: z.string().max(40_000).optional(),
});

const saveSchema = z.object({
  action: z.literal('save'),
  runId: z.string().min(1).max(128),
  messageId: z.string().max(200).default(''),
  engine: z.string().min(1).max(40).default('api'),
  workspaceId: z.string().min(1).max(120).default('default'),
  entries: z.array(entrySchema).max(200),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const session = await requireAuthenticatedUser(request, env);
  const url = new URL(request.url);
  const runId = url.searchParams.get('runId')?.trim();

  if (runId) {
    const timeline = await getUserExecutionTimeline(session.user.id, runId, env);

    if (!timeline) {
      return Response.json({ error: true, message: 'تایم‌لاین یافت نشد.' }, { status: 404 });
    }

    return Response.json({ timeline }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const timelines = await listUserExecutionTimelines(session.user.id, 20, env);

  return Response.json({ timelines }, { headers: { 'Cache-Control': 'no-store' } });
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
    const raw = await readJsonBody(request, { maxBytes: 1024 * 1024 });
    const parsed = saveSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'ساختار تایم‌لاین نامعتبر است.' },
        { status: 400 },
      );
    }

    const data = parsed.data;

    await saveUserExecutionTimeline(
      session.user.id,
      {
        runId: data.runId,
        messageId: data.messageId,
        engine: data.engine,
        workspaceId: data.workspaceId,
        entries: data.entries,
      },
      env,
    );

    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof TimelineRepoError) {
      return Response.json({ error: true, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'ذخیره تایم‌لاین ناموفق بود.' },
      { status: 500 },
    );
  }
}
