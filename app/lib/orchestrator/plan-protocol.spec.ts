import { describe, expect, it } from 'vitest';
import {
  buildPlanGenerationPrompt,
  buildPlanRevisionPrompt,
  parseMarkdownPlanResponse,
  serializeApprovedPlanToBuildPrompt,
} from './plan-protocol';

describe('plan-protocol', () => {
  it('rejects short intermediate commentary stubs without structure', () => {
    const stub = 'بنچ‌مارک‌های جهانی رزرو و مدیریت سالن را بررسی می‌کنم تا دامنه نسخه اول مشخص شود.';
    expect(parseMarkdownPlanResponse(stub, 'سیستم رزرو سالن زیبایی')).toBeNull();
  });

  it('parses a rich Markdown implementation plan and extracts heading title', () => {
    const markdown = [
      '# سامانه رزرو چندشعبه‌ای سالن زیبایی CodeArt',
      '',
      '## تحلیل بنچ‌مارک‌ها و منطق محصول',
      '- الهام از Fresha و Booksy با تمرکز بر تقویم شمسی و پرداخت ریالی.',
      '- پشتیبانی از چند شعبه، متخصصان مشترک و جلوگیری از رزرو هم‌زمان.',
      '',
      '## معماری داده و سرور ابری CodeArt (PostgreSQL)',
      '- جداول businesses, branches, services, staff, appointments و payments روی دیتابیس داخلی PostgreSQL سرور ابری CodeArt.',
    ].join('\n');

    const parsed = parseMarkdownPlanResponse(markdown, 'سیستم رزرو سالن زیبایی', 1);
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe('سامانه رزرو چندشعبه‌ای سالن زیبایی CodeArt');
    expect(parsed?.version).toBe(2);
    expect(parsed?.markdown).toContain('PostgreSQL');
  });

  it('builds conversational revision prompts and approved build handoff prompts', () => {
    const plan = {
      id: 'plan-1',
      title: 'سامانه رزرو CodeArt',
      markdown: '# سامانه رزرو CodeArt\n\n## دامنه\n- مدیریت نوبت‌ها',
      originalPrompt: 'سیستم رزرو بساز',
      version: 1,
    };

    const revPrompt = buildPlanRevisionPrompt({
      currentPlan: plan,
      revisionFeedback: 'بخش کیف پول و کد تخفیف هم اضافه شود',
    });
    expect(revPrompt).toContain('<current_plan>');
    expect(revPrompt).toContain('کیف پول و کد تخفیف');

    const buildPrompt = serializeApprovedPlanToBuildPrompt(plan);
    expect(buildPrompt).toContain('[APPROVED CODEART IMPLEMENTATION PLAN');
    expect(buildPrompt).toContain(plan.title);
  });

  it('grounds an existing-project plan in a bounded read-only workspace snapshot', () => {
    const prompt = buildPlanGenerationPrompt({
      userPrompt: 'رنگ دکمه اصلی را سبز کن',
      workspaceContext: [
        '<read_only_workspace_context>',
        '<file path="src/components/Button.tsx">export function Button() { return null }</file>',
        '</read_only_workspace_context>',
      ].join('\n'),
    });

    expect(prompt).toContain('src/components/Button.tsx');
    expect(prompt).toContain('preserve unaffected behavior');
    expect(prompt).toContain('cite real relevant paths');
    expect(prompt).toContain('Do NOT write or modify application files yet');
  });
});
