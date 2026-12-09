import { describe, expect, it } from 'vitest';
import { normalizeDiscoveryOption, shouldAskDiscoveryQuestions } from './smart-discovery';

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
});
