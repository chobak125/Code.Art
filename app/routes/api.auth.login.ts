import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { buildSessionCookieHeader, createSession } from '~/lib/.server/auth/session';
import { AuthError, authenticateUser, getUserWithActiveSubscription } from '~/lib/.server/auth/users';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import { AUTH_RATE_LIMITS, getClientKey, phase2RateLimiter } from '~/lib/.server/security/rate-limiter';

const loginSchema = z.object({
  email: z.string().trim().email('ایمیل واردشده معتبر نیست'),
  password: z.string().min(1, 'رمز عبور الزامی است'),
  clientType: z.enum(['web', 'desktop']).optional().default('web'),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده برای ورود پیکربندی نشده است.' }, { status: 503 });
  }

  const rate = phase2RateLimiter.check(`login:${getClientKey(request)}`, AUTH_RATE_LIMITS.login);

  if (!rate.allowed) {
    return Response.json(
      { error: true, message: `تعداد تلاش‌های ورود بیش از حد است. لطفاً ${rate.retryAfterSeconds} ثانیه صبر کنید.` },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
    );
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const parsed = loginSchema.safeParse(raw);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || 'اطلاعات ورود نامعتبر است.';

      return Response.json({ error: true, message: firstIssue }, { status: 400 });
    }

    const user = await authenticateUser(
      {
        email: parsed.data.email,
        password: parsed.data.password,
      },
      env,
    );

    const session = await createSession(user.id, parsed.data.clientType, env);
    const details = await getUserWithActiveSubscription(user.id, env);
    const cookieHeader = buildSessionCookieHeader(session.token, request);

    return Response.json(
      {
        user: details?.user || user,
        subscription: details?.subscription || null,
        ...(parsed.data.clientType === 'desktop' ? { desktopToken: session.token } : {}),
      },
      {
        status: 200,
        headers: {
          'Set-Cookie': cookieHeader,
        },
      },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return Response.json({ error: true, code: error.code, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در ورود به سیستم' },
      { status: 500 },
    );
  }
}
