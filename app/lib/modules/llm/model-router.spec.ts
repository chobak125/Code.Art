import { describe, expect, it } from 'vitest';
import { AUTO_MODEL_ID, inferTaskKindFromPrompt, routeTaskToModel, selectLightAndStrongModels } from './model-router';

describe('model-router', () => {
  it('identifies light vs strong pair for Codex CLI models (gpt-5.6-luna vs 6.1 sol)', () => {
    const pair = selectLightAndStrongModels(['gpt-5.6-luna', 'gpt-6.1-sol']);
    expect(pair.light).toBe('gpt-5.6-luna');
    expect(pair.strong).toBe('gpt-6.1-sol');
  });

  it('routes lightweight tasks to light model and greenfield/complex builds to strong model', () => {
    const models = ['gpt-5.6-luna', 'gpt-6.1-sol'];

    const lightDecision = routeTaskToModel({
      requestedModel: AUTO_MODEL_ID,
      availableModels: models,
      taskKind: 'suggestions',
    });
    expect(lightDecision.model).toBe('gpt-5.6-luna');
    expect(lightDecision.tier).toBe('light');
    expect(lightDecision.wasAutoRouted).toBe(true);

    const strongDecision = routeTaskToModel({
      requestedModel: AUTO_MODEL_ID,
      availableModels: models,
      taskKind: 'greenfield-build',
    });
    expect(strongDecision.model).toBe('gpt-6.1-sol');
    expect(strongDecision.tier).toBe('strong');
  });

  it('escalates from light to strong model on auto-heal attempt 2+', () => {
    const models = ['gpt-4o-mini', 'gpt-5-pro'];

    const attempt1 = routeTaskToModel({
      requestedModel: AUTO_MODEL_ID,
      availableModels: models,
      taskKind: 'auto-heal',
      autoHealAttempt: 1,
    });
    expect(attempt1.model).toBe('gpt-4o-mini');

    const attempt2 = routeTaskToModel({
      requestedModel: AUTO_MODEL_ID,
      availableModels: models,
      taskKind: 'auto-heal',
      autoHealAttempt: 2,
    });
    expect(attempt2.model).toBe('gpt-5-pro');
    expect(attempt2.reason).toBe('auto-heal-escalation');
  });

  it('infers task complexity from Persian and English prompts', () => {
    expect(
      inferTaskKindFromPrompt({
        prompt: 'یه پنل سیگنال ترید بساز',
        chatMode: 'build',
        existingFileCount: 0,
      }),
    ).toBe('greenfield-build');

    expect(
      inferTaskKindFromPrompt({
        prompt: 'رنگ دکمه اصلی رو سبز کن',
        chatMode: 'build',
        existingFileCount: 12,
      }),
    ).toBe('quick-edit');

    expect(
      inferTaskKindFromPrompt({
        prompt: 'جدول دیتابیس پستگرس برای ذخیره تاریخچه سیگنال بساز',
        chatMode: 'build',
        existingFileCount: 12,
      }),
    ).toBe('database-schema');

    expect(
      inferTaskKindFromPrompt({
        prompt: 'قیمت‌ها رو زنده کن',
        chatMode: 'build',
        existingFileCount: 12,
      }),
    ).toBe('complex-feature');

    expect(
      inferTaskKindFromPrompt({
        prompt: 'تقویم رزرو و فیلتر شعبه رو اضافه کن',
        chatMode: 'build',
        existingFileCount: 12,
      }),
    ).toBe('complex-feature');
  });
});
