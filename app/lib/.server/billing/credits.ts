import { randomUUID } from 'node:crypto';
import { calculateCreditCost } from './pricing';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type {
  BilledMode,
  CreditLedgerRow,
  PaymentOrderRow,
  PlanRow,
  UsageLogRow,
  UserRole,
  UserRow,
} from '~/lib/.server/db/types';

export class BillingError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 402, code = 'billing_error') {
    super(message);
    this.name = 'BillingError';
    this.status = status;
    this.code = code;
  }
}

export interface CreditReservation {
  reservationId: string;
  userId: string;
  role: UserRole;
  reservedAmount: number;
  exempt: boolean;
  billedMode: BilledMode;
  balanceAfterReserve: number;
}

export interface SettledUsageResult {
  actualCost: number;
  netCharged: number;
  balanceAfterSettle: number;
  billedMode: BilledMode;
}

export interface AuxiliaryUsageCall {
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens?: number;
  source?: string;
}

async function withBillingTransaction<T>(
  db: Awaited<ReturnType<typeof ensureDatabaseReady>>,
  fn: Parameters<Awaited<ReturnType<typeof ensureDatabaseReady>>['withTransaction']>[0],
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return (await db.withTransaction(fn)) as T;
    } catch (error) {
      const code = (error as { code?: string }).code;

      if ((code !== '40P01' && code !== '40001') || attempt === 2) {
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1)));
    }
  }

  throw new Error('Billing transaction retry exhausted.');
}

export async function reserveCreditsForRequest(
  input: {
    userId: string;
    estimatedCredits: number;
    billedMode: BilledMode;
    description?: string;
  },
  env?: RuntimeEnv,
): Promise<CreditReservation> {
  const db = await ensureDatabaseReady(env);

  return db.withTransaction(async (tx) => {
    const userResult = await tx.query<UserRow>(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [input.userId]);

    const user = userResult.rows[0];

    if (!user || !user.is_active) {
      throw new BillingError('حساب کاربری معتبر یا فعال نیست.', 403, 'account_inactive');
    }

    if (user.role === 'admin') {
      return {
        reservationId: randomUUID(),
        userId: user.id,
        role: user.role,
        reservedAmount: 0,
        exempt: true,
        billedMode: 'admin_exempt',
        balanceAfterReserve: Number(user.credit_balance ?? 0),
      };
    }

    if (input.billedMode === 'byok' || input.billedMode === 'open') {
      return {
        reservationId: randomUUID(),
        userId: user.id,
        role: user.role,
        reservedAmount: 0,
        exempt: true,
        billedMode: input.billedMode,
        balanceAfterReserve: Number(user.credit_balance ?? 0),
      };
    }

    const currentBalance = Number(user.credit_balance ?? 0);

    if (currentBalance < 1) {
      throw new BillingError(
        'اعتبار حساب شما به پایان رسیده است. برای ادامه، اشتراک یا بسته اعتبار تهیه کنید.',
        402,
        'insufficient_credits',
      );
    }

    const reserveAmount = Math.max(1, Math.min(currentBalance, Math.ceil(input.estimatedCredits)));
    const reservationId = randomUUID();

    const updated = await tx.query<{ credit_balance: number }>(
      `UPDATE users
       SET credit_balance = credit_balance - $2, updated_at = NOW()
       WHERE id = $1 AND credit_balance >= $2
       RETURNING credit_balance`,
      [user.id, reserveAmount],
    );

    if (updated.rows.length === 0) {
      throw new BillingError('اعتبار حساب شما برای پردازش این درخواست کافی نیست.', 402, 'insufficient_credits');
    }

    const balanceAfterReserve = Number(updated.rows[0].credit_balance);

    await tx.query(
      `INSERT INTO credit_ledger (id, user_id, amount, balance_after, kind, reference_id, description)
       VALUES ($1, $2, $3, $4, 'ai_reserve', $5, $6)`,
      [
        randomUUID(),
        user.id,
        -reserveAmount,
        balanceAfterReserve,
        reservationId,
        input.description || 'رزرو اعتبار برای پردازش هوش مصنوعی',
      ],
    );

    return {
      reservationId,
      userId: user.id,
      role: user.role,
      reservedAmount: reserveAmount,
      exempt: false,
      billedMode: 'credits',
      balanceAfterReserve,
    };
  });
}

export async function settleCreditReservation(
  input: {
    reservation: CreditReservation;
    chatId?: string | null;
    provider: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens?: number;
    failed?: boolean;
    runId?: string | null;
    idempotencyKey?: string | null;
    auxiliaryCalls?: AuxiliaryUsageCall[];
    usageSource?: string;
  },
  env?: RuntimeEnv,
): Promise<SettledUsageResult> {
  const db = await ensureDatabaseReady(env);
  const { reservation } = input;
  const promptTokens = Math.max(0, Math.round(input.promptTokens || 0));
  const completionTokens = Math.max(0, Math.round(input.completionTokens || 0));
  const totalTokens = Math.max(0, Math.round(input.totalTokens ?? promptTokens + completionTokens));
  const settlementId = input.runId?.trim() || reservation.reservationId;
  const idempotencyKey = input.idempotencyKey?.trim() || settlementId;

  const auxiliaryCalls = (input.auxiliaryCalls ?? []).map((call) => ({
    provider: call.provider,
    model: call.model,
    promptTokens: Math.max(0, Math.round(call.promptTokens || 0)),
    completionTokens: Math.max(0, Math.round(call.completionTokens || 0)),
    totalTokens: Math.max(0, Math.round(call.totalTokens ?? (call.promptTokens || 0) + (call.completionTokens || 0))),
    source: call.source || 'auxiliary',
  }));
  const auxiliaryCost = auxiliaryCalls.reduce(
    (sum, call) =>
      sum +
      calculateCreditCost({
        provider: call.provider,
        model: call.model,
        promptTokens: call.promptTokens,
        completionTokens: call.completionTokens,
        totalTokens: call.totalTokens,
      }),
    0,
  );

  const calculatedCost =
    input.failed && totalTokens === 0
      ? 0
      : calculateCreditCost({
          provider: input.provider,
          model: input.model,
          promptTokens,
          completionTokens,
          totalTokens,
        });

  return withBillingTransaction<SettledUsageResult>(db, async (tx) => {
    const userResult = await tx.query<UserRow>(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [reservation.userId]);
    const user = userResult.rows[0];
    const currentBalance = Number(user?.credit_balance ?? 0);

    const existingSettlement = await tx.query<{ status: string; actual_cost: number; net_charged: number }>(
      `SELECT status, actual_cost, net_charged FROM billing_settlements
       WHERE reservation_id = $1 OR run_id = $2 OR idempotency_key = $3
       LIMIT 1`,
      [reservation.reservationId, settlementId, idempotencyKey],
    );

    if (existingSettlement.rows[0]?.status === 'settled') {
      return {
        actualCost: Number(existingSettlement.rows[0].actual_cost),
        netCharged: Number(existingSettlement.rows[0].net_charged),
        balanceAfterSettle: currentBalance,
        billedMode: reservation.billedMode,
      };
    }

    await tx.query(
      `INSERT INTO billing_settlements
       (id, user_id, reservation_id, run_id, status, provider, model, prompt_tokens, completion_tokens, total_tokens, billed_mode, idempotency_key, auxiliary_calls, usage_source)
       VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
       ON CONFLICT DO NOTHING`,
      [
        settlementId,
        reservation.userId,
        reservation.reservationId,
        settlementId,
        input.provider,
        input.model,
        promptTokens,
        completionTokens,
        totalTokens,
        reservation.billedMode,
        idempotencyKey,
        JSON.stringify(auxiliaryCalls),
        input.usageSource || 'provider',
      ],
    );

    if (reservation.exempt) {
      await tx.query(
        `INSERT INTO usage_logs (id, user_id, chat_id, provider, model, prompt_tokens, completion_tokens, total_tokens, credit_cost, billed_mode, run_id, reservation_id, auxiliary_calls, usage_source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14)
           ON CONFLICT DO NOTHING`,
        [
          randomUUID(),
          reservation.userId,
          input.chatId ?? null,
          input.provider,
          input.model,
          promptTokens,
          completionTokens,
          totalTokens,
          reservation.billedMode === 'admin_exempt' ? 0 : calculatedCost,
          reservation.billedMode,
          input.runId ?? null,
          reservation.reservationId,
          JSON.stringify(auxiliaryCalls),
          input.usageSource || 'provider',
        ],
      );

      await tx.query(
        `UPDATE billing_settlements SET status = 'settled', actual_cost = $2, net_charged = 0, settled_at = NOW() WHERE reservation_id = $1`,
        [reservation.reservationId, calculatedCost + auxiliaryCost],
      );

      return {
        actualCost: calculatedCost + auxiliaryCost,
        netCharged: 0,
        balanceAfterSettle: currentBalance,
        billedMode: reservation.billedMode,
      };
    }

    const totalActualCost = calculatedCost + auxiliaryCost;
    const delta = reservation.reservedAmount - totalActualCost;

    let finalBalance = currentBalance;
    let netCharged = reservation.reservedAmount;

    if (delta > 0) {
      // Refund unused portion of reserved credits
      const refunded = await tx.query<{ credit_balance: number }>(
        `UPDATE users
         SET credit_balance = credit_balance + $2, updated_at = NOW()
         WHERE id = $1
         RETURNING credit_balance`,
        [reservation.userId, delta],
      );
      finalBalance = Number(refunded.rows[0].credit_balance);
      netCharged = totalActualCost;

      await tx.query(
        `INSERT INTO credit_ledger (id, user_id, amount, balance_after, kind, reference_id, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          randomUUID(),
          reservation.userId,
          delta,
          finalBalance,
          totalActualCost === 0 ? 'refund' : 'ai_usage_adjust',
          reservation.reservationId,
          calculatedCost === 0
            ? 'بازگشت کامل اعتبار رزروشده به دلیل عدم مصرف توکن'
            : `بازگشت ${delta} اعتبار مازاد پس از محاسبه مصرف واقعی`,
        ],
      );
    } else if (delta < 0) {
      // Deduct additional usage, clamped so credit_balance never becomes negative
      const extraWanted = Math.abs(delta);
      const extraToDeduct = Math.min(currentBalance, extraWanted);

      if (extraToDeduct > 0) {
        const charged = await tx.query<{ credit_balance: number }>(
          `UPDATE users
           SET credit_balance = credit_balance - $2, updated_at = NOW()
           WHERE id = $1 AND credit_balance >= $2
           RETURNING credit_balance`,
          [reservation.userId, extraToDeduct],
        );

        if (charged.rows.length > 0) {
          finalBalance = Number(charged.rows[0].credit_balance);
          netCharged = reservation.reservedAmount + extraToDeduct;

          await tx.query(
            `INSERT INTO credit_ledger (id, user_id, amount, balance_after, kind, reference_id, description)
             VALUES ($1, $2, $3, $4, 'ai_usage_adjust', $5, $6)`,
            [
              randomUUID(),
              reservation.userId,
              -extraToDeduct,
              finalBalance,
              reservation.reservationId,
              `تسویه مابه‌التفاوت مصرف واقعی (${input.model})`,
            ],
          );
        }
      }
    }

    await tx.query(
      `INSERT INTO usage_logs (id, user_id, chat_id, provider, model, prompt_tokens, completion_tokens, total_tokens, credit_cost, billed_mode, run_id, reservation_id, auxiliary_calls, usage_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'credits', $10, $11, $12::jsonb, $13)
        ON CONFLICT DO NOTHING`,
      [
        randomUUID(),
        reservation.userId,
        input.chatId ?? null,
        input.provider,
        input.model,
        promptTokens,
        completionTokens,
        totalTokens,
        netCharged,
        input.runId ?? null,
        reservation.reservationId,
        JSON.stringify(auxiliaryCalls),
        input.usageSource || 'provider',
      ],
    );

    await tx.query(
      `UPDATE billing_settlements SET status = 'settled', actual_cost = $2, net_charged = $3, settled_at = NOW() WHERE reservation_id = $1`,
      [reservation.reservationId, totalActualCost, netCharged],
    );

    return {
      actualCost: totalActualCost,
      netCharged,
      balanceAfterSettle: finalBalance,
      billedMode: 'credits',
    };
  });
}

export async function listActivePlans(env?: RuntimeEnv): Promise<PlanRow[]> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<PlanRow>(
    `SELECT * FROM plans WHERE is_active = TRUE ORDER BY sort_order ASC, created_at ASC`,
  );

  return result.rows;
}

export async function getUserBillingSummary(userId: string, env?: RuntimeEnv) {
  const db = await ensureDatabaseReady(env);

  const [ledgerRes, usageRes, ordersRes] = await Promise.all([
    db.query<CreditLedgerRow>(`SELECT * FROM credit_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`, [
      userId,
    ]),
    db.query<UsageLogRow>(`SELECT * FROM usage_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`, [userId]),
    db.query<PaymentOrderRow>(`SELECT * FROM payment_orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`, [
      userId,
    ]),
  ]);

  return {
    ledger: ledgerRes.rows,
    usageLogs: usageRes.rows,
    orders: ordersRes.rows,
  };
}
