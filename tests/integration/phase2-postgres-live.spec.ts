import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSession, getSessionFromRequest } from '~/lib/.server/auth/session';
import { authenticateUser, getActiveUserEntitlements, registerUser } from '~/lib/.server/auth/users';
import { adminGrantUserCredits, adminUpsertPlan, getAdminOverview } from '~/lib/.server/billing/admin-repo';
import {
  BillingError,
  getUserBillingSummary,
  listActivePlans,
  reserveCreditsForRequest,
  settleCreditReservation,
} from '~/lib/.server/billing/credits';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import {
  deleteServerProviderKey,
  getEffectiveServerEnvWithDbKeys,
  listServerProviderKeyStatuses,
  upsertServerProviderKey,
} from '~/lib/.server/billing/server-keys';
import { createZarinpalPaymentOrder, verifyZarinpalPaymentOrder } from '~/lib/.server/billing/zarinpal';
import { ensureDatabaseReady, resetDbBackend } from '~/lib/.server/db/client';
import {
  ChatRepoError,
  createUserChatWithNextId,
  createUserProject,
  deleteUserChat,
  deleteUserProject,
  duplicateUserChat,
  forkUserChat,
  getUserChat,
  listUserChats,
  listUserProjects,
  saveUserChat,
  updateUserChatProject,
  updateUserChatSnapshot,
  updateUserProject,
} from '~/lib/.server/persistence/chats-repo';

const LIVE_PG_URL = process.env.CODEART_TEST_PG_URL;

describe.skipIf(!LIVE_PG_URL)('Phase 2 Live PostgreSQL 16 Integration', () => {
  const env = {
    DATABASE_URL: LIVE_PG_URL,
    SESSION_SECRET: 'live-test-secret',
    CODEART_ADMIN_EMAIL: 'rootadmin@codeart.local',
    CODEART_ADMIN_PASSWORD: 'RootAdminPassword123!',
    CODEART_SIGNUP_BONUS_CREDITS: '50',
  };

  beforeAll(async () => {
    await resetDbBackend();
    await ensureDatabaseReady(env);
  });

  afterAll(async () => {
    await resetDbBackend();
  });

  it('boots migrations, seeds Persian plans and bootstrap admin account in real PostgreSQL', async () => {
    const plans = await listActivePlans(env);
    expect(plans.length).toBeGreaterThanOrEqual(3);
    expect(plans.map((p) => p.slug)).toEqual(expect.arrayContaining(['starter', 'pro', 'team-plus']));

    const admin = await authenticateUser({ email: 'rootadmin@codeart.local', password: 'RootAdminPassword123!' }, env);
    expect(admin.role).toBe('admin');

    // Admin has direct unlimited access without purchasing credits
    const reserve = await reserveCreditsForRequest(
      { userId: admin.id, estimatedCredits: 999, billedMode: 'credits' },
      env,
    );
    expect(reserve.exempt).toBe(true);
    expect(reserve.billedMode).toBe('admin_exempt');

    const settled = await settleCreditReservation(
      {
        reservation: reserve,
        provider: 'OpenAI',
        model: 'gpt-4o',
        promptTokens: 500,
        completionTokens: 400,
        totalTokens: 900,
      },
      env,
    );
    expect(settled.netCharged).toBe(0);
  });

  it('enforces concurrent SELECT FOR UPDATE credit safety without negative balance on PostgreSQL', async () => {
    const user = await registerUser(
      { email: `concurrent-${Date.now()}@example.com`, password: 'Password123!', name: 'کاربر همزمانی' },
      env,
    );
    expect(user.creditBalance).toBe(50);

    /*
     * Fire 10 concurrent reservations of up to 15 credits each against balance 50 ->
     * 3 full reservations (15x3=45) + 1 clamped partial reservation (5) = 50 total, remaining 6 fail cleanly
     */
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () =>
        reserveCreditsForRequest({ userId: user.id, estimatedCredits: 15, billedMode: 'credits' }, env).catch(
          (err) => err,
        ),
      ),
    );

    const successes = outcomes.filter((o) => !(o instanceof BillingError));
    const failures = outcomes.filter((o) => o instanceof BillingError);

    expect(successes.length).toBe(4);
    expect(failures.length).toBe(6);
    expect(successes.reduce((acc, item) => acc + item.reservedAmount, 0)).toBe(50);

    // Next reservation MUST fail cleanly because balance is exactly 0
    await expect(
      reserveCreditsForRequest({ userId: user.id, estimatedCredits: 10, billedMode: 'credits' }, env),
    ).rejects.toThrow(BillingError);

    // Settle all 4 reservations cleanly
    await Promise.all(
      successes.map((res) =>
        settleCreditReservation(
          {
            reservation: res,
            provider: 'Google',
            model: 'gemini-2.5-flash',
            promptTokens: 300,
            completionTokens: 200,
            totalTokens: 500,
          },
          env,
        ),
      ),
    );

    const summary = await getUserBillingSummary(user.id, env);
    expect(summary.usageLogs.length).toBe(4);
    expect(summary.ledger.length).toBeGreaterThanOrEqual(5);
  });

  it('handles sessions, Zarinpal checkout + idempotent verify, Admin grant & chat/project persistence in PostgreSQL', async () => {
    const alice = await registerUser(
      { email: `alice-${Date.now()}@example.com`, password: 'Password123!', name: 'آلیس' },
      env,
    );
    const bob = await registerUser(
      { email: `bob-${Date.now()}@example.com`, password: 'Password123!', name: 'باب' },
      env,
    );

    const session = await createSession(alice.id, 'web', env);

    const reqCtx = await getSessionFromRequest(
      new Request('http://127.0.0.1:5173/api/auth/me', {
        headers: { Cookie: `codeart_session=${encodeURIComponent(session.token)}` },
      }),
      env,
    );
    expect(reqCtx?.user.id).toBe(alice.id);

    // Zarinpal sandbox order + verify + idempotent retry
    const order = await createZarinpalPaymentOrder(
      {
        userId: alice.id,
        userEmail: alice.email,
        planSlug: 'pro',
        callbackBaseUrl: 'http://127.0.0.1:5173',
        idempotencyKey: `integration-order-${alice.id}`,
      },
      env,
    );

    const reusedOrder = await createZarinpalPaymentOrder(
      {
        userId: alice.id,
        userEmail: alice.email,
        planSlug: 'pro',
        callbackBaseUrl: 'http://127.0.0.1:5173',
        idempotencyKey: `integration-order-${alice.id}`,
      },
      env,
    );
    expect(reusedOrder.orderId).toBe(order.orderId);
    expect(reusedOrder.idempotentReuse).toBe(true);

    const paid = await verifyZarinpalPaymentOrder({ authority: order.authority, status: 'OK', userId: alice.id }, env);
    expect(paid.status).toBe('paid');
    expect(paid.newBalance).toBe(2050);

    const retryPaid = await verifyZarinpalPaymentOrder(
      { authority: order.authority, status: 'OK', userId: alice.id },
      env,
    );
    expect(retryPaid.status).toBe('already_paid');
    expect(retryPaid.newBalance).toBe(2050);

    // Project + Chat + Snapshot + Fork + Duplicate + Isolation
    const project = await createUserProject(alice.id, { name: 'پنل فروشگاهی' }, env);
    const projects = await listUserProjects(alice.id, env);
    expect(projects.some((p) => p.id === project.id)).toBe(true);

    const chat = await createUserChatWithNextId(
      {
        userId: alice.id,
        projectId: project.id,
        description: 'طراحی صفحه اول',
        messages: [
          { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'سلام' }] } as any,
          { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'سلام! چطور کمک کنم؟' }] } as any,
        ],
      },
      env,
    );

    await updateUserChatSnapshot(
      alice.id,
      chat.id,
      {
        chatIndex: 'm2',
        files: { '/home/project/App.tsx': { type: 'file', content: 'export default () => null;', isBinary: false } },
      },
      env,
    );

    const loaded = await getUserChat(alice.id, chat.urlId, env);
    expect(loaded?.snapshot?.files['/home/project/App.tsx']).toBeDefined();
    expect((await listUserChats(alice.id, env)).length).toBe(1);

    // Bob cannot view or overwrite Alice's chat
    expect(await getUserChat(bob.id, chat.id, env)).toBeNull();
    await expect(saveUserChat({ userId: bob.id, id: chat.id, messages: [] }, env)).rejects.toThrow(ChatRepoError);

    const forked = await forkUserChat(alice.id, chat.id, 'm1', env);
    const dup = await duplicateUserChat(alice.id, chat.id, env);
    expect((await listUserChats(alice.id, env)).length).toBe(3);

    // Project rename, chat reassignment & safe project deletion (keeps chat)
    const renamedProject = await updateUserProject(alice.id, project.id, { name: 'پنل فروشگاهی نسخه ۲' }, env);
    expect(renamedProject.name).toBe('پنل فروشگاهی نسخه ۲');
    await updateUserChatProject(alice.id, dup.id, null, env);
    expect((await getUserChat(alice.id, dup.id, env))?.projectId).toBeNull();
    await deleteUserProject(alice.id, project.id, env);
    expect((await getUserChat(alice.id, chat.id, env))?.projectId).toBeNull();

    await deleteUserChat(alice.id, forked.id, env);
    await deleteUserChat(alice.id, dup.id, env);
    expect((await listUserChats(alice.id, env)).length).toBe(1);

    // Admin overview, credit grant & plan creation
    const admin = await authenticateUser({ email: 'rootadmin@codeart.local', password: 'RootAdminPassword123!' }, env);
    await adminGrantUserCredits({ targetUserId: bob.id, deltaCredits: 25, adminUserId: admin.id }, env);

    const testPlanSlug = `vip-gold-${Date.now()}`;

    const createdPlan = await adminUpsertPlan(
      {
        slug: testPlanSlug,
        nameFa: 'طلایی ویژه',
        descriptionFa: 'پلن تست ادمین',
        priceRials: 9900000,
        monthlyCredits: 4500,
        durationDays: 30,
        isActive: true,
        features: ['۴۵۰۰ اعتبار ماهانه'],
      },
      env,
    );
    expect(createdPlan.slug).toBe(testPlanSlug);

    const overview = await getAdminOverview(env);
    expect(overview.stats.totalUsers).toBeGreaterThanOrEqual(3);
    expect(overview.plans.some((p) => p.slug === testPlanSlug)).toBe(true);

    // Admin server provider API key encryption, injection & web BYOK zero-credit exemption
    const testServerOpenAiKey = ['sk', 'live-admin-db', 'abcdef123456'].join('-');
    await upsertServerProviderKey({ provider: 'OpenAI', apiKey: testServerOpenAiKey, adminUserId: admin.id }, env);

    const effectiveEnv = await getEffectiveServerEnvWithDbKeys(env);
    expect(effectiveEnv.OPENAI_API_KEY).toBe(testServerOpenAiKey);

    const statuses = await listServerProviderKeyStatuses(env);
    const openAiStatus = statuses.find((s) => s.provider === 'OpenAI');
    expect(openAiStatus?.configured).toBe(true);
    expect(openAiStatus?.source).toBe('database');

    const bobSession = await createSession(bob.id, 'web', env);
    const db = await ensureDatabaseReady(env);
    await db.query(
      `INSERT INTO user_entitlements (id, user_id, entitlement, starts_at, expires_at, source, reference_id)
       VALUES ($1, $2, 'personal_api', NOW(), NOW() + INTERVAL '1 day', 'test', $3)`,
      [randomUUID(), bob.id, `byok-${Date.now()}`],
    );

    const webByokReq = new Request('http://127.0.0.1:5173/api/chat', {
      headers: {
        Cookie: `codeart_session=${encodeURIComponent(bobSession.token)}; apiKeys=${encodeURIComponent(JSON.stringify({ OpenAI: 'sk-user-personal-123456' }))}`,
      },
    });
    const byokGuard = await prepareGuardedLlmExecution({
      request: webByokReq,
      env,
      provider: 'OpenAI',
      model: 'gpt-4o',
    });
    expect(byokGuard).not.toBeInstanceOf(Response);

    if (!(byokGuard instanceof Response)) {
      expect(byokGuard.billedMode).toBe('byok');
      expect(byokGuard.apiKeys.OpenAI).toBe('sk-user-personal-123456');
      expect(byokGuard.serverEnv.OPENAI_API_KEY).toBe(testServerOpenAiKey);
    }

    await deleteServerProviderKey('OpenAI', env);

    const afterDeleteStatuses = await listServerProviderKeyStatuses(env);
    expect(afterDeleteStatuses.find((s) => s.provider === 'OpenAI')?.source).not.toBe('database');
  });

  it('enforces owner-scoped and expiry-aware entitlements in real PostgreSQL', async () => {
    const owner = await registerUser(
      { email: `entitlement-owner-${Date.now()}@example.com`, password: 'Password123!', name: 'مالک entitlement' },
      env,
    );
    const other = await registerUser(
      { email: `entitlement-other-${Date.now()}@example.com`, password: 'Password123!', name: 'کاربر دیگر' },
      env,
    );

    const db = await ensureDatabaseReady(env);

    await db.query(
      `INSERT INTO user_entitlements (id, user_id, entitlement, starts_at, expires_at, source, reference_id)
       VALUES
         ($1, $2, 'codex', NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day', 'test', $3),
         ($4, $2, 'personal_api', NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day', 'test', $5),
         ($6, $7, 'codex', NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 day', 'test', $8)`,
      [
        randomUUID(),
        owner.id,
        'ent-owner-codex',
        randomUUID(),
        'ent-owner-expired',
        randomUUID(),
        other.id,
        'ent-other-codex',
      ],
    );

    await expect(getActiveUserEntitlements(owner.id, env)).resolves.toEqual({ personalApi: false, codex: true });
    await expect(getActiveUserEntitlements(other.id, env)).resolves.toEqual({ personalApi: false, codex: true });
  });
});
