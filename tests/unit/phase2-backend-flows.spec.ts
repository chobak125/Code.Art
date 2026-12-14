import { beforeEach, describe, expect, it } from 'vitest';
import { createSession, getSessionFromRequest } from '~/lib/.server/auth/session';
import { authenticateUser, AuthError, registerUser } from '~/lib/.server/auth/users';
import { adminGrantUserCredits, adminUpdateUserAccount } from '~/lib/.server/billing/admin-repo';
import { BillingError, reserveCreditsForRequest, settleCreditReservation } from '~/lib/.server/billing/credits';
import { createZarinpalPaymentOrder, verifyZarinpalPaymentOrder } from '~/lib/.server/billing/zarinpal';
import { resetDbBackend, setDbBackendForTesting } from '~/lib/.server/db/client';
import type { DbBackend, DbExecutor, DbQueryResult } from '~/lib/.server/db/types';
import {
  ChatRepoError,
  createUserChatWithNextId,
  duplicateUserChat,
  forkUserChat,
  getUserChat,
  saveUserChat,
  updateUserChatSnapshot,
} from '~/lib/.server/persistence/chats-repo';

/**
 * Lightweight stateful in-memory DbBackend simulating PostgreSQL row locking & constraints
 * so core Phase 2 auth, atomic billing, Zarinpal idempotency, Admin, and chat isolation
 * flows are deterministically verified in fast unit CI runs.
 */
class InMemoryPgBackend implements DbBackend {
  users: any[] = [];
  sessions: any[] = [];
  plans: any[] = [];
  subscriptions: any[] = [];
  userEntitlements: any[] = [];
  creditLedger: any[] = [];
  usageLogs: any[] = [];
  paymentOrders: any[] = [];
  chats: any[] = [];
  messages: any[] = [];
  private _lock: Promise<void> = Promise.resolve();

  async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (
      sql.startsWith('CREATE TABLE') ||
      sql.startsWith('CREATE INDEX') ||
      sql.startsWith('CREATE UNIQUE INDEX') ||
      sql.startsWith('ALTER TABLE') ||
      sql.includes('schema_migrations')
    ) {
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('INSERT INTO plans')) {
      const [id, slug, name_fa, description_fa, price_rials, monthly_credits, duration_days, featuresJson, sort_order] =
        params as any[];

      if (!this.plans.some((p) => p.slug === slug)) {
        this.plans.push({
          id,
          slug,
          name_fa,
          description_fa,
          price_rials,
          monthly_credits,
          duration_days,
          is_active: true,
          features_json: JSON.parse(featuresJson),
          sort_order,
          created_at: new Date(),
        });
      }

      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('SELECT id, role FROM users WHERE LOWER(email)')) {
      const email = String(params[0]).toLowerCase();
      const rows = this.users.filter((u) => u.email.toLowerCase() === email).map((u) => ({ id: u.id, role: u.role }));

      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('SELECT id FROM users WHERE LOWER(email)')) {
      const email = String(params[0]).toLowerCase();
      const rows = this.users.filter((u) => u.email.toLowerCase() === email).map((u) => ({ id: u.id }));

      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('SELECT * FROM users WHERE LOWER(email)')) {
      const email = String(params[0]).toLowerCase();
      const rows = this.users.filter((u) => u.email.toLowerCase() === email);

      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('SELECT * FROM users WHERE id = $1')) {
      const rows = this.users.filter((u) => u.id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('SELECT credit_balance FROM users WHERE id = $1')) {
      const rows = this.users.filter((u) => u.id === params[0]).map((u) => ({ credit_balance: u.credit_balance }));
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO users')) {
      const [id, email, password_hash, name, role, credit_balance] = params as any[];

      if (this.users.some((u) => u.email.toLowerCase() === String(email).toLowerCase())) {
        const err: any = new Error('duplicate');
        err.code = '23505';
        throw err;
      }

      const row = {
        id,
        email,
        password_hash,
        name,
        role,
        credit_balance: Number(credit_balance),
        is_active: true,
        created_at: new Date(),
        updated_at: new Date(),
      };
      this.users.push(row);

      return { rows: [row] as T[], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE users SET credit_balance = credit_balance - $2')) {
      const [id, delta] = params as [string, number];
      const user = this.users.find((u) => u.id === id);

      if (!user || user.credit_balance < delta) {
        return { rows: [], rowCount: 0 };
      }

      user.credit_balance -= delta;
      user.updated_at = new Date();

      return { rows: [{ credit_balance: user.credit_balance }] as T[], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE users SET credit_balance = credit_balance + $2')) {
      const [id, delta] = params as [string, number];
      const user = this.users.find((u) => u.id === id);

      if (!user) {
        return { rows: [], rowCount: 0 };
      }

      user.credit_balance += delta;
      user.updated_at = new Date();

      return { rows: [{ credit_balance: user.credit_balance }] as T[], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE users SET credit_balance = $2')) {
      const [id, nextBal] = params as [string, number];
      const user = this.users.find((u) => u.id === id);

      if (!user) {
        return { rows: [], rowCount: 0 };
      }

      user.credit_balance = nextBal;
      user.updated_at = new Date();

      return { rows: [user] as T[], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE users SET role = COALESCE')) {
      const [id, role, isActive] = params as [string, string | null, boolean | null];
      const user = this.users.find((u) => u.id === id);

      if (!user) {
        return { rows: [], rowCount: 0 };
      }

      if (role !== null) {
        user.role = role;
      }

      if (isActive !== null) {
        user.is_active = isActive;
      }

      return { rows: [user] as T[], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO credit_ledger')) {
      const [id, user_id, amount, balance_after, kind, reference_id, description] = params as any[];
      const row = { id, user_id, amount, balance_after, kind, reference_id, description, created_at: new Date() };
      this.creditLedger.push(row);

      return { rows: [row] as T[], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO user_entitlements')) {
      const [personalId, userId, , referenceId, codexId] = params as any[];
      this.userEntitlements.push(
        { id: personalId, user_id: userId, entitlement: 'personal_api', reference_id: referenceId },
        { id: codexId, user_id: userId, entitlement: 'codex', reference_id: referenceId },
      );

      return { rows: [], rowCount: 2 };
    }

    if (sql.startsWith('INSERT INTO billing_reconciliation')) {
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE billing_reconciliation')) {
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('SELECT entitlement FROM user_entitlements')) {
      const rows = this.userEntitlements.filter((row) => row.user_id === params[0]);
      return { rows: rows.map((row) => ({ entitlement: row.entitlement })) as T[], rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO usage_logs')) {
      const [
        id,
        user_id,
        chat_id,
        provider,
        model,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        credit_cost,
        billed_mode,
      ] = params as any[];
      const row = {
        id,
        user_id,
        chat_id,
        provider,
        model,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        credit_cost,
        billed_mode,
        created_at: new Date(),
      };
      this.usageLogs.push(row);

      return { rows: [row] as T[], rowCount: 1 };
    }

    if (sql.startsWith('SELECT status, actual_cost, net_charged FROM billing_settlements')) {
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('INSERT INTO billing_settlements')) {
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE billing_settlements SET status')) {
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('SELECT id, duration_days FROM plans WHERE slug')) {
      const row = this.plans.find((p) => p.slug === 'starter');
      return { rows: row ? ([row] as T[]) : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('SELECT * FROM plans WHERE slug = $1')) {
      const row = this.plans.find((p) => p.slug === params[0] && p.is_active);
      return { rows: row ? ([row] as T[]) : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('SELECT duration_days FROM plans WHERE id = $1')) {
      const row = this.plans.find((p) => p.id === params[0]);
      return { rows: row ? ([{ duration_days: row.duration_days }] as T[]) : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE subscriptions SET status')) {
      for (const s of this.subscriptions) {
        if (s.user_id === params[0] && s.status === 'active') {
          s.status = 'expired';
        }
      }

      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO subscriptions')) {
      const [id, user_id, plan_id] = params as any[];
      this.subscriptions.push({ id, user_id, plan_id, status: 'active', expires_at: new Date(Date.now() + 86400_000) });

      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO sessions')) {
      const [id, token_hash, user_id, client_type, expires_at] = params as any[];
      this.sessions.push({ id, token_hash, user_id, client_type, expires_at: new Date(expires_at) });

      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('SELECT u.*, s.id AS session_id')) {
      const sess = this.sessions.find(
        (s) => s.token_hash === params[0] && new Date(s.expires_at).getTime() > Date.now(),
      );

      if (!sess) {
        return { rows: [], rowCount: 0 };
      }

      const user = this.users.find((u) => u.id === sess.user_id && u.is_active);

      if (!user) {
        return { rows: [], rowCount: 0 };
      }

      return {
        rows: [
          { ...user, session_id: sess.id, session_client_type: sess.client_type, session_expires_at: sess.expires_at },
        ] as T[],
        rowCount: 1,
      };
    }

    if (sql.startsWith('UPDATE sessions SET last_seen_at')) {
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO payment_orders')) {
      const [id, user_id, plan_id, order_type, amount_rials, credits_amount, authority] = params as any[];

      const row = {
        id,
        user_id,
        plan_id,
        order_type,
        amount_rials,
        credits_amount,
        gateway: 'zarinpal',
        authority,
        ref_id: null,
        status: 'pending',
        created_at: new Date(),
        verified_at: null,
      };
      this.paymentOrders.push(row);

      return { rows: [row] as T[], rowCount: 1 };
    }

    if (sql.startsWith('SELECT * FROM payment_orders WHERE authority = $1')) {
      const rows = this.paymentOrders.filter((o) => o.authority === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith("UPDATE payment_orders SET status = 'paid'")) {
      const [id, refId] = params as [string, string];
      const o = this.paymentOrders.find((row) => row.id === id);

      if (o) {
        o.status = 'paid';
        o.ref_id = refId;
        o.verified_at = new Date();
      }

      return { rows: [], rowCount: o ? 1 : 0 };
    }

    if (
      sql.startsWith("UPDATE payment_orders SET status = 'cancelled'") ||
      sql.startsWith("UPDATE payment_orders SET status = 'failed'")
    ) {
      const o = this.paymentOrders.find((row) => row.id === params[0]);

      if (o) {
        o.status = sql.includes('cancelled') ? 'cancelled' : 'failed';
      }

      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('SELECT url_id FROM chats WHERE user_id = $1')) {
      const rows = this.chats.filter((c) => c.user_id === params[0]).map((c) => ({ url_id: c.url_id }));
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('SELECT * FROM chats WHERE id = $1')) {
      const rows = this.chats.filter((c) => c.id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('SELECT * FROM chats WHERE user_id = $1 AND (id = $2 OR url_id = $2)')) {
      const rows = this.chats.filter((c) => c.user_id === params[0] && (c.id === params[1] || c.url_id === params[1]));
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO chats')) {
      const [id, user_id, project_id, url_id, description, metadataStr, snapshotStr] = params as any[];

      const row = {
        id,
        user_id,
        project_id,
        url_id,
        description,
        metadata_json: metadataStr ? JSON.parse(metadataStr) : null,
        snapshot_json: snapshotStr ? JSON.parse(snapshotStr) : null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      this.chats.push(row);

      return { rows: [row] as T[], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE chats SET snapshot_json')) {
      const [userId, mixedId, snapshotStr] = params as [string, string, string];
      const chat = this.chats.find((c) => c.user_id === userId && (c.id === mixedId || c.url_id === mixedId));

      if (!chat) {
        return { rows: [], rowCount: 0 };
      }

      chat.snapshot_json = JSON.parse(snapshotStr);
      chat.updated_at = new Date();

      return { rows: [chat] as T[], rowCount: 1 };
    }

    if (sql.startsWith('SELECT id FROM chats WHERE user_id = $1 AND (id = $2 OR url_id = $2)')) {
      const [userId, mixedId] = params as [string, string];
      const chat = this.chats.find((c) => c.user_id === userId && (c.id === mixedId || c.url_id === mixedId));

      return { rows: (chat ? [{ id: chat.id }] : []) as T[], rowCount: chat ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO chat_snapshots')) {
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('SELECT message_id, snapshot_json FROM chat_snapshots')) {
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('DELETE FROM messages WHERE chat_id = $1')) {
      this.messages = this.messages.filter((m) => m.chat_id !== params[0]);
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO messages')) {
      const [id, chat_id, sort_order, role, contentStr] = params as any[];
      const row = { id, chat_id, sort_order, role, content_json: JSON.parse(contentStr), created_at: new Date() };
      this.messages.push(row);

      return { rows: [row] as T[], rowCount: 1 };
    }

    if (sql.startsWith('SELECT * FROM messages WHERE chat_id = $1')) {
      const rows = this.messages.filter((m) => m.chat_id === params[0]).sort((a, b) => a.sort_order - b.sort_order);
      return { rows: rows as T[], rowCount: rows.length };
    }

    throw new Error(`Unhandled SQL in InMemoryPgBackend: ${sql}`);
  }

  async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const previous = this._lock;

    let release!: () => void;
    this._lock = new Promise<void>((res) => {
      release = res;
    });
    await previous;

    try {
      return await fn(this);
    } finally {
      release();
    }
  }

  async close(): Promise<void> {}
}

describe('Phase 2 Auth, Atomic Credits, Zarinpal, Admin & Chat Persistence Flows', () => {
  let backend: InMemoryPgBackend;

  beforeEach(async () => {
    await resetDbBackend();
    backend = new InMemoryPgBackend();
    setDbBackendForTesting(backend);
  });

  it('registers user with signup bonus, prevents duplicate email, and authenticates sessions', async () => {
    const user = await registerUser(
      { email: 'Dev@Example.com', password: 'Password123', name: 'توسعه‌دهنده' },
      { CODEART_SIGNUP_BONUS_CREDITS: '120' },
    );

    expect(user.email).toBe('dev@example.com');
    expect(user.creditBalance).toBe(120);
    expect(user.role).toBe('user');

    await expect(registerUser({ email: 'dev@example.com', password: 'Password123', name: 'تکراری' })).rejects.toThrow(
      AuthError,
    );

    const authUser = await authenticateUser({ email: 'dev@example.com', password: 'Password123' });
    expect(authUser.id).toBe(user.id);

    const desktopSess = await createSession(user.id, 'desktop');

    const resolved = await getSessionFromRequest(
      new Request('http://localhost/api/auth/me', {
        headers: { Authorization: `Bearer ${desktopSess.token}` },
      }),
    );

    expect(resolved?.clientType).toBe('desktop');
    expect(resolved?.user.id).toBe(user.id);
  });

  it('prevents negative balances under concurrent requests and exempts admins while logging usage', async () => {
    const user = await registerUser(
      { email: 'credit@example.com', password: 'Password123', name: 'کاربر اعتبار' },
      { CODEART_SIGNUP_BONUS_CREDITS: '15' },
    );

    // Concurrent reservations requesting 10 each against balance 15 -> only 15 can ever be reserved!
    const [r1, r2, r3] = await Promise.all([
      reserveCreditsForRequest({ userId: user.id, estimatedCredits: 10, billedMode: 'credits' }).catch((e) => e),
      reserveCreditsForRequest({ userId: user.id, estimatedCredits: 10, billedMode: 'credits' }).catch((e) => e),
      reserveCreditsForRequest({ userId: user.id, estimatedCredits: 10, billedMode: 'credits' }).catch((e) => e),
    ]);

    expect(r1 instanceof BillingError).toBe(false);
    expect(r2 instanceof BillingError).toBe(false);
    expect(r3 instanceof BillingError).toBe(true); // 3rd blocked because balance reached 0!
    expect(backend.users.find((u) => u.id === user.id).credit_balance).toBe(0);

    // Failed 0-token call refunds reservation cleanly
    const settledFailed = await settleCreditReservation({
      reservation: r2,
      provider: 'OpenAI',
      model: 'gpt-4o',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      failed: true,
    });
    expect(settledFailed.netCharged).toBe(0);
    expect(settledFailed.balanceAfterSettle).toBe(5);

    // Grant admin role and verify Admin is exempt from credits while usage is recorded
    await adminUpdateUserAccount({ targetUserId: user.id, role: 'admin' });

    const adminReserve = await reserveCreditsForRequest({
      userId: user.id,
      estimatedCredits: 50,
      billedMode: 'credits',
    });

    expect(adminReserve.exempt).toBe(true);
    expect(adminReserve.billedMode).toBe('admin_exempt');

    const adminSettled = await settleCreditReservation({
      reservation: adminReserve,
      provider: 'Anthropic',
      model: 'claude-3-5-sonnet',
      promptTokens: 2000,
      completionTokens: 1000,
      totalTokens: 3000,
    });

    expect(adminSettled.netCharged).toBe(0);
    expect(backend.usageLogs.some((l) => l.billed_mode === 'admin_exempt' && l.total_tokens === 3000)).toBe(true);
  });

  it('creates Zarinpal sandbox order, verifies payment once, and handles double-verify idempotently', async () => {
    const user = await registerUser(
      { email: 'buyer@example.com', password: 'Password123', name: 'خریدار' },
      { CODEART_SIGNUP_BONUS_CREDITS: '50' },
    );

    const order = await createZarinpalPaymentOrder({
      userId: user.id,
      userEmail: user.email,
      planSlug: 'pro',
      callbackBaseUrl: 'http://localhost:5173',
    });

    expect(order.sandboxSimulated).toBe(true);
    expect(order.creditsAmount).toBe(2000);

    const firstVerify = await verifyZarinpalPaymentOrder({
      authority: order.authority,
      status: 'OK',
      userId: user.id,
    });

    expect(firstVerify.status).toBe('paid');
    expect(firstVerify.newBalance).toBe(2050);

    // Idempotent second verification MUST NOT credit again!
    const secondVerify = await verifyZarinpalPaymentOrder({
      authority: order.authority,
      status: 'OK',
      userId: user.id,
    });

    expect(secondVerify.status).toBe('already_paid');
    expect(secondVerify.creditsAdded).toBe(0);
    expect(secondVerify.newBalance).toBe(2050);

    // Admin grant credits audit trail works
    const afterAdminGrant = await adminGrantUserCredits({
      targetUserId: user.id,
      deltaCredits: 300,
      adminUserId: 'admin-1',
    });
    expect(afterAdminGrant.creditBalance).toBe(2350);
  });

  it('persists chats, snapshots, forks, duplicates and enforces strict per-user ownership isolation', async () => {
    const userA = await registerUser({ email: 'alice@example.com', password: 'Password123', name: 'آلیس' });
    const userB = await registerUser({ email: 'bob@example.com', password: 'Password123', name: 'باب' });

    const created = await createUserChatWithNextId({
      userId: userA.id,
      description: 'فروشگاه آنلاین فارسی',
      messages: [
        { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'یک فروشگاه بساز' }] } as any,
        { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'انجام شد' }] } as any,
      ],
    });

    await updateUserChatSnapshot(userA.id, created.id, {
      chatIndex: 'm2',
      files: { '/home/project/index.ts': { type: 'file', content: 'console.log("ok")', isBinary: false } },
    });

    const loadedA = await getUserChat(userA.id, created.urlId);
    expect(loadedA?.messages.length).toBe(2);
    expect(loadedA?.snapshot?.files['/home/project/index.ts']).toBeDefined();

    // User B cannot read or overwrite User A's chat
    expect(await getUserChat(userB.id, created.id)).toBeNull();
    await expect(saveUserChat({ userId: userB.id, id: created.id, messages: [] })).rejects.toThrow(ChatRepoError);

    const forked = await forkUserChat(userA.id, created.id, 'm1');
    const forkedChat = await getUserChat(userA.id, forked.id);
    expect(forkedChat?.messages.length).toBe(1);

    const dup = await duplicateUserChat(userA.id, created.id);
    const dupChat = await getUserChat(userA.id, dup.id);
    expect(dupChat?.snapshot?.files['/home/project/index.ts']).toBeDefined();
  });
});
