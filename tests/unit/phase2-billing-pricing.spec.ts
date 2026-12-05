import { describe, expect, it } from 'vitest';
import { calculateCreditCost, estimateReservationCredits } from '~/lib/.server/billing/pricing';

describe('Phase 2 Credit Pricing', () => {
  it('returns 0 credits when zero tokens were consumed', () => {
    expect(
      calculateCreditCost({
        provider: 'OpenAI',
        model: 'gpt-4o',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
      }),
    ).toBe(0);
  });

  it('weights completion tokens and model tiers fairly', () => {
    const flashCost = calculateCreditCost({
      provider: 'Google',
      model: 'gemini-2.5-flash',
      promptTokens: 1000,
      completionTokens: 500,
    });

    const opusCost = calculateCreditCost({
      provider: 'Anthropic',
      model: 'claude-3-opus',
      promptTokens: 1000,
      completionTokens: 500,
    });

    expect(flashCost).toBeGreaterThanOrEqual(1);
    expect(opusCost).toBeGreaterThan(flashCost);
  });

  it('bounds reservation estimates sensibly', () => {
    const smallEstimate = estimateReservationCredits({
      provider: 'Ollama',
      model: 'ollama-qwen',
      estimatedPromptChars: 100,
      maxSteps: 1,
    });

    const hugeEstimate = estimateReservationCredits({
      provider: 'Anthropic',
      model: 'claude-opus-4',
      estimatedPromptChars: 200_000,
      maxSteps: 12,
    });

    expect(smallEstimate).toBeGreaterThanOrEqual(2);
    expect(hugeEstimate).toBeLessThanOrEqual(35);
  });
});
