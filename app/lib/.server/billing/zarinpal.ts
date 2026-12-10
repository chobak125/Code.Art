import { randomUUID } from 'node:crypto';
import { BillingError } from './credits';
import { TOPUP_PACKS } from './pricing';
import { ensureDatabaseReady, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import type { PaymentOrderRow, PlanRow } from '~/lib/.server/db/types';

const SANDBOX_ZERO_MERCHANT = '00000000-0000-0000-0000-000000000000';

export interface CreateOrderResult {
  orderId: string;
  authority: string;
  paymentUrl: string;
  amountRials: number;
  creditsAmount: number;
  sandboxSimulated: boolean;
  idempotentReuse?: boolean;
}

export interface VerifyOrderResult {
  orderId: string;
  status: 'paid' | 'failed' | 'already_paid';
  refId: string | null;
  creditsAdded: number;
  newBalance: number;
  messageFa: string;
}

function getZarinpalConfig(env?: RuntimeEnv) {
  const merchantId = resolveEnvVar('ZARINPAL_MERCHANT_ID', env)?.trim() || SANDBOX_ZERO_MERCHANT;
  const sandboxFlag = resolveEnvVar('ZARINPAL_SANDBOX', env)?.trim().toLowerCase();
  const isSandbox = sandboxFlag !== 'false';
  const nodeEnv = resolveEnvVar('NODE_ENV', env)?.trim().toLowerCase();
  const explicitSimulation = resolveEnvVar('ZARINPAL_SIMULATION_MODE', env)?.trim().toLowerCase() === 'true';

  const isSimulated =
    nodeEnv === 'production'
      ? explicitSimulation
      : merchantId === SANDBOX_ZERO_MERCHANT || resolveEnvVar('ZARINPAL_MODE', env) === 'mock' || explicitSimulation;

  const apiBase = isSandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';

  return { merchantId, isSandbox, isSimulated, apiBase };
}

export async function createZarinpalPaymentOrder(
  input: {
    userId: string;
    userEmail: string;
    planSlug?: string;
    topupPackId?: string;
    callbackBaseUrl: string;
    idempotencyKey?: string | null;
  },
  env?: RuntimeEnv,
): Promise<CreateOrderResult> {
  const db = await ensureDatabaseReady(env);
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  if (idempotencyKey) {
    const existing = await db.query<PaymentOrderRow>(
      `SELECT * FROM payment_orders
       WHERE user_id = $1 AND idempotency_key = $2
       ORDER BY created_at DESC LIMIT 1`,
      [input.userId, idempotencyKey],
    );

    const existingOrder = existing.rows[0];

    if (existingOrder) {
      return {
        orderId: existingOrder.id,
        authority: existingOrder.authority ?? '',
        paymentUrl: '',
        amountRials: Number(existingOrder.amount_rials),
        creditsAmount: existingOrder.credits_amount,
        sandboxSimulated: false,
        idempotentReuse: true,
      };
    }
  }

  let planId: string | null = null;
  let orderType: 'plan' | 'topup' = 'plan';
  let amountRials = 0;
  let creditsAmount = 0;
  let description = '';

  if (input.planSlug) {
    const planResult = await db.query<PlanRow>(`SELECT * FROM plans WHERE slug = $1 AND is_active = TRUE LIMIT 1`, [
      input.planSlug,
    ]);

    const plan = planResult.rows[0];

    if (!plan) {
      throw new BillingError('پلن انتخاب‌شده یافت نشد.', 404, 'plan_not_found');
    }

    amountRials = Number(plan.price_rials);
    creditsAmount = Number(plan.monthly_credits);
    planId = plan.id;
    orderType = 'plan';
    description = `خرید اشتراک ${plan.name_fa} در CodeArt`;

    if (amountRials <= 0) {
      throw new BillingError('این پلن رایگان است و نیازی به پرداخت آنلاین ندارد.', 400, 'free_plan');
    }
  } else if (input.topupPackId) {
    const pack = TOPUP_PACKS.find((p) => p.id === input.topupPackId);

    if (!pack) {
      throw new BillingError('بسته اعتبار انتخاب‌شده معتبر نیست.', 404, 'pack_not_found');
    }

    orderType = 'topup';
    amountRials = pack.priceRials;
    creditsAmount = pack.credits;
    description = `شارژ ${pack.labelFa} در CodeArt`;
  } else {
    throw new BillingError('لطفاً یک پلن اشتراک یا بسته اعتبار انتخاب کنید.', 400, 'missing_order_item');
  }

  const orderId = randomUUID();
  const callbackUrl = `${input.callbackBaseUrl.replace(/\/+$/, '')}/billing/verify`;
  const config = getZarinpalConfig(env);

  let authority: string;
  let paymentUrl: string;
  let sandboxSimulated = config.isSimulated;

  if (!config.isSimulated) {
    const response = await fetch(`${config.apiBase}/pg/v4/payment/request.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        merchant_id: config.merchantId,
        amount: amountRials,
        callback_url: callbackUrl,
        description,
        metadata: {
          email: input.userEmail,
          order_id: orderId,
        },
      }),
    });

    const data = (await response.json()) as {
      data?: { code?: number; authority?: string };
      errors?: unknown;
    };

    if (!response.ok || data.data?.code !== 100 || !data.data?.authority) {
      throw new BillingError(
        'خطا در اتصال به درگاه زرین‌پال. لطفاً دقایقی دیگر تلاش کنید.',
        502,
        'zarinpal_request_failed',
      );
    }

    authority = data.data.authority;
    paymentUrl = `${config.apiBase}/pg/StartPay/${authority}`;
  } else {
    authority = `MOCK_${randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase()}`;
    paymentUrl = `${callbackUrl}?Authority=${encodeURIComponent(authority)}&Status=OK&sandbox=1`;
    sandboxSimulated = true;
  }

  try {
    await db.query(
      `INSERT INTO payment_orders (id, user_id, plan_id, order_type, amount_rials, credits_amount, gateway, authority, status, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'zarinpal', $7, 'pending', $8)`,
      [orderId, input.userId, planId, orderType, amountRials, creditsAmount, authority, idempotencyKey],
    );
  } catch (error) {
    if ((error as { code?: string }).code === '23505' && idempotencyKey) {
      const existing = await db.query<PaymentOrderRow>(
        `SELECT * FROM payment_orders WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1`,
        [input.userId, idempotencyKey],
      );

      const existingOrder = existing.rows[0];

      if (existingOrder) {
        return {
          orderId: existingOrder.id,
          authority: existingOrder.authority ?? '',
          paymentUrl: '',
          amountRials: Number(existingOrder.amount_rials),
          creditsAmount: existingOrder.credits_amount,
          sandboxSimulated: false,
          idempotentReuse: true,
        };
      }
    }

    throw error;
  }

  return {
    orderId,
    authority,
    paymentUrl,
    amountRials,
    creditsAmount,
    sandboxSimulated,
  };
}

export async function verifyZarinpalPaymentOrder(
  input: {
    authority: string;
    status?: string | null;
    userId?: string;
  },
  env?: RuntimeEnv,
): Promise<VerifyOrderResult> {
  const db = await ensureDatabaseReady(env);
  const config = getZarinpalConfig(env);

  return db.withTransaction(async (tx) => {
    const orderResult = await tx.query<PaymentOrderRow>(
      `SELECT * FROM payment_orders WHERE authority = $1 FOR UPDATE`,
      [input.authority],
    );

    const order = orderResult.rows[0];

    if (!order) {
      throw new BillingError('سفارش پرداخت با این کد رهگیری یافت نشد.', 404, 'order_not_found');
    }

    if (input.userId && order.user_id !== input.userId) {
      throw new BillingError('این تراکنش متعلق به حساب کاربری شما نیست.', 403, 'forbidden');
    }

    await tx.query(
      `INSERT INTO billing_reconciliation (id, order_id, state, gateway, authority, idempotency_key, attempts)
       VALUES ($1, $2, 'pending', $3, $4, $5, 1)
       ON CONFLICT (order_id) DO UPDATE SET attempts = billing_reconciliation.attempts + 1, checked_at = NOW()`,
      [randomUUID(), order.id, order.gateway, order.authority, order.idempotency_key ?? null],
    );

    if (order.status === 'paid') {
      await tx.query(
        `UPDATE billing_reconciliation SET state = 'paid', ref_id = $2, resolved_at = COALESCE(resolved_at, NOW()), checked_at = NOW() WHERE order_id = $1`,
        [order.id, order.ref_id],
      );

      const userRes = await tx.query<{ credit_balance: number }>(`SELECT credit_balance FROM users WHERE id = $1`, [
        order.user_id,
      ]);

      return {
        orderId: order.id,
        status: 'already_paid',
        refId: order.ref_id,
        creditsAdded: 0,
        newBalance: Number(userRes.rows[0]?.credit_balance ?? 0),
        messageFa: 'این پرداخت قبلاً تایید و اعتبار آن به حساب شما اضافه شده است.',
      };
    }

    if (input.status && input.status.toUpperCase() !== 'OK') {
      await tx.query(`UPDATE payment_orders SET status = 'cancelled' WHERE id = $1`, [order.id]);
      await tx.query(
        `UPDATE billing_reconciliation SET state = 'failed', last_error = $2, resolved_at = NOW(), checked_at = NOW() WHERE order_id = $1`,
        [order.id, 'gateway_cancelled'],
      );

      const userRes = await tx.query<{ credit_balance: number }>(`SELECT credit_balance FROM users WHERE id = $1`, [
        order.user_id,
      ]);

      return {
        orderId: order.id,
        status: 'failed',
        refId: null,
        creditsAdded: 0,
        newBalance: Number(userRes.rows[0]?.credit_balance ?? 0),
        messageFa: 'پرداخت توسط کاربر لغو شد یا ناموفق بود.',
      };
    }

    let refId = `SIM-${Date.now().toString().slice(-8)}`;

    const isMockAuthority = config.isSimulated && order.authority?.startsWith('MOCK_');

    if (!config.isSimulated && !isMockAuthority) {
      const response = await fetch(`${config.apiBase}/pg/v4/payment/verify.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          merchant_id: config.merchantId,
          amount: Number(order.amount_rials),
          authority: input.authority,
        }),
      });

      const data = (await response.json()) as {
        data?: { code?: number; ref_id?: number | string };
      };

      const code = data.data?.code;

      if (!response.ok || (code !== 100 && code !== 101)) {
        await tx.query(`UPDATE payment_orders SET status = 'failed' WHERE id = $1`, [order.id]);
        await tx.query(
          `UPDATE billing_reconciliation SET state = 'failed', last_error = $2, resolved_at = NOW(), checked_at = NOW() WHERE order_id = $1`,
          [order.id, 'gateway_verification_failed'],
        );

        const userRes = await tx.query<{ credit_balance: number }>(`SELECT credit_balance FROM users WHERE id = $1`, [
          order.user_id,
        ]);

        return {
          orderId: order.id,
          status: 'failed',
          refId: null,
          creditsAdded: 0,
          newBalance: Number(userRes.rows[0]?.credit_balance ?? 0),
          messageFa: 'تایید تراکنش از سوی درگاه زرین‌پال ناموفق بود.',
        };
      }

      refId = String(data.data?.ref_id ?? refId);
    }

    await tx.query(`UPDATE payment_orders SET status = 'paid', ref_id = $2, verified_at = NOW() WHERE id = $1`, [
      order.id,
      refId,
    ]);
    await tx.query(
      `UPDATE billing_reconciliation SET state = 'paid', ref_id = $2, resolved_at = NOW(), checked_at = NOW() WHERE order_id = $1`,
      [order.id, refId],
    );

    const updatedUser = await tx.query<{ credit_balance: number }>(
      `UPDATE users
       SET credit_balance = credit_balance + $2, updated_at = NOW()
       WHERE id = $1
       RETURNING credit_balance`,
      [order.user_id, order.credits_amount],
    );

    const newBalance = Number(updatedUser.rows[0].credit_balance);

    await tx.query(
      `INSERT INTO credit_ledger (id, user_id, amount, balance_after, kind, reference_id, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        randomUUID(),
        order.user_id,
        order.credits_amount,
        newBalance,
        order.order_type === 'plan' ? 'plan_purchase' : 'topup',
        order.id,
        `افزایش ${order.credits_amount} اعتبار پس از پرداخت موفق (شماره پیگیری: ${refId})`,
      ],
    );

    if (order.order_type === 'plan' && order.plan_id) {
      const planRes = await tx.query<{ duration_days: number }>(`SELECT duration_days FROM plans WHERE id = $1`, [
        order.plan_id,
      ]);

      const durationDays = Number(planRes.rows[0]?.duration_days || 30);

      await tx.query(`UPDATE subscriptions SET status = 'expired' WHERE user_id = $1 AND status = 'active'`, [
        order.user_id,
      ]);

      await tx.query(
        `INSERT INTO subscriptions (id, user_id, plan_id, status, starts_at, expires_at)
         VALUES ($1, $2, $3, 'active', NOW(), NOW() + ($4 || ' days')::interval)`,
        [randomUUID(), order.user_id, order.plan_id, String(durationDays)],
      );

      await tx.query(
        `INSERT INTO user_entitlements (id, user_id, entitlement, starts_at, expires_at, source, reference_id)
         VALUES
           ($1, $2, 'personal_api', NOW(), NOW() + ($3 || ' days')::interval, 'subscription', $4),
            ($5, $2, 'codex', NOW(), NOW() + ($3 || ' days')::interval, 'subscription', $4)
         ON CONFLICT (user_id, entitlement, reference_id) DO NOTHING`,
        [randomUUID(), order.user_id, String(durationDays), order.id, randomUUID()],
      );
    }

    return {
      orderId: order.id,
      status: 'paid',
      refId,
      creditsAdded: order.credits_amount,
      newBalance,
      messageFa: `پرداخت با موفقیت تایید شد و ${order.credits_amount} اعتبار به حساب شما اضافه گردید.`,
    };
  });
}
