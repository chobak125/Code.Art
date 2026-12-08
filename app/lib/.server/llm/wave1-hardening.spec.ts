import { describe, expect, it } from 'vitest';
import { isReasoningModel, PROVIDER_COMPLETION_LIMITS } from './constants';
import { getAgentLoopProgress } from '~/lib/common/agentLoop';

describe('Wave 1 LLM & Agent Hardening', () => {
  it('recognizes modern reasoning models and raises default completion limits', () => {
    expect(isReasoningModel('o4-mini')).toBe(true);
    expect(isReasoningModel('deepseek-r1')).toBe(true);
    expect(isReasoningModel('gemini-2.5-pro')).toBe(true);
    expect(isReasoningModel('gpt-6.1-sol')).toBe(true);
    expect(PROVIDER_COMPLETION_LIMITS.OpenAI).toBeGreaterThanOrEqual(16384);
    expect(PROVIDER_COMPLETION_LIMITS.OpenRouter).toBeGreaterThanOrEqual(16384);
  });

  it('treats Persian informational questions as inactive in Agent Mode while keeping build requests active', () => {
    const infoProgress = getAgentLoopProgress(
      [{ role: 'user', parts: [{ type: 'text', text: 'معماری این پروژه چطور کار میکنه؟ توضیح بده' }] } as any],
      true,
    );
    expect(infoProgress.status).toBe('inactive');

    const buildProgress = getAgentLoopProgress(
      [{ role: 'user', parts: [{ type: 'text', text: 'چطور صفحه رزرو رو بهتر کنیم؟ یه فرم رزرو جدید بساز' }] } as any],
      true,
    );
    expect(buildProgress.status).not.toBe('inactive');
  });
});
