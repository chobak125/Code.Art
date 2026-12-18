import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action } from '~/routes/api.plan.section';
import { splitPlanSections } from '~/lib/orchestrator/plan-sections';
import type { PlanModelChannel } from '~/lib/.server/llm/plan-model';

/**
 * Phase 15 — the section-comment route.
 *
 * `plan-sections.spec.ts` proves the merge is byte-safe. This suite proves the
 * **contract around it**: which request never reaches the model, which response
 * never reaches the database, and that the bytes a user previews are exactly the
 * bytes a commit stores. Those are the security- and cost-relevant edges of the
 * feature, and they are only observable through the route.
 */

const mocks = vi.hoisted(() => ({
  resolveWorkspaceOwner: vi.fn(),
  isDatabaseConfigured: vi.fn(),
  checkIpRateLimit: vi.fn(),
  checkScopedRateLimit: vi.fn(),
  rateLimitResponse: vi.fn(),
  getCurrentPlanRevision: vi.fn(),
  savePlanRevision: vi.fn(),
  openPlanModelChannel: vi.fn(),
  loadPlanWorkspaceContext: vi.fn(),
}));

vi.mock('~/lib/.server/runtime/workspace-auth', () => ({
  resolveWorkspaceOwner: mocks.resolveWorkspaceOwner,
}));

vi.mock('~/lib/.server/db/client', () => ({
  isDatabaseConfigured: mocks.isDatabaseConfigured,
}));

vi.mock('~/lib/.server/api/rate-limit', () => ({
  checkIpRateLimit: mocks.checkIpRateLimit,
  checkScopedRateLimit: mocks.checkScopedRateLimit,
  rateLimitResponse: mocks.rateLimitResponse,
  getTrustedClientIP: () => '203.0.113.9',
}));

vi.mock('~/lib/.server/persistence/plan-repo', () => ({
  getCurrentPlanRevision: mocks.getCurrentPlanRevision,
  savePlanRevision: mocks.savePlanRevision,
}));

vi.mock('~/lib/.server/llm/plan-model', () => ({
  openPlanModelChannel: mocks.openPlanModelChannel,
}));

vi.mock('~/lib/.server/llm/plan-workspace-context', () => ({
  loadPlanWorkspaceContext: mocks.loadPlanWorkspaceContext,
}));

const MARKDOWN = [
  '# سامانه رزرو کلینیک',
  '',
  'نوبت‌دهی آنلاین با پیامک یادآوری.',
  '',
  '## دامنه و کاربران',
  '',
  '- کاربر مهمان بدون ورود نوبت می‌گیرد.',
  '- منشی تقویم روزانه را مدیریت می‌کند.',
  '',
  '## داده و مدل',
  '',
  '- جدول `appointments` با وضعیت تأییدشده.',
].join('\n');

const TITLE_ID = 's1-سامانه-رزرو-کلینیک';
const SCOPE_ID = 's2-دامنه-و-کاربران';

const REVISED_SCOPE = [
  '## دامنه و کاربران',
  '',
  '- کاربر مهمان با لینک پزشک نوبت می‌گیرد.',
  '- منشی تقویم هفته را مدیریت می‌کند.',
  '- پزشک برنامهٔ خود را می‌بیند.',
].join('\n');

function currentRevision(overrides: Record<string, unknown> = {}) {
  return {
    id: 'row-1',
    ownerKey: 'owner-a',
    workspaceId: 'ws-a',
    planId: 'plan-a',
    revision: 4,
    title: 'سامانه رزرو کلینیک',
    markdown: MARKDOWN,
    originalPrompt: 'یک سامانه رزرو نوبت کلینیک بساز',
    status: 'draft',
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...overrides,
  };
}

function fakeChannel(completions: Array<string | { error: string; status: number; code: string }>) {
  const prompts: string[] = [];
  let call = 0;

  const channel = {
    source: 'llm',
    model: 'test-model',
    complete: vi.fn(async ({ prompt }: { prompt: string }) => {
      prompts.push(prompt);
      const next = completions[call++] ?? completions.at(-1);

      if (typeof next === 'string') {
        return { ok: true as const, text: next, modelUsed: 'test-model', truncated: false };
      }

      return { ok: false as const, ...next };
    }),
    completeText: vi.fn(async () => null),
    settle: vi.fn(async () => undefined),
  } as unknown as PlanModelChannel & { settle: ReturnType<typeof vi.fn> };

  return { channel, prompts, calls: () => channel.complete as unknown as ReturnType<typeof vi.fn> };
}

function createRequest(body: unknown, init?: { method?: string; raw?: string }) {
  const method = init?.method ?? 'POST';

  return new Request('http://localhost/api/plan/section', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'GET' ? null : (init?.raw ?? JSON.stringify(body)),
  });
}

async function runRequest(body: unknown, init?: { method?: string; raw?: string }) {
  return action({
    request: createRequest(body, init),
    context: { cloudflare: { env: {} } },
    params: {},
  } as never);
}

async function readJson(response: Response) {
  return (await response.json()) as Record<string, any>;
}

function allowEverything() {
  mocks.resolveWorkspaceOwner.mockResolvedValue({ ownerKey: 'owner-a', userId: 'user-a' });
  mocks.isDatabaseConfigured.mockReturnValue(true);
  mocks.checkIpRateLimit.mockReturnValue({ allowed: true });
  mocks.checkScopedRateLimit.mockReturnValue({ allowed: true });
  mocks.rateLimitResponse.mockImplementation(() => new Response('limited', { status: 429 }));
  mocks.loadPlanWorkspaceContext.mockResolvedValue(undefined);
}

beforeEach(() => {
  vi.resetAllMocks();
  allowEverything();
  mocks.getCurrentPlanRevision.mockResolvedValue(currentRevision());
  mocks.savePlanRevision.mockImplementation(async (input: Record<string, unknown>) => ({
    ...currentRevision({ revision: 5 }),
    title: input.title,
    markdown: input.markdown,
  }));
});

describe('section route — requests that must never reach the model', () => {
  it('refuses a non-POST before reading the body or the database', async () => {
    const response = await runRequest({}, { method: 'GET' });

    expect(response.status).toBe(405);
    expect(mocks.getCurrentPlanRevision).not.toHaveBeenCalled();
    expect(mocks.openPlanModelChannel).not.toHaveBeenCalled();
  });

  it('refuses an unauthenticated owner resolution without any work', async () => {
    mocks.resolveWorkspaceOwner.mockResolvedValue(Response.json({ ok: false, code: 'unauthorized' }, { status: 401 }));

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'شفاف‌ترش کن',
    });

    expect(response.status).toBe(401);
    expect(mocks.getCurrentPlanRevision).not.toHaveBeenCalled();
  });

  it('refuses an unparsable body and a body that breaks the schema with 400', async () => {
    const malformed = await runRequest(null, { raw: '{not json' });

    expect(malformed.status).toBe(400);
    expect(await readJson(malformed)).toMatchObject({ ok: false, code: 'invalid_request' });

    /* `revise` without a comment has nothing to act on. */
    const missingComment = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
    });

    expect(missingComment.status).toBe(400);
    expect(mocks.openPlanModelChannel).not.toHaveBeenCalled();
  });

  it('reports the database being unconfigured instead of editing in memory', async () => {
    mocks.isDatabaseConfigured.mockReturnValue(false);

    const response = await runRequest({
      mode: 'commit',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      revisedSection: REVISED_SCOPE,
    });

    expect(response.status).toBe(503);
    expect(await readJson(response)).toMatchObject({ code: 'database_unavailable' });
    expect(mocks.savePlanRevision).not.toHaveBeenCalled();
  });

  it('fails closed on the per-owner budget before opening a model channel', async () => {
    mocks.checkScopedRateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 30 });

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'شفاف‌ترش کن',
    });

    expect(response.status).toBe(429);
    expect(mocks.openPlanModelChannel).not.toHaveBeenCalled();
  });

  it('rejects a stale base revision instead of rewriting the wrong document', async () => {
    mocks.getCurrentPlanRevision.mockResolvedValue(currentRevision({ revision: 7 }));

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'شفاف‌ترش کن',
    });

    expect(response.status).toBe(409);
    expect(await readJson(response)).toMatchObject({ code: 'plan_revision_stale' });

    /* The point of the check: not one token was spent on a doomed revision. */
    expect(mocks.openPlanModelChannel).not.toHaveBeenCalled();
    expect(mocks.savePlanRevision).not.toHaveBeenCalled();
  });

  it('treats a repository read failure as "no such plan", never as an empty plan', async () => {
    mocks.getCurrentPlanRevision.mockRejectedValue(new Error('connection lost'));

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'شفاف‌ترش کن',
    });

    expect(response.status).toBe(404);
    expect(await readJson(response)).toMatchObject({ code: 'plan_not_found' });
  });

  it('rejects a section id that is not in the current revision', async () => {
    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: 's9-بخش-ساختگی',
      comment: 'شفاف‌ترش کن',
    });

    expect(response.status).toBe(409);
    expect(await readJson(response)).toMatchObject({ code: 'plan_section_not_found' });
    expect(mocks.openPlanModelChannel).not.toHaveBeenCalled();
  });
});

describe('section route — preview stores nothing', () => {
  it('returns the merged preview, the untouched ids and writes no revision', async () => {
    const { channel, prompts } = fakeChannel([REVISED_SCOPE]);

    mocks.openPlanModelChannel.mockResolvedValue({ ok: true, channel });

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'نقش پزشک را هم اضافه کن',
    });

    expect(response.status).toBe(200);

    const body = await readJson(response);
    const expectedSections = splitPlanSections(MARKDOWN);

    expect(body).toMatchObject({
      ok: true,
      mode: 'preview',
      planId: 'plan-a',
      baseRevision: 4,
      changedSections: 1,
    });
    expect(body.section).toMatchObject({
      id: SCOPE_ID,
      heading: 'دامنه و کاربران',
      level: 2,
      previousText: expect.stringContaining('## دامنه و کاربران'),
      revisedText: REVISED_SCOPE,
    });
    expect(body.untouchedSectionIds).toEqual(expectedSections.map((s) => s.id).filter((id) => id !== SCOPE_ID));
    expect(mocks.savePlanRevision).not.toHaveBeenCalled();
    expect(channel.settle).toHaveBeenCalledWith({ failed: false });

    /* The model sees one section and a read-only instruction, never a file tool. */
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Rewrite ONLY the section quoted below');
    expect(prompts[0]).toContain('This route is read-only');
    expect(prompts[0]).toContain('نقش پزشک را هم اضافه کن');
  });

  it('keeps the other sections of the preview byte-identical', async () => {
    const { channel } = fakeChannel([REVISED_SCOPE]);

    mocks.openPlanModelChannel.mockResolvedValue({ ok: true, channel });

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'نقش پزشک را هم اضافه کن',
    });
    const body = await readJson(response);
    const before = splitPlanSections(MARKDOWN);
    const after = splitPlanSections(body.mergedMarkdown as string);

    for (const section of before) {
      if (section.id === SCOPE_ID) {
        continue;
      }

      expect(after.find((item) => item.id === section.id)?.text).toBe(section.text);
    }

    expect(after.map((section) => section.heading)).toEqual(['سامانه رزرو کلینیک', 'دامنه و کاربران', 'داده و مدل']);
  });

  it('retries once with the rejection reason, then reports the failure instead of a silent rewrite', async () => {
    const offOutline = '# دامنه و کاربران\n\n- کاربر مهمان نوبت می‌گیرد.';
    const { channel, prompts } = fakeChannel([offOutline, offOutline]);

    mocks.openPlanModelChannel.mockResolvedValue({ ok: true, channel });

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'کوتاهش کن',
    });

    expect(response.status).toBe(422);
    expect(await readJson(response)).toMatchObject({
      ok: false,
      code: 'section_revision_rejected',
      error: expect.stringContaining('سطح سرفصل'),
    });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('PREVIOUS ATTEMPT WAS REJECTED');
    expect(mocks.savePlanRevision).not.toHaveBeenCalled();
    expect(channel.settle).toHaveBeenCalledWith({ failed: true });
  });

  it('propagates the model channel failure code and settles it as failed', async () => {
    const { channel } = fakeChannel([{ error: 'شارژ حساب کافی نیست.', status: 402, code: 'internal_error' }]);

    mocks.openPlanModelChannel.mockResolvedValue({ ok: true, channel });

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'کوتاهش کن',
    });

    expect(response.status).toBe(402);
    expect(await readJson(response)).toMatchObject({ code: 'internal_error' });
    expect(channel.settle).toHaveBeenCalledWith({ failed: true });
  });

  it('refuses to open a channel when the provider itself is unavailable', async () => {
    mocks.openPlanModelChannel.mockResolvedValue({
      ok: false,
      error: 'ارائه‌دهنده مدل در دسترس نیست.',
      status: 503,
      code: 'provider_unavailable',
    });

    const response = await runRequest({
      mode: 'revise',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      comment: 'کوتاهش کن',
    });

    expect(response.status).toBe(503);
    expect(mocks.savePlanRevision).not.toHaveBeenCalled();
  });
});

describe('section route — commit is deterministic and free', () => {
  it('stores the exact bytes it previewed and costs no model call', async () => {
    const { channel } = fakeChannel([REVISED_SCOPE]);

    mocks.openPlanModelChannel.mockResolvedValue({ ok: true, channel });

    const preview = await readJson(
      await runRequest({
        mode: 'revise',
        workspaceId: 'ws-a',
        planId: 'plan-a',
        baseRevision: 4,
        sectionId: SCOPE_ID,
        comment: 'نقش پزشک را هم اضافه کن',
      }),
    );

    const committed = await runRequest({
      mode: 'commit',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      revisedSection: preview.section.revisedText,
    });

    expect(committed.status).toBe(200);

    const body = await readJson(committed);

    expect(body).toMatchObject({ ok: true, mode: 'committed', sectionId: SCOPE_ID, changedSections: 1 });
    expect(body.plan.markdown).toBe(preview.mergedMarkdown);
    expect(body.plan.version).toBe(5);
    expect(mocks.openPlanModelChannel).toHaveBeenCalledTimes(1);
    expect(mocks.savePlanRevision).toHaveBeenCalledTimes(1);
    expect(mocks.savePlanRevision.mock.calls[0]?.[0]).toMatchObject({
      ownerKey: 'owner-a',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      markdown: preview.mergedMarkdown,
      originalPrompt: 'یک سامانه رزرو نوبت کلینیک بساز',
    });
  });

  it('re-derives the merge from the server document, so a forged payload cannot slip through', async () => {
    const forged = '## دامنه و کاربران\n\n- کاربر مهمان نوبت می‌گیرد.\n## داده و مدل\n\n- جدول دیگری.';

    const response = await runRequest({
      mode: 'commit',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      revisedSection: forged,
    });

    expect(response.status).toBe(422);
    expect(await readJson(response)).toMatchObject({ code: 'section_merge_failed' });
    expect(mocks.savePlanRevision).not.toHaveBeenCalled();
    expect(mocks.openPlanModelChannel).not.toHaveBeenCalled();
  });

  it('re-titles the plan when the level-1 heading is the section that changed', async () => {
    const response = await runRequest({
      mode: 'commit',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: TITLE_ID,
      revisedSection: '# سامانه نوبت‌دهی کلینیک\n\nنوبت‌دهی آنلاین با پیامک یادآوری.',
    });

    expect(response.status).toBe(200);
    expect(mocks.savePlanRevision.mock.calls[0]?.[0]).toMatchObject({ title: 'سامانه نوبت‌دهی کلینیک' });
  });

  it('keeps the title when a deeper section is renamed', async () => {
    const response = await runRequest({
      mode: 'commit',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      revisedSection: '## نقش‌ها و دسترسی‌ها\n\n- منشی تقویم هفته را می‌بیند.',
    });

    expect(response.status).toBe(200);
    expect(mocks.savePlanRevision.mock.calls[0]?.[0]).toMatchObject({ title: 'سامانه رزرو کلینیک' });
    expect((await readJson(response)).plan.markdown).toContain('## نقش‌ها و دسترسی‌ها');
  });

  it('surfaces a repository write failure as a 500 rather than a false success', async () => {
    mocks.savePlanRevision.mockRejectedValue(new Error('deadlock detected'));

    const response = await runRequest({
      mode: 'commit',
      workspaceId: 'ws-a',
      planId: 'plan-a',
      baseRevision: 4,
      sectionId: SCOPE_ID,
      revisedSection: REVISED_SCOPE,
    });

    expect(response.status).toBe(500);
    expect(await readJson(response)).toMatchObject({ ok: false, code: 'plan_save_failed', error: 'deadlock detected' });
  });
});
