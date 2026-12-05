import type { DbExecutor } from '~/lib/.server/db/types';

export const PHASE2_MIGRATION_VERSION = 1;

export const PHASE2_INIT_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  credit_balance INTEGER NOT NULL DEFAULT 0 CHECK (credit_balance >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users ((LOWER(email)));

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_type TEXT NOT NULL DEFAULT 'web' CHECK (client_type IN ('web', 'desktop')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS plans (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name_fa TEXT NOT NULL,
  description_fa TEXT NOT NULL,
  price_rials BIGINT NOT NULL CHECK (price_rials >= 0),
  monthly_credits INTEGER NOT NULL CHECK (monthly_credits >= 0),
  duration_days INTEGER NOT NULL DEFAULT 30 CHECK (duration_days > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status ON subscriptions(user_id, status);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('signup_bonus', 'plan_purchase', 'topup', 'ai_reserve', 'ai_usage_adjust', 'admin_grant', 'refund')),
  reference_id TEXT,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created ON credit_ledger(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS usage_logs (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  chat_id TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  credit_cost INTEGER NOT NULL DEFAULT 0,
  billed_mode TEXT NOT NULL DEFAULT 'credits' CHECK (billed_mode IN ('credits', 'admin_exempt', 'byok', 'open')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_logs_user_created ON usage_logs(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_orders (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES plans(id) ON DELETE SET NULL,
  order_type TEXT NOT NULL DEFAULT 'plan' CHECK (order_type IN ('plan', 'topup')),
  amount_rials BIGINT NOT NULL CHECK (amount_rials > 0),
  credits_amount INTEGER NOT NULL CHECK (credits_amount > 0),
  gateway TEXT NOT NULL DEFAULT 'zarinpal',
  authority TEXT UNIQUE,
  ref_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_orders_user_created ON payment_orders(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  active_chat_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, slug)
);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  url_id TEXT NOT NULL,
  description TEXT,
  metadata_json JSONB,
  snapshot_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, url_id)
);

CREATE INDEX IF NOT EXISTS idx_chats_user_updated ON chats(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT NOT NULL,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL,
  role TEXT NOT NULL,
  content_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (chat_id, id)
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_order ON messages(chat_id, sort_order ASC);
`;

export const DEFAULT_PLANS = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    slug: 'starter',
    name_fa: 'شروع (رایگان)',
    description_fa: 'مناسب برای آشنایی با محیط ساخت اپلیکیشن CodeArt و آزمایش پروژه‌های کوچک',
    price_rials: 0,
    monthly_credits: 100,
    duration_days: 30,
    features: ['۱۰۰ اعتبار ماهانه هدیه', 'ذخیره‌سازی ابری گفتگوها روی سرور', 'پیش‌نمایش زنده پروژه در مرورگر'],
    sort_order: 1,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    slug: 'pro',
    name_fa: 'حرفه‌ای',
    description_fa: 'برای توسعه‌دهندگان و سازندگان محصول که پروژه‌های واقعی می‌سازند',
    price_rials: 4900000,
    monthly_credits: 2000,
    duration_days: 30,
    features: [
      '۲,۰۰۰ اعتبار ماهانه پرسرعت',
      'دسترسی به مدل‌های پیشرفته برنامه‌نویسی',
      'پشتیبان‌گیری و تاریخچه کامل نسخه‌ها',
      'پشتیبانی اولویت‌دار',
    ],
    sort_order: 2,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    slug: 'team-plus',
    name_fa: 'سازمانی و پلاس',
    description_fa: 'ظرفیت بالا برای استارتاپ‌ها، تیم‌های فنی و تولید مداوم نرم‌افزار',
    price_rials: 14900000,
    monthly_credits: 8000,
    duration_days: 30,
    features: [
      '۸,۰۰۰ اعتبار ماهانه با تعرفه اقتصادی',
      'اجرای چندمرحله‌ای Agent بدون وقفه',
      'اولویت حداکثری در پردازش درخواست‌ها',
      'گزارش دقیق مصرف توکن و اعتبار',
    ],
    sort_order: 3,
  },
];

export async function runPhase2Migrations(db: DbExecutor): Promise<void> {
  await db.query(PHASE2_INIT_SQL);

  await db.query(`INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`, [
    PHASE2_MIGRATION_VERSION,
  ]);

  for (const plan of DEFAULT_PLANS) {
    await db.query(
      `INSERT INTO plans (id, slug, name_fa, description_fa, price_rials, monthly_credits, duration_days, is_active, features_json, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8::jsonb, $9)
       ON CONFLICT (slug) DO NOTHING`,
      [
        plan.id,
        plan.slug,
        plan.name_fa,
        plan.description_fa,
        plan.price_rials,
        plan.monthly_credits,
        plan.duration_days,
        JSON.stringify(plan.features),
        plan.sort_order,
      ],
    );
  }
}
