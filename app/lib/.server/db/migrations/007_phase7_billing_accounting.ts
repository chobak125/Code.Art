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
    UPDATE subscriptions
    SET status = 'expired'
    WHERE status = 'active' AND expires_at <= NOW()
  `);

  await db.query(`INSERT INTO schema_migrations (version) VALUES (7) ON CONFLICT (version) DO NOTHING`);
}
