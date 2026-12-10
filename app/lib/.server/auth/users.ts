import { randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from './password';
import { ensureDatabaseReady, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import type { PublicUser, SubscriptionRow, UserRole, UserRow } from '~/lib/.server/db/types';

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    creditBalance: Number(row.credit_balance ?? 0),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = 'auth_error') {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

export async function registerUser(
  input: {
    email: string;
    password: string;
    name: string;
    role?: UserRole;
  },
  env?: RuntimeEnv,
): Promise<PublicUser> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthError('فرمت ایمیل معتبر نیست.', 400, 'invalid_email');
  }

  if (!name || name.length < 2) {
    throw new AuthError('نام باید حداقل ۲ کاراکتر باشد.', 400, 'invalid_name');
  }

  if (!input.password || input.password.length < 6) {
    throw new AuthError('رمز عبور باید حداقل ۶ کاراکتر باشد.', 400, 'invalid_password');
  }

  const db = await ensureDatabaseReady(env);
  const bonusCredits = Math.max(0, Number(resolveEnvVar('CODEART_SIGNUP_BONUS_CREDITS', env) || 100));
  const role: UserRole = input.role || 'user';
  const initialCredits = role === 'admin' ? 0 : bonusCredits;
  const passwordHash = hashPassword(input.password);
  const userId = randomUUID();

  try {
    const created = await db.withTransaction(async (tx) => {
      const existing = await tx.query<{ id: string }>(`SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [
        email,
      ]);

      if (existing.rows.length > 0) {
        throw new AuthError('کاربری با این ایمیل قبلاً ثبت‌نام کرده است.', 409, 'email_exists');
      }

      const insertResult = await tx.query<UserRow>(
        `INSERT INTO users (id, email, password_hash, name, role, credit_balance, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING *`,
        [userId, email, passwordHash, name, role, initialCredits],
      );

      const userRow = insertResult.rows[0];

      if (initialCredits > 0) {
        await tx.query(
          `INSERT INTO credit_ledger (id, user_id, amount, balance_after, kind, reference_id, description)
           VALUES ($1, $2, $3, $4, 'signup_bonus', NULL, $5)`,
          [randomUUID(), userId, initialCredits, initialCredits, 'اعتبار هدیه خوش‌آمدگویی ثبت‌نام'],
        );
      }

      const starterPlan = await tx.query<{ id: string; duration_days: number }>(
        `SELECT id, duration_days FROM plans WHERE slug = 'starter' LIMIT 1`,
      );

      if (starterPlan.rows.length > 0) {
        const plan = starterPlan.rows[0];
        await tx.query(
          `INSERT INTO subscriptions (id, user_id, plan_id, status, starts_at, expires_at)
           VALUES ($1, $2, $3, 'active', NOW(), NOW() + ($4 || ' days')::interval)`,
          [randomUUID(), userId, plan.id, String(plan.duration_days)],
        );
      }

      return userRow;
    });

    return toPublicUser(created);
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      throw error;
    }

    const pgError = error as { code?: string };

    if (pgError?.code === '23505') {
      throw new AuthError('کاربری با این ایمیل قبلاً ثبت‌نام کرده است.', 409, 'email_exists');
    }

    throw error;
  }
}

export async function authenticateUser(
  input: { email: string; password: string },
  env?: RuntimeEnv,
): Promise<PublicUser> {
  const email = input.email.trim().toLowerCase();

  if (!email || !input.password) {
    throw new AuthError('ایمیل و رمز عبور الزامی هستند.', 400, 'missing_credentials');
  }

  const db = await ensureDatabaseReady(env);

  const result = await db.query<UserRow>(`SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [email]);

  const user = result.rows[0];

  if (!user || !verifyPassword(input.password, user.password_hash)) {
    throw new AuthError('ایمیل یا رمز عبور اشتباه است.', 401, 'invalid_credentials');
  }

  if (!user.is_active) {
    throw new AuthError('حساب کاربری شما غیرفعال شده است. لطفاً با پشتیبانی تماس بگیرید.', 403, 'account_disabled');
  }

  return toPublicUser(user);
}

export async function getUserWithActiveSubscription(
  userId: string,
  env?: RuntimeEnv,
): Promise<{
  user: PublicUser;
  subscription: {
    id: string;
    planSlug: string;
    planNameFa: string;
    status: string;
    expiresAt: string;
  } | null;
} | null> {
  const db = await ensureDatabaseReady(env);
  const userResult = await db.query<UserRow>(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [userId]);

  if (userResult.rows.length === 0) {
    return null;
  }

  const subResult = await db.query<SubscriptionRow & { plan_slug: string; plan_name_fa: string }>(
    `SELECT s.*, p.slug AS plan_slug, p.name_fa AS plan_name_fa
     FROM subscriptions s
     JOIN plans p ON p.id = s.plan_id
     WHERE s.user_id = $1 AND s.status = 'active' AND s.expires_at > NOW()
     ORDER BY s.created_at DESC
     LIMIT 1`,
    [userId],
  );

  const sub = subResult.rows[0];

  return {
    user: toPublicUser(userResult.rows[0]),
    subscription: sub
      ? {
          id: sub.id,
          planSlug: sub.plan_slug,
          planNameFa: sub.plan_name_fa,
          status: sub.status,
          expiresAt: sub.expires_at instanceof Date ? sub.expires_at.toISOString() : String(sub.expires_at),
        }
      : null,
  };
}

export async function getActiveUserEntitlements(
  userId: string,
  env?: RuntimeEnv,
): Promise<{
  personalApi: boolean;
  codex: boolean;
}> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<{ entitlement: 'personal_api' | 'codex' }>(
    `SELECT entitlement
     FROM user_entitlements
     WHERE user_id = $1 AND starts_at <= NOW() AND expires_at > NOW()
     GROUP BY entitlement`,
    [userId],
  );

  return {
    personalApi: result.rows.some((row) => row.entitlement === 'personal_api'),
    codex: result.rows.some((row) => row.entitlement === 'codex'),
  };
}
