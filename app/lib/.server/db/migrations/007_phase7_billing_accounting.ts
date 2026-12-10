import type { DbExecutor } from '~/lib/.server/db/types';

/** Durable identities for payment callbacks and AI usage settlement retries. */
export async function runPhase7BillingAccountingMigration(db: DbExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS billing_settlements (
      id TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reservation_id TEXT,
      run_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending', 'settled', 'failed')),
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      actual_cost INTEGER NOT NULL DEFAULT 0,
      net_charged INTEGER NOT NULL DEFAULT 0,
      billed_mode TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      settled_at TIMESTAMPTZ
    )
  `);

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_settlements_reservation
    ON billing_settlements (reservation_id)
    WHERE reservation_id IS NOT NULL
  `);

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_settlements_run
    ON billing_settlements (run_id)
    WHERE run_id IS NOT NULL
  `);

  await db.query(`
    ALTER TABLE payment_orders
    ADD COLUMN IF NOT EXISTS idempotency_key TEXT
  `);

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_orders_user_idempotency
    ON payment_orders (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_payment_orders_reconciliation
    ON payment_orders (status, created_at)
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS billing_reconciliation (
      id TEXT PRIMARY KEY,
      order_id UUID NOT NULL REFERENCES payment_orders(id) ON DELETE CASCADE,
      state TEXT NOT NULL CHECK (state IN ('pending', 'paid', 'failed', 'ambiguous')),
      gateway TEXT NOT NULL,
      authority TEXT,
      ref_id TEXT,
      idempotency_key TEXT,
      last_error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ
    )
  `);

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_reconciliation_order
    ON billing_reconciliation (order_id)
  `);

  await db.query(`
    ALTER TABLE usage_logs
      ADD COLUMN IF NOT EXISTS run_id TEXT,
      ADD COLUMN IF NOT EXISTS reservation_id TEXT,
      ADD COLUMN IF NOT EXISTS auxiliary_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS usage_source TEXT NOT NULL DEFAULT 'provider'
  `);

  await db.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_logs_run_id ON usage_logs(run_id) WHERE run_id IS NOT NULL`,
  );
  await db.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_logs_reservation_id ON usage_logs(reservation_id) WHERE reservation_id IS NOT NULL`,
  );

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_ledger_payment_reference
    ON credit_ledger (kind, reference_id)
    WHERE reference_id IS NOT NULL AND kind IN ('plan_purchase', 'topup')
  `);

  await db.query(`
    ALTER TABLE billing_settlements
      ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
      ADD COLUMN IF NOT EXISTS auxiliary_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS usage_source TEXT NOT NULL DEFAULT 'provider',
      ADD COLUMN IF NOT EXISTS failure_reason TEXT
  `);

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_settlements_idempotency
    ON billing_settlements (idempotency_key)
    WHERE idempotency_key IS NOT NULL
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS user_entitlements (
      id TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entitlement TEXT NOT NULL CHECK (entitlement IN ('personal_api', 'codex')),
      starts_at TIMESTAMPTZ NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      source TEXT NOT NULL,
      reference_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, entitlement, reference_id)
    )
  `);

  await db.query(
    `CREATE INDEX IF NOT EXISTS idx_user_entitlements_active ON user_entitlements (user_id, entitlement, expires_at)`,
  );

  await db.query(`
    CREATE TABLE IF NOT EXISTS infrastructure_quotas (
      user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      period_start DATE NOT NULL,
      limit_units INTEGER NOT NULL CHECK (limit_units >= 0),
      used_units INTEGER NOT NULL DEFAULT 0 CHECK (used_units >= 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    UPDATE subscriptions
    SET status = 'expired'
    WHERE status = 'active' AND expires_at <= NOW()
  `);

  await db.query(`INSERT INTO schema_migrations (version) VALUES (7) ON CONFLICT (version) DO NOTHING`);
}
