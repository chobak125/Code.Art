import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { buildSessionCookieHeader, createSession } from '~/lib/.server/auth/session';
import { AuthError, registerUser } from '~/lib/.server/auth/users';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import { AUTH_RATE_LIMITS, getClientKey, phase2RateLimiter } from '~/lib/.server/security/rate-limiter';

const registerSchema = z.object({
  email: z.string().trim().email('ایمیل واردشده معتبر نیست'),
  password: z.string().min(6, 'رمز عبور باید حداقل ۶ کاراکتر باشد').max(128),
  name: z.string().trim().min(2, 'نام باید حداقل ۲ کاراکتر باشد').max(80),
  clientType: z.enum(['web', 'desktop']).optional().default('web'),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده برای ثبت‌نام پیکربندی نشده است.' }, { status: 503 });
  }

  const rate = phase2RateLimiter.check(`register:${getClientKey(request)}`, AUTH_RATE_LIMITS.register);

  if (!rate.allowed) {
    return Response.json(
      { error: true, message: `تعداد تلاش‌ها بیش از حد مجاز است. لطفاً ${rate.retryAfterSeconds} ثانیه صبر کنید.` },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
    );
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const parsed = registerSchema.safeParse(raw);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || 'اطلاعات ثبت‌نام نامعتبر است.';

      return Response.json({ error: true, message: firstIssue }, { status: 400 });
    }

    const user = await registerUser(
      {
        email: parsed.data.email,
        password: parsed.data.password,
        name: parsed.data.name,
      },
      env,
    );

    const session = await createSession(user.id, parsed.data.clientType, env);
    const cookieHeader = buildSessionCookieHeader(session.token, request);

    return Response.json(
      {
        user,
        ...(parsed.data.clientType === 'desktop' ? { desktopToken: session.token } : {}),
      },
      {
        status: 201,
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
      { error: true, message: error instanceof Error ? error.message : 'خطا در ثبت‌نام کاربر' },
      { status: 500 },
    );
  }
}
