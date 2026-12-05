import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { executeProjectRestOperation } from '~/lib/.server/project-db/manager';

const restSchema = z.object({
  projectId: z.string().uuid().optional(),
  apiKey: z.string().min(8).max(128).optional(),
  table: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/),
  operation: z.enum(['select', 'insert', 'update', 'delete']),
  filters: z.record(z.string(), z.unknown()).optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  try {
    const raw = await readJsonBody(request, { maxBytes: 256 * 1024 });
    const parsed = restSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست REST نامعتبر است.' },
        { status: 400 },
      );
    }

    const projectId = parsed.data.projectId || request.headers.get('x-codeart-project-id') || '';
    const apiKey = parsed.data.apiKey || request.headers.get('x-codeart-project-key') || '';

    if (!projectId || !apiKey) {
      return Response.json({ error: true, message: 'شناسه و کلید دسترسی پروژه الزامی است.' }, { status: 401 });
    }

    const result = await executeProjectRestOperation({
      projectId,
      apiKey,
      table: parsed.data.table,
      operation: parsed.data.operation,
      filters: parsed.data.filters,
      values: parsed.data.values,
      limit: parsed.data.limit,
      env,
    });

    return Response.json({ ok: true, ...result });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطای اجرای عملیات دیتابیس' },
      { status: 400 },
    );
  }
}
