export interface ModelUsdPricing {
  promptPerMillionUsd: number;
  completionPerMillionUsd: number;
}

const KNOWN_USD_PRICING: Array<{ match: RegExp; pricing: ModelUsdPricing }> = [
  { match: /gpt-5\.5|gpt-5\.4|gpt-5-pro/i, pricing: { promptPerMillionUsd: 2.5, completionPerMillionUsd: 15.0 } },
  {
    match: /gpt-5\.3|gpt-5\.2|gpt-5\.1|gpt-5(?!.*mini)/i,
    pricing: { promptPerMillionUsd: 1.25, completionPerMillionUsd: 10.0 },
  },
  { match: /gpt-5-mini|gpt-4o-mini|o4-mini/i, pricing: { promptPerMillionUsd: 0.15, completionPerMillionUsd: 0.6 } },
  { match: /gpt-4o|gpt-4-turbo/i, pricing: { promptPerMillionUsd: 2.5, completionPerMillionUsd: 10.0 } },
  { match: /o3(?!-mini)|o1(?!-mini)/i, pricing: { promptPerMillionUsd: 2.0, completionPerMillionUsd: 8.0 } },
  { match: /claude-.*opus/i, pricing: { promptPerMillionUsd: 15.0, completionPerMillionUsd: 75.0 } },
  { match: /claude-.*sonnet/i, pricing: { promptPerMillionUsd: 3.0, completionPerMillionUsd: 15.0 } },
  { match: /claude-.*haiku/i, pricing: { promptPerMillionUsd: 0.8, completionPerMillionUsd: 4.0 } },
  { match: /gemini-2\.5-pro|gemini-1\.5-pro/i, pricing: { promptPerMillionUsd: 1.25, completionPerMillionUsd: 10.0 } },
  { match: /gemini-.*flash/i, pricing: { promptPerMillionUsd: 0.15, completionPerMillionUsd: 0.6 } },
  { match: /deepseek-reasoner|deepseek-r1/i, pricing: { promptPerMillionUsd: 0.55, completionPerMillionUsd: 2.19 } },
  { match: /deepseek/i, pricing: { promptPerMillionUsd: 0.27, completionPerMillionUsd: 1.1 } },
  { match: /grok-3|grok-4/i, pricing: { promptPerMillionUsd: 3.0, completionPerMillionUsd: 15.0 } },
  { match: /mistral-large/i, pricing: { promptPerMillionUsd: 2.0, completionPerMillionUsd: 6.0 } },
  { match: /qwen|llama/i, pricing: { promptPerMillionUsd: 0.2, completionPerMillionUsd: 0.6 } },
];

export function resolveModelUsdPricing(
  provider: string | undefined,
  model: string | undefined,
  explicitPricing?: ModelUsdPricing,
): ModelUsdPricing | null {
  if (explicitPricing) {
    return explicitPricing;
  }

  const pLower = (provider || '').toLowerCase();

  if (pLower === 'codexcli' || pLower === 'ollama' || pLower === 'lmstudio') {
    return null;
  }

  const combined = `${provider || ''}:${model || ''}`;

  for (const rule of KNOWN_USD_PRICING) {
    if (rule.match.test(combined)) {
      return rule.pricing;
    }
  }

  return pLower === 'openailike' || pLower === 'openrouter'
    ? { promptPerMillionUsd: 1.0, completionPerMillionUsd: 3.0 }
    : { promptPerMillionUsd: 1.0, completionPerMillionUsd: 4.0 };
}

export function estimateMessageUsdCost(input: {
  provider?: string;
  model?: string;
  promptTokens: number;
  completionTokens: number;
  pricing?: ModelUsdPricing;
}): number | null {
  const pricing = resolveModelUsdPricing(input.provider, input.model, input.pricing);

  if (!pricing) {
    return null;
  }

  const prompt = Math.max(0, input.promptTokens || 0);
  const completion = Math.max(0, input.completionTokens || 0);

  if (prompt === 0 && completion === 0) {
    return 0;
  }

  const cost =
    (prompt / 1_000_000) * pricing.promptPerMillionUsd + (completion / 1_000_000) * pricing.completionPerMillionUsd;

  return Number(cost.toFixed(6));
}

export function formatUsdCost(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) {
    return '$0.00';
  }

  if (usd < 0.01) {
    return `$${usd.toFixed(4)}`;
  }

  if (usd < 1) {
    return `$${usd.toFixed(3)}`;
  }

  return `$${usd.toFixed(2)}`;
}

export function extractModelPricingFromOpenAiLikeEntry(raw: Record<string, unknown>): ModelUsdPricing | undefined {
  const pricingObj = raw.pricing as Record<string, unknown> | undefined;

  if (pricingObj && typeof pricingObj === 'object') {
    const pRaw = Number(pricingObj.prompt ?? pricingObj.input ?? pricingObj.prompt_price);
    const cRaw = Number(pricingObj.completion ?? pricingObj.output ?? pricingObj.completion_price);

    if (Number.isFinite(pRaw) && Number.isFinite(cRaw) && pRaw >= 0 && cRaw >= 0) {
      // OpenRouter returns price per-token (e.g. 0.0000025), whereas some proxies return per-1M tokens
      const scale = pRaw < 0.01 && cRaw < 0.01 ? 1_000_000 : 1;
      return {
        promptPerMillionUsd: Number((pRaw * scale).toFixed(4)),
        completionPerMillionUsd: Number((cRaw * scale).toFixed(4)),
      };
    }
  }

  const directIn = Number(raw.input_price ?? raw.prompt_price ?? raw.price_per_million_input);
  const directOut = Number(raw.output_price ?? raw.completion_price ?? raw.price_per_million_output);

  if (Number.isFinite(directIn) && Number.isFinite(directOut) && directIn >= 0 && directOut >= 0) {
    const scale = directIn < 0.01 && directOut < 0.01 ? 1_000_000 : 1;
    return {
      promptPerMillionUsd: Number((directIn * scale).toFixed(4)),
      completionPerMillionUsd: Number((directOut * scale).toFixed(4)),
    };
  }

  return undefined;
}

export function formatResetDurationFa(resetAfterSeconds?: number, resetAtUnix?: number): string {
  let seconds = typeof resetAfterSeconds === 'number' ? resetAfterSeconds : 0;

  if (!seconds && typeof resetAtUnix === 'number' && resetAtUnix > 0) {
    seconds = Math.max(0, Math.round(resetAtUnix - Date.now() / 1000));
  }

  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 'به‌زودی';
  }

  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);

  if (days > 0) {
    return `${days.toLocaleString('fa-IR')} روز و ${hours.toLocaleString('fa-IR')} ساعت`;
  }

  if (hours > 0) {
    return `${hours.toLocaleString('fa-IR')} ساعت و ${mins.toLocaleString('fa-IR')} دقیقه`;
  }

  return `${Math.max(1, mins).toLocaleString('fa-IR')} دقیقه`;
}
