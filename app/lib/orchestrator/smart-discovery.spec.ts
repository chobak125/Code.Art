import { describe, expect, it } from 'vitest';
import { classifyUserIntent, normalizeDiscoveryOption, shouldAskDiscoveryQuestions } from './smart-discovery';

describe('smart-discovery', () => {
  it('normalizes string options and structured visual swatch options', () => {
    expect(normalizeDiscoveryOption('مدرن مینیمال')).toEqual({ label: 'مدرن مینیمال' });

    const normalized = normalizeDiscoveryOption({
      label: 'لوکس طلایی و رزگلد',
      description: 'مناسب سالن‌های زیبایی پریمیوم',
      swatches: ['#1a1625', '#d4af37', 'invalid-color', '#fdf2f8'],
    });

    expect(normalized.label).toBe('لوکس طلایی و رزگلد');
    expect(normalized.description).toBe('مناسب سالن‌های زیبایی پریمیوم');
    expect(normalized.swatches).toEqual(['#1a1625', '#d4af37', '#fdf2f8']);
  });

  it('skips discovery in discuss mode or for approved/auto-heal prompts', () => {
    expect(shouldAskDiscoveryQuestions('سیستم رزرو سالن زیبایی', 'discuss')).toBe(false);
    expect(shouldAskDiscoveryQuestions('[APPROVED CODEART IMPLEMENTATION PLAN]', 'build')).toBe(false);
    expect(shouldAskDiscoveryQuestions('[CODEART SILENT AUTO-HEAL] fix error', 'build')).toBe(false);
    expect(shouldAskDiscoveryQuestions('سیستم رزرو سالن زیبایی', 'plan')).toBe(true);
  });

  it('does not invoke discovery for acknowledgements or low-information continuations', () => {
    expect(shouldAskDiscoveryQuestions('باشه', 'build')).toBe(false);
    expect(shouldAskDiscoveryQuestions('ادامه بده', 'plan')).toBe(false);
  });

  it('runs discovery for build mode with a real prompt (no skill gate)', () => {
    expect(shouldAskDiscoveryQuestions('سیستم رزرو سالن زیبایی بساز', 'build')).toBe(true);
  });

  describe('classifyUserIntent', () => {
    it('classifies question prompts', () => {
      const result = classifyUserIntent('what is the difference between REST and GraphQL?', false);
      expect(result.intent).toBe('question');
    });

    it('classifies Persian question prompts', () => {
      const result = classifyUserIntent('توضیح بده چطور فرم رو اعتبارسنجی کنم', false);
      expect(result.intent).toBe('question');
    });

    it('classifies clear build requests', () => {
      const result = classifyUserIntent(
        'Build a complete expense tracker app with categories, charts, and CSV export functionality',
        false,
      );
      expect(result.intent).toBe('clear_build');
    });

    it('classifies short build requests as ambiguous', () => {
      const result = classifyUserIntent('بساز', false);
      expect(result.intent).toBe('ambiguous');
    });

    it('classifies Persian build requests', () => {
      const result = classifyUserIntent('یک سیستم مدیریت محتوا با قابلیت ویرایش متن و تصویر بساز', false);
      expect(result.intent).toBe('clear_build');
    });

    it('classifies continuations when conversation history exists', () => {
      const result = classifyUserIntent('حالا رنگ دکمه رو آبی کن', true);
      expect(result.intent).toBe('continuation');
    });

    it('classifies trivial messages as continuations', () => {
      expect(classifyUserIntent('سلام', false).intent).toBe('continuation');
      expect(classifyUserIntent('ok', false).intent).toBe('continuation');
      expect(classifyUserIntent('باشه', false).intent).toBe('continuation');
    });

    it('classifies system prompts as continuations', () => {
      expect(classifyUserIntent('[APPROVED CODEART IMPLEMENTATION PLAN]', false).intent).toBe('continuation');
      expect(classifyUserIntent('[CODEART SILENT AUTO-HEAL] fix error', false).intent).toBe('continuation');
    });
  });
});
