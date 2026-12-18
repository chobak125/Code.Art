import { describe, expect, it, vi, beforeEach } from 'vitest';

/*
 * Regression guard for the "پاسخ کامل از مدل دریافت نشد" plan failure.
 *
 * Codex CLI runs each completion as a fresh `codex exec` subprocess, so the
 * planning call needs a wall-clock budget that survives a reasoning model's
 * thinking phase. A too-tight cap used to kill the process mid-reasoning and
 * surface as a misleading "incomplete answer". These floors must not be
 * re-tightened back to the API-oriented 7.5s / 120s values.
 */

interface QuickCompletionCall {
  timeoutMs?: number;
}

const calls: QuickCompletionCall[] = [];

vi.mock('~/lib/.server/codex/server-codex', () => ({
  getServerCodexStatus: vi.fn(async () => ({
    installed: true,
    loggedIn: true,
    pendingOAuth: null,
    quota: null,
    models: [{ name: 'gpt-5-codex' }, { name: 'gpt-5-mini' }],
    hintFa: '',
  })),
  runServerCodexQuickCompletion: vi.fn(async (input: QuickCompletionCall) => {
    calls.push(input);

    return [
      '# پلن اجرایی',
      '',
      '## دامنه',
      '- توضیح کافی برای عبور از آستانهٔ تفسیر پلن و رسیدن به طول معتبر.',
      '- جریان‌های کاربر، موجودیت‌ها و معیارهای پذیرش به‌صورت کامل نوشته می‌شوند.',
    ].join('\n');
  }),
}));

vi.mock('~/lib/.server/runtime/workspace-auth', () => ({
  resolveWorkspaceOwner: vi.fn(async () => ({ ownerKey: 'user-1' })),
}));

// Keep the channel hermetic: the provider-only modules are never exercised here.
vi.mock('./stream-text', () => ({ streamText: vi.fn() }));
vi.mock('./resolve-routing-models', () => ({ resolveProviderModelsForRouting: vi.fn(async () => []) }));
vi.mock('~/lib/.server/billing/request-guard', () => ({ prepareGuardedLlmExecution: vi.fn() }));
vi.mock('~/lib/.server/orchestration/canonical-events', () => ({ summarizeReasoning: vi.fn(() => '') }));

const CODEX_LIGHT_TIMEOUT_MS = 60_000;
const CODEX_PLAN_TIMEOUT_MS = 300_000;

beforeEach(() => {
  calls.length = 0;
});

async function openCodexChannel() {
  const { openPlanModelChannel } = await import('~/lib/.server/llm/plan-model');

  const opened = await openPlanModelChannel({
    request: new Request('http://localhost/api/plan', { method: 'POST' }),
    provider: 'CodexCLI',
    model: 'codex-auto',
  });

  if (!opened.ok) {
    throw new Error(`channel open failed: ${opened.error}`);
  }

  return opened.channel;
}

describe('plan-model Codex timeouts', () => {
  it('gives the heavy planning call a subprocess-safe budget, not the old 120s', async () => {
    const channel = await openCodexChannel();

    const result = await channel.complete({ prompt: 'یک پلتفرم رزرواسیون بساز' });

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.timeoutMs).toBeGreaterThanOrEqual(CODEX_PLAN_TIMEOUT_MS);
  });

  it('raises the light research call above the API-oriented 10s floor', async () => {
    const channel = await openCodexChannel();

    const result = await channel.complete({ prompt: 'شواهد دامنه', taskKind: 'suggestions', timeoutMs: 10_000 });

    expect(result.ok).toBe(true);
    expect(calls[0]?.timeoutMs).toBeGreaterThanOrEqual(CODEX_LIGHT_TIMEOUT_MS);
  });

  it('lets an explicitly larger timeout win over the floor', async () => {
    const channel = await openCodexChannel();

    await channel.complete({ prompt: 'پلن', timeoutMs: 420_000 });

    expect(calls[0]?.timeoutMs).toBe(420_000);
  });
});
