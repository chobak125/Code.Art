export interface TokenUsageInput {
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens?: number;
}

const MODEL_MULTIPLIERS: Array<{ match: RegExp; multiplier: number }> = [
  { match: /opus/i, multiplier: 4.0 },
  { match: /o1|o3|gpt-5|claude-3-7|claude-4|sonnet-4/i, multiplier: 2.5 },
  { match: /sonnet|gpt-4o|gpt-4-turbo|gemini-2\.5-pro|gemini-1\.5-pro/i, multiplier: 1.5 },
  { match: /haiku|mini|flash|deepseek|groq|llama|qwen|mistral/i, multiplier: 0.7 },
  { match: /ollama|lmstudio/i, multiplier: 0.25 },
];

export function getModelCreditMultiplier(provider: string, model: string): number {
  const combined = `${provider}:${model}`;

  for (const rule of MODEL_MULTIPLIERS) {
    if (rule.match.test(combined)) {
      return rule.multiplier;
    }
  }

  return 1.0;
}

/**
 * Converts token consumption into platform credits.
 * Weighted 1x prompt tokens + 3x completion tokens per 1,000 weighted token units.
 */
export function calculateCreditCost(usage: TokenUsageInput): number {
  const prompt = Math.max(0, Math.round(usage.promptTokens || 0));
  const completion = Math.max(0, Math.round(usage.completionTokens || 0));
  const total = Math.max(0, Math.round(usage.totalTokens ?? prompt + completion));

  if (total === 0 && prompt === 0 && completion === 0) {
    return 0;
  }

  const effectiveWeightedTokens = prompt > 0 || completion > 0 ? prompt + completion * 3 : total * 2;
  const multiplier = getModelCreditMultiplier(usage.provider, usage.model);
  const rawCredits = (effectiveWeightedTokens / 1000) * multiplier;

  return Math.max(1, Math.ceil(rawCredits));
}

export function estimateReservationCredits(input: {
  provider: string;
  model: string;
  estimatedPromptChars?: number;
  maxSteps?: number;
}): number {
  const promptTokensApprox = Math.ceil(Math.max(200, input.estimatedPromptChars || 800) / 4);
  const expectedCompletion = Math.min(4000, 750 * Math.max(1, Math.min(4, input.maxSteps || 1)));

  const estimate = calculateCreditCost({
    provider: input.provider,
    model: input.model,
    promptTokens: promptTokensApprox,
    completionTokens: expectedCompletion,
  });

  return Math.max(2, Math.min(35, estimate));
}

export const TOPUP_PACKS = [
  {
    id: 'pack-500',
    credits: 500,
    priceRials: 1500000,
    labelFa: 'بسته ۵۰۰ اعتبار',
  },
  {
    id: 'pack-1500',
    credits: 1500,
    priceRials: 3900000,
    labelFa: 'بسته ۱,۵۰۰ اعتبار',
  },
  {
    id: 'pack-5000',
    credits: 5000,
    priceRials: 11500000,
    labelFa: 'بسته ۵,۰۰۰ اعتبار',
  },
] as const;
