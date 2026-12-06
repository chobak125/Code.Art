import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { requireAdminUser } from '~/lib/.server/auth/session';
import {
  adminGrantUserCredits,
  adminUpdateUserAccount,
  adminUpsertPlan,
  getAdminOverview,
} from '~/lib/.server/billing/admin-repo';
import { BillingError } from '~/lib/.server/billing/credits';
import {
  deleteServerProviderKey,
  listServerProviderKeyStatuses,
  upsertServerProviderKey,
} from '~/lib/.server/billing/server-keys';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';

const adminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('grant_credits'),
    userId: z.string().uuid(),
    deltaCredits: z.number().int().min(-100000).max(1000000),
    description: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal('update_user'),
    userId: z.string().uuid(),
    role: z.enum(['user', 'admin']).optional(),
    isActive: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('upsert_plan'),
    id: z.string().uuid().optional(),
    slug: z.string().trim().min(2).max(64),
    nameFa: z.string().trim().min(2).max(120),
    descriptionFa: z.string().trim().min(2).max(400),
    priceRials: z.number().int().min(0),
    monthlyCredits: z.number().int().min(0),
    durationDays: z.number().int().min(1).max(3650).default(30),
    isActive: z.boolean().default(true),
    features: z.array(z.string().trim().min(1)).default([]),
    sortOrder: z.number().int().min(0).max(999).default(10),
  }),
  z.object({
    action: z.literal('upsert_provider_key'),
    provider: z.string().trim().min(2).max(64),
    apiKey: z.string().trim().min(6).max(512),
  }),
  z.object({
    action: z.literal('delete_provider_key'),
    provider: z.string().trim().min(2).max(64),
  }),
]);

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  await requireAdminUser(request, env);

  const overview = await getAdminOverview(env);

  return Response.json(overview);
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const admin = await requireAdminUser(request, env);

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const parsed = adminActionSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: true, message: 'درخواست مدیریتی نامعتبر است.' }, { status: 400 });
    }

    if (parsed.data.action === 'grant_credits') {
      const updatedUser = await adminGrantUserCredits(
        {
          targetUserId: parsed.data.userId,
          deltaCredits: parsed.data.deltaCredits,
          description: parsed.data.description,
          adminUserId: admin.user.id,
        },
        env,
      );

      return Response.json({ user: updatedUser });
    }

    if (parsed.data.action === 'upsert_plan') {
      const plan = await adminUpsertPlan(parsed.data, env);

      return Response.json({ plan });
    }

    if (parsed.data.action === 'upsert_provider_key') {
      await upsertServerProviderKey(
        {
          provider: parsed.data.provider,
          apiKey: parsed.data.apiKey,
          adminUserId: admin.user.id,
        },
        env,
      );

      return Response.json({ providerKeys: await listServerProviderKeyStatuses(env) });
    }

    if (parsed.data.action === 'delete_provider_key') {
      await deleteServerProviderKey(parsed.data.provider, env);

      return Response.json({ providerKeys: await listServerProviderKeyStatuses(env) });
    }

    if (parsed.data.userId === admin.user.id && parsed.data.isActive === false) {
      return Response.json({ error: true, message: 'امکان غیرفعال کردن حساب ادمین فعلی وجود ندارد.' }, { status: 400 });
    }

    const updatedUser = await adminUpdateUserAccount(
      {
        targetUserId: parsed.data.userId,
        role: parsed.data.role,
        isActive: parsed.data.isActive,
      },
      env,
    );

    return Response.json({ user: updatedUser });
  } catch (error) {
    if (error instanceof BillingError) {
      return Response.json({ error: true, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در عملیات مدیریتی' },
      { status: 500 },
    );
  }
}
