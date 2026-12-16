import { describe, expect, it } from 'vitest';
import { parseMarkdownPlanResponse, serializeApprovedPlanToBuildPrompt } from '~/lib/orchestrator/plan-protocol';

/**
 * Phase 9 — plan revision semantics.
 *
 * These tests cover the pure part of the contract: the plan id is stable
 * across revisions, a revision bumps the version, and the execution envelope
 * names the exact approved revision.
 */

const LONG_MARKDOWN = [
  '# پلن اجرایی محصول رزرو',
  '',
  '## بخش یک — دامنه و کاربران',
  '',
  '- کاربر مهمان می‌تواند بدون ورود نوبت رزرو کند.',
  '- کاربر عضو پس از ورود، تاریخچهٔ رزروهای خود را می‌بیند.',
  '- مدیر سالن دسترسی به تقویم روزانه و لغو نوبت‌ها را دارد.',
  '',
  '## بخش دو — داده و پایگاه داده',
  '',
  '- جدول‌های `appointments`، `services` و `staff` روی دیتابیس داخلی CodeArt ساخته می‌شوند.',
  '- هر tenant اسکیمای اختصاصی خود را دارد.',
].join('\n');

describe('Phase 9: plan identity and revisions', () => {
  it('keeps the plan id stable across revisions and bumps the version', () => {
    const first = parseMarkdownPlanResponse(LONG_MARKDOWN, 'یک اپ رزرو', 0, 'plan-fixed');

    expect(first).not.toBeNull();
    expect(first?.id).toBe('plan-fixed');
    expect(first?.version).toBe(1);

    const second = parseMarkdownPlanResponse(LONG_MARKDOWN, 'یک اپ رزرو', first?.version ?? 1, 'plan-fixed');

    expect(second?.id).toBe('plan-fixed');
    expect(second?.version).toBe(2);
  });

  it('rejects a response that is not a plan instead of inventing one', () => {
    expect(parseMarkdownPlanResponse('در حال بررسی...', 'prompt', 0, 'plan-fixed')).toBeNull();
  });

  it('names the approved plan id and revision in the execution envelope', () => {
    const plan = parseMarkdownPlanResponse(LONG_MARKDOWN, 'یک اپ رزرو', 2, 'plan-fixed');

    expect(plan).not.toBeNull();

    const envelope = serializeApprovedPlanToBuildPrompt(plan!);

    expect(envelope).toContain('plan-fixed');
    expect(envelope).toContain('نسخهٔ تأییدشده: 3');
    expect(envelope).toContain('APPROVED CODEART IMPLEMENTATION PLAN');
    expect(envelope).toContain(LONG_MARKDOWN);
  });
});
