import { describe, expect, it } from 'vitest';
import { buildFallbackContextSuggestions } from './api.suggestions';

describe('api.suggestions', () => {
  it('generates domain-aware Persian trading suggestions and internal DB persistence option', () => {
    const items = buildFallbackContextSuggestions({
      recentMessages: [
        { role: 'user', text: 'یه پنل سیگنال ترید فیوچرز و اسپات برای رمزارز بساز' },
        { role: 'assistant', text: 'پنل سیگنال ترید با فیلتر و جدول ساخته شد.' },
      ],
      filePaths: ['src/App.tsx', 'src/components/SignalTable.tsx'],
      internalDbActive: true,
    });

    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(items.some((s) => s.category === 'data')).toBe(true);
    expect(items.some((s) => s.category === 'database')).toBe(true);

    for (const item of items) {
      expect(item.label.length).toBeGreaterThan(5);
      expect(item.prompt.length).toBeGreaterThan(30);
    }
  });
});
