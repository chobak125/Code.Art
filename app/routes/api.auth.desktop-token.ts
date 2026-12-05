import type { ActionFunctionArgs } from 'react-router';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { createSession, getSessionFromRequest } from '~/lib/.server/auth/session';
import { authenticateUser, AuthError } from '~/lib/.server/auth/users';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import { AUTH_RATE_LIMITS, getClientKey, phase2RateLimiter } from '~/lib/.server/security/rate-limiter';

/**
 * Issues a desktop Bearer session token either from an existing logged-in web session
 * or directly from Electron credentials.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const rate = phase2RateLimiter.check(`desktop_token:${getClientKey(request)}`, AUTH_RATE_LIMITS.desktop_token);

  if (!rate.allowed) {
    return Response.json(
      { error: true, message: `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً ${rate.retryAfterSeconds} ثانیه صبر کنید.` },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
    );
  }

  try {
    const existingSession = await getSessionFromRequest(request, env);

    if (existingSession) {
      const desktopSession = await createSession(existingSession.user.id, 'desktop', env);

      return Response.json({
        token: desktopSession.token,
        expiresAt: desktopSession.expiresAt.toISOString(),
        user: existingSession.user,
      });
    }

    const raw = (await readJsonBody(request, { maxBytes: 16 * 1024 })) as { email?: string; password?: string };

    if (!raw?.email || !raw?.password) {
      return Response.json(
        { error: true, message: 'برای دریافت توکن دسکتاپ، ورود یا ارسال ایمیل و رمز عبور الزامی است.' },
        { status: 401 },
      );
    }

    const user = await authenticateUser({ email: raw.email, password: raw.password }, env);
    const desktopSession = await createSession(user.id, 'desktop', env);

    return Response.json({
      token: desktopSession.token,
      expiresAt: desktopSession.expiresAt.toISOString(),
      user,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return Response.json({ error: true, code: error.code, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در صدور توکن دسکتاپ' },
      { status: 500 },
    );
  }
}
