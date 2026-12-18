import { describe, expect, it } from 'vitest';
import {
  buildSectionRevisionPrompt,
  findPlanSection,
  mergeSectionRevision,
  normalizeRevisedSection,
  SECTION_REVISION_MAX_ATTEMPTS,
  splitPlanSections,
} from '~/lib/orchestrator/plan-sections';
import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';

/**
 * Phase 15 — section-scoped plan editing.
 *
 * The product promise is that a comment on one heading changes *only* that
 * heading. That promise is kept by a deterministic splice plus a byte-for-byte
 * verification of every other section, so these tests are the real gate: if one
 * of them goes red, a user's untouched plan text has become rewritable.
 */

const PLAN = [
  '# پلن اجرایی سامانه رزرو کلینیک',
  '',
  'این سامانه نوبت‌دهی آنلاین را با تقویم و پیامک یادآوری پیاده می‌کند.',
  '',
  '## دامنه و کاربران',
  '',
  '- کاربر مهمان بدون ورود نوبت می‌گیرد.',
  '- منشی تقویم روزانه را مدیریت می‌کند.',
  '',
  '## داده و مدل',
  '',
  '- جدول `appointments` با وضعیت تأییدشده/لغوشده.',
  '',
  '```tsx',
  '# این خط سرفصل نیست، فقط یک کامنت داخل کد است',
  'const code = true;',
  '```',
  '',
  '## صفحه‌بندی و مسیرها',
  '',
  '- `/booking` جریان اصلی رزرو.',
  '- `/admin/calendar` تقویم منشی.',
].join('\n');

const plan: StructuredPlan = {
  id: 'plan-15',
  title: 'پلن اجرایی سامانه رزرو کلینیک',
  markdown: PLAN,
  originalPrompt: 'یک سامانه رزرو نوبت کلینیک بساز',
  version: 3,
};

const sections = splitPlanSections(PLAN);
const ids = sections.map((section) => section.id);

/** ZWNJ is not a letter, so it becomes a separator in the deterministic slug. */
const PAGES_ID = 's4-صفحه-بندی-و-مسیرها';
const SCOPE_ID = 's2-دامنه-و-کاربران';

describe('splitPlanSections', () => {
  it('produces one deterministic id per heading, numbered by document order', () => {
    expect(ids).toEqual(['s1-پلن-اجرایی-سامانه-رزرو-کلینیک', SCOPE_ID, 's3-داده-و-مدل', PAGES_ID]);
  });

  it('gives text that precedes the first heading a stable preamble id', () => {
    const preambleOnly = `این پلن بدون سرفصل شروع می‌شود.\n\n## بخش اول\n\n- مورد.`;
    const parts = splitPlanSections(preambleOnly);

    expect(parts[0].id).toBe('s0-overview');
    expect(parts[0].isPreamble).toBe(true);
    expect(parts[1].id).toBe('s1-بخش-اول');
    expect(parts[1].isPreamble).toBe(false);
  });

  it('never mistakes a hash inside a fenced code block for a heading', () => {
    expect(sections).toHaveLength(4);
    expect(sections.some((section) => section.heading.includes('سرفصل نیست'))).toBe(false);

    const dataSection = findPlanSection(sections, 's3-داده-و-مدل');

    expect(dataSection?.text).toContain('```tsx');
    expect(dataSection?.text).toContain('## داده و مدل');
  });

  it('covers the document exactly once, with no gap and no overlap', () => {
    let cursor = 0;

    for (const section of sections) {
      expect(section.start).toBe(cursor);
      expect(section.text).toBe(PLAN.slice(section.start, section.end));
      cursor = section.end;
    }

    expect(cursor).toBe(PLAN.length);
  });

  it('keeps heading ids positional when the preamble is absent', () => {
    const withoutH1 = splitPlanSections(PLAN.slice(PLAN.indexOf('## دامنه')));

    expect(withoutH1.map((section) => section.id)).toEqual([
      's1-دامنه-و-کاربران',
      's2-داده-و-مدل',
      's3-صفحه-بندی-و-مسیرها',
    ]);
  });

  it('separates the heading line from the body it owns', () => {
    const scope = findPlanSection(sections, SCOPE_ID)!;

    expect(scope.heading).toBe('دامنه و کاربران');
    expect(scope.level).toBe(2);
    expect(scope.isPreamble).toBe(false);
    expect(scope.text.startsWith('## دامنه و کاربران')).toBe(true);
    expect(scope.body).toContain('کاربر مهمان');
    expect(scope.body).not.toContain('## دامنه و کاربران');
  });
});

describe('normalizeRevisedSection', () => {
  const target = findPlanSection(sections, SCOPE_ID)!;

  it('accepts a same-level rewrite and trims the trailing whitespace', () => {
    const result = normalizeRevisedSection(
      '## دامنه و کاربران\n\n- کاربر مهمان نوبت می‌گیرد.\n- پزشک برنامهٔ خود را می‌بیند.\n\n',
      target,
    );

    expect(result.error).toBeUndefined();
    expect(result.text?.endsWith('پزشک برنامهٔ خود را می‌بیند.')).toBe(true);
  });

  it('strips a markdown code fence the model wrapped around the answer', () => {
    const result = normalizeRevisedSection('```md\n## دامنه و کاربران\n\n- یک مورد.\n```', target);

    expect(result.text).toBe('## دامنه و کاربران\n\n- یک مورد.');
  });

  it('rejects an answer that does not start with a heading', () => {
    expect(normalizeRevisedSection('حتماً، این بخش را بازنویسی کردم:\n- مورد.', target).text).toBeUndefined();
  });

  it('rejects a heading level change so the document outline survives', () => {
    const rejection = normalizeRevisedSection('# دامنه و کاربران\n\n- مورد.', target);

    expect(rejection.text).toBeUndefined();
    expect(rejection.error).toContain('سطح سرفصل عوض شد');
  });

  it('rejects an answer that contains a second section', () => {
    const rejection = normalizeRevisedSection('## دامنه و کاربران\n\n- مورد.\n## داده و مدل\n\n- چیز دیگر.', target);

    expect(rejection.error).toContain('بیش از یک بخش');
  });

  it('rejects section inflation instead of silently growing the plan', () => {
    const padded = `## دامنه و کاربران\n\n${'- یک بند طولانی برای تست سقف طول بخش.\n'.repeat(80)}`;

    expect(normalizeRevisedSection(padded, target).error).toContain('خیلی بلندتر');
  });

  it('accepts a deeper subsection, which stays inside the target', () => {
    expect(normalizeRevisedSection('## دامنه و کاربران\n\n### نقش‌ها\n\n- منشی.', target).text).toBeTruthy();
  });
});

describe('mergeSectionRevision', () => {
  const revised = '## دامنه و کاربران\n\n- کاربر مهمان با لینک پزشک نوبت می‌گیرد.\n- منشی تقویم هفته را می‌بیند.';

  it('replaces exactly the target section and reports every other section as untouched', () => {
    const result = mergeSectionRevision({ markdown: PLAN, sections, sectionId: SCOPE_ID, revisedSection: revised });

    expect(result.ok).toBe(true);
    expect(result.untouchedSectionIds).toEqual(ids.filter((id) => id !== SCOPE_ID));

    const nextSections = splitPlanSections(result.markdown);

    expect(nextSections.map((section) => section.id)).toEqual(ids);
    expect(findPlanSection(nextSections, SCOPE_ID)?.text.trim()).toBe(revised);
  });

  it('leaves every other section byte-for-byte identical', () => {
    const result = mergeSectionRevision({ markdown: PLAN, sections, sectionId: SCOPE_ID, revisedSection: revised });
    const nextSections = splitPlanSections(result.markdown);

    for (const before of sections) {
      if (before.id === SCOPE_ID) {
        continue;
      }

      expect(findPlanSection(nextSections, before.id)?.text).toBe(before.text);
    }
  });

  it('is stable under re-merge, so the committed bytes are exactly the previewed bytes', () => {
    const preview = mergeSectionRevision({ markdown: PLAN, sections, sectionId: SCOPE_ID, revisedSection: revised });
    const previewedSection = findPlanSection(splitPlanSections(preview.markdown), SCOPE_ID)!.text;

    /* The client sends the previewed block back for the commit; re-merging it must be a no-op. */
    const commit = mergeSectionRevision({
      markdown: preview.markdown,
      sections: splitPlanSections(preview.markdown),
      sectionId: SCOPE_ID,
      revisedSection: previewedSection,
    });

    expect(commit.ok).toBe(true);
    expect(commit.markdown).toBe(preview.markdown);
  });

  it('keeps the document tail exactly when the last section is rewritten', () => {
    const noTrailingNewline = PLAN.replace(/\s+$/, '');
    const lastSplit = splitPlanSections(noTrailingNewline);
    const last = lastSplit[lastSplit.length - 1];
    const result = mergeSectionRevision({
      markdown: noTrailingNewline,
      sections: lastSplit,
      sectionId: last.id,
      revisedSection: '## صفحه‌بندی و مسیرها\n\n- `/booking` و `/admin/calendar`.',
    });

    expect(result.ok).toBe(true);
    expect(result.markdown.endsWith('/admin/calendar`.')).toBe(true);
    expect(result.markdown.endsWith('\n')).toBe(false);
  });

  it('rejects a forged section list whose offsets do not describe the document', () => {
    /*
     * Offsets come from the caller. If they are doctored so that a section claims
     * bytes it does not own, the byte-for-byte proof must fail and hand back the
     * untouched original instead of a rewritten plan.
     */
    const forged = sections.map((section) =>
      section.id === ids[0] ? { ...section, start: 0, end: 5, text: PLAN.slice(0, 5) } : section,
    );
    const result = mergeSectionRevision({
      markdown: PLAN,
      sections: forged,
      sectionId: SCOPE_ID,
      revisedSection: revised,
    });

    expect(result.ok).toBe(false);
    expect(result.markdown).toBe(PLAN);
    expect(result.error).toContain('بدون درخواست تغییر کرد');
  });

  it('returns the original document when the section id does not exist', () => {
    const result = mergeSectionRevision({ markdown: PLAN, sections, sectionId: 's9-ghost', revisedSection: revised });

    expect(result).toEqual({ ok: false, markdown: PLAN, untouchedSectionIds: [], error: expect.any(String) });
  });

  it('allows renaming the heading because the comment can invalidate the old title', () => {
    const result = mergeSectionRevision({
      markdown: PLAN,
      sections,
      sectionId: SCOPE_ID,
      revisedSection: '## نقش‌ها و دسترسی‌ها\n\n- منشی تقویم هفته را می‌بیند.',
    });

    expect(result.ok).toBe(true);
    expect(result.markdown).toContain('## نقش‌ها و دسترسی‌ها');
    expect(splitPlanSections(result.markdown).map((section) => section.heading)).toContain('نقش‌ها و دسترسی‌ها');

    /* the sibling sections keep their own ids, so the history stays comparable */
    expect(result.untouchedSectionIds).toContain(PAGES_ID);
  });
});

describe('buildSectionRevisionPrompt', () => {
  const section = findPlanSection(sections, SCOPE_ID)!;

  it('scopes the model to one section and quotes exactly that block', () => {
    const prompt = buildSectionRevisionPrompt({ plan, section, comment: 'نقش پزشک را هم اضافه کن' });

    expect(prompt).toContain('Rewrite ONLY the section quoted below');
    expect(prompt).toContain('Output ONLY the revised section, starting with its heading line');
    expect(prompt).toContain('<current_section>\n## دامنه و کاربران');
    expect(prompt).toContain('نقش پزشک را هم اضافه کن');
    expect(prompt).toContain('<plan_for_context_do_not_copy>');
  });

  it('sharpens the focus with the passage the user actually selected', () => {
    const prompt = buildSectionRevisionPrompt({
      plan,
      section,
      comment: 'این خط را روشن‌تر کن',
      selectedText: 'کاربر مهمان بدون ورود نوبت می‌گیرد.',
    });

    expect(prompt).toContain('The user highlighted this exact passage inside the section');
    expect(prompt).toContain('کاربر مهمان بدون ورود نوبت می‌گیرد.');
  });

  it('bounds the injected comment so one paste cannot swallow the prompt', () => {
    const prompt = buildSectionRevisionPrompt({ plan, section, comment: 'ب'.repeat(5000) });

    expect(prompt).toContain('ب'.repeat(2000));
    expect(prompt).not.toContain('ب'.repeat(2001));
  });

  it('declares the section under revision by heading and level', () => {
    const prompt = buildSectionRevisionPrompt({ plan, section, comment: 'کوتاه‌ترش کن' });

    expect(prompt).toContain('Section to revise: "دامنه و کاربران" (level 2)');
    expect(prompt).toContain('The comment applies to the section as a whole.');
  });
});

describe('retry budget', () => {
  it('caps section attempts so a refusing model cannot loop', () => {
    expect(SECTION_REVISION_MAX_ATTEMPTS).toBe(2);
  });
});
