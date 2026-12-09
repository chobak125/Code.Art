import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import { BillingError } from '~/lib/.server/billing/credits';
import { createZarinpalPaymentOrder } from '~/lib/.server/billing/zarinpal';
import { isDatabaseConfigured, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import { AUTH_RATE_LIMITS, getClientKey, phase2RateLimiter } from '~/lib/.server/security/rate-limiter';

const checkoutSchema = z.object({
  planSlug: z.string().min(1).max(64).optional(),
  topupPackId: z.string().min(1).max(64).optional(),
  idempotencyKey: z.string().min(1).max(191).optional(),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const rate = phase2RateLimiter.check(`billing:${getClientKey(request)}`, AUTH_RATE_LIMITS.billing);

  if (!rate.allowed) {
    return Response.json(
      { error: true, message: `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً ${rate.retryAfterSeconds} ثانیه صبر کنید.` },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
    );
  }

  const session = await requireAuthenticatedUser(request, env);

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const parsed = checkoutSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: true, message: 'اطلاعات سفارش نامعتبر است.' }, { status: 400 });
    }

    const requestOrigin = new URL(request.url).origin;
    const callbackBaseUrl = resolveEnvVar('APP_BASE_URL', env) || requestOrigin;

    const order = await createZarinpalPaymentOrder(
      {
        userId: session.user.id,
        userEmail: session.user.email,
        planSlug: parsed.data.planSlug,
        topupPackId: parsed.data.topupPackId,
        callbackBaseUrl,
        idempotencyKey: parsed.data.idempotencyKey ?? null,
      },
      env,
    );

    return Response.json(order, { status: 201 });
  } catch (error) {
    if (error instanceof BillingError) {
      return Response.json({ error: true, code: error.code, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در ایجاد سفارش پرداخت' },
      { status: 500 },
    );
  }
}
