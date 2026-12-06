import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { deleteRuleOrSkill, listRulesAndSkills, upsertRuleOrSkill } from '~/lib/.server/rules-skills/store';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

const upsertSchema = z.object({
  id: z.string().max(64).optional(),
  kind: z.enum(['rule', 'skill']),
  scope: z.enum(['account', 'project']).default('project'),
  projectId: z.string().max(120).nullable().optional(),
  name: z.string().trim().min(1, 'نام الزامی است.').max(120),
  slug: z.string().max(120).optional(),
  description: z.string().max(400).optional().default(''),
  content: z.string().trim().min(1, 'متن دستورالعمل الزامی است.').max(20_000),
  enabled: z.boolean().optional().default(true),
  alwaysApply: z.boolean().optional(),
});

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const projectId = url.searchParams.get('projectId') || undefined;
  const items = await listRulesAndSkills(owner.ownerKey, projectId, env);

  return Response.json({ items });
}

export async function action({ request, context }: ActionFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  if (request.method === 'DELETE') {
    const url = new URL(request.url);
    const id = url.searchParams.get('id')?.trim();

    if (!id) {
      return Response.json({ error: true, message: 'شناسه آیتم نامعتبر است.' }, { status: 400 });
    }

    const deleted = await deleteRuleOrSkill(owner.ownerKey, id, env);

    return Response.json({ ok: deleted });
  }

  if (request.method !== 'POST' && request.method !== 'PUT') {
    return Response.json({ error: true, message: 'متد مجاز نیست.' }, { status: 405 });
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 128 * 1024 });
    const parsed = upsertSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'اطلاعات ارسالی نامعتبر است.' },
        { status: 400 },
      );
    }

    const item = await upsertRuleOrSkill(owner.ownerKey, parsed.data, env);

    return Response.json({ ok: true, item });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در ذخیره‌سازی قانون یا مهارت' },
      { status: 500 },
    );
  }
}
