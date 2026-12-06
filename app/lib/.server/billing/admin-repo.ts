import { randomUUID } from 'node:crypto';
import { BillingError } from './credits';
import { listServerProviderKeyStatuses } from './server-keys';
import { toPublicUser } from '~/lib/.server/auth/users';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { PlanRow, PublicUser, UserRole, UserRow } from '~/lib/.server/db/types';

export async function getAdminOverview(env?: RuntimeEnv) {
  const db = await ensureDatabaseReady(env);

  const [usersRes, plansRes, usageRes, statsRes, providerKeys] = await Promise.all([
    db.query<UserRow>(`SELECT * FROM users ORDER BY created_at DESC LIMIT 200`),
    db.query<PlanRow>(`SELECT * FROM plans ORDER BY sort_order ASC, created_at ASC`),
    db.query<{
      id: string;
      user_id: string | null;
      email: string | null;
      provider: string;
      model: string;
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens: number;
      credit_cost: number;
      billed_mode: string;
      created_at: Date | string;
    }>(
      `SELECT ul.*, u.email
       FROM usage_logs ul
       LEFT JOIN users u ON u.id = ul.user_id
       ORDER BY ul.created_at DESC
       LIMIT 100`,
    ),
    db.query<{
      total_users: string;
      total_chats: string;
      total_tokens: string;
      total_paid_rials: string;
    }>(
      `SELECT
         (SELECT COUNT(*) FROM users)::text AS total_users,
         (SELECT COUNT(*) FROM chats)::text AS total_chats,
         (SELECT COALESCE(SUM(total_tokens), 0) FROM usage_logs)::text AS total_tokens,
         (SELECT COALESCE(SUM(amount_rials), 0) FROM payment_orders WHERE status = 'paid')::text AS total_paid_rials`,
    ),
    listServerProviderKeyStatuses(env),
  ]);

  const statsRow = statsRes.rows[0];

  return {
    users: usersRes.rows.map(toPublicUser),
    plans: plansRes.rows,
    recentUsage: usageRes.rows,
    providerKeys,
    stats: {
      totalUsers: Number(statsRow?.total_users || 0),
      totalChats: Number(statsRow?.total_chats || 0),
      totalTokens: Number(statsRow?.total_tokens || 0),
      totalPaidRials: Number(statsRow?.total_paid_rials || 0),
    },
  };
}

export async function adminGrantUserCredits(
  input: {
    targetUserId: string;
    deltaCredits: number;
    description?: string;
    adminUserId: string;
  },
  env?: RuntimeEnv,
): Promise<PublicUser> {
  const db = await ensureDatabaseReady(env);
  const delta = Math.round(input.deltaCredits);

  if (delta === 0) {
    throw new BillingError('مقدار تغییر اعتبار نمی‌تواند صفر باشد.', 400, 'invalid_amount');
  }

  return db.withTransaction(async (tx) => {
    const userRes = await tx.query<UserRow>(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [input.targetUserId]);
    const user = userRes.rows[0];

    if (!user) {
      throw new BillingError('کاربر موردنظر یافت نشد.', 404, 'user_not_found');
    }

    const nextBalance = Math.max(0, Number(user.credit_balance) + delta);
    const actualDelta = nextBalance - Number(user.credit_balance);

    const updatedRes = await tx.query<UserRow>(
      `UPDATE users SET credit_balance = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [user.id, nextBalance],
    );

    await tx.query(
      `INSERT INTO credit_ledger (id, user_id, amount, balance_after, kind, reference_id, description)
       VALUES ($1, $2, $3, $4, 'admin_grant', $5, $6)`,
      [
        randomUUID(),
        user.id,
        actualDelta,
        nextBalance,
        input.adminUserId,
        input.description?.trim() ||
          `تنظیم اعتبار توسط مدیر سیستم (${actualDelta > 0 ? `+${actualDelta}` : actualDelta})`,
      ],
    );

    return toPublicUser(updatedRes.rows[0]);
  });
}

export async function adminUpdateUserAccount(
  input: {
    targetUserId: string;
    role?: UserRole;
    isActive?: boolean;
  },
  env?: RuntimeEnv,
): Promise<PublicUser> {
  const db = await ensureDatabaseReady(env);

  const res = await db.query<UserRow>(
    `UPDATE users
     SET role = COALESCE($2, role),
         is_active = COALESCE($3, is_active),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [input.targetUserId, input.role ?? null, input.isActive ?? null],
  );

  if (res.rows.length === 0) {
    throw new BillingError('کاربر یافت نشد.', 404, 'user_not_found');
  }

  return toPublicUser(res.rows[0]);
}

export async function adminUpsertPlan(
  input: {
    id?: string;
    slug: string;
    nameFa: string;
    descriptionFa: string;
    priceRials: number;
    monthlyCredits: number;
    durationDays: number;
    isActive: boolean;
    features: string[];
    sortOrder?: number;
  },
  env?: RuntimeEnv,
): Promise<PlanRow> {
  const db = await ensureDatabaseReady(env);
  const cleanSlug = input.slug.trim().toLowerCase();

  if (!cleanSlug || !/^[a-z0-9-]+$/.test(cleanSlug)) {
    throw new BillingError('شناسه (slug) پلن باید شامل حروف انگلیسی کوچک، عدد و خط تیره باشد.', 400, 'invalid_slug');
  }

  if (input.id) {
    const updated = await db.query<PlanRow>(
      `UPDATE plans
       SET slug = $2,
           name_fa = $3,
           description_fa = $4,
           price_rials = $5,
           monthly_credits = $6,
           duration_days = $7,
           is_active = $8,
           features_json = $9::jsonb,
           sort_order = $10
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        cleanSlug,
        input.nameFa.trim(),
        input.descriptionFa.trim(),
        Math.max(0, Math.round(input.priceRials)),
        Math.max(0, Math.round(input.monthlyCredits)),
        Math.max(1, Math.round(input.durationDays)),
        Boolean(input.isActive),
        JSON.stringify(input.features),
        Math.round(input.sortOrder ?? 0),
      ],
    );

    if (updated.rows.length === 0) {
      throw new BillingError('پلن موردنظر یافت نشد.', 404, 'plan_not_found');
    }

    return updated.rows[0];
  }

  const existing = await db.query<{ id: string }>(`SELECT id FROM plans WHERE slug = $1 LIMIT 1`, [cleanSlug]);

  if (existing.rows.length > 0) {
    throw new BillingError('پلنی با این شناسه (slug) از قبل وجود دارد.', 409, 'duplicate_slug');
  }

  const created = await db.query<PlanRow>(
    `INSERT INTO plans (id, slug, name_fa, description_fa, price_rials, monthly_credits, duration_days, is_active, features_json, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
     RETURNING *`,
    [
      randomUUID(),
      cleanSlug,
      input.nameFa.trim(),
      input.descriptionFa.trim(),
      Math.max(0, Math.round(input.priceRials)),
      Math.max(0, Math.round(input.monthlyCredits)),
      Math.max(1, Math.round(input.durationDays)),
      Boolean(input.isActive),
      JSON.stringify(input.features),
      Math.round(input.sortOrder ?? 10),
    ],
  );

  return created.rows[0];
}
