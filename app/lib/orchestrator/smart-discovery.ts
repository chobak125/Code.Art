export interface DiscoveryOption {
  label: string;
  description?: string;

  /** Optional hex color palette swatches (e.g. ["#0f172a", "#10b981", "#f8fafc"]) for visual design choices */
  swatches?: string[];
}

export interface DiscoveryQuestion {
  id: string;
  question: string;
  category?: 'product' | 'audience' | 'design' | 'architecture';
  options: Array<string | DiscoveryOption>;
  multiSelect?: boolean;
  allowCustomText?: boolean;
}

export interface DiscoveryPlan {
  needsClarification: boolean;
  understanding: string;
  questions: DiscoveryQuestion[];
}

export function normalizeDiscoveryOption(option: string | DiscoveryOption): DiscoveryOption {
  if (typeof option === 'string') {
    return { label: option };
  }

  return {
    label: option.label,
    description: option.description,
    swatches: Array.isArray(option.swatches)
      ? option.swatches.filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c)).slice(0, 5)
      : undefined,
  };
}

/**
 * Lightweight pre-filter deciding whether to ask the AI analyst (`/api/clarify`)
 * to inspect the prompt for genuine ambiguities.
 * NEVER fabricates static/canned questions — the AI alone decides whether questions
 * are needed and generates every question dynamically for the exact prompt.
 */
export function shouldAskDiscoveryQuestions(prompt: string, mode: 'build' | 'plan' | 'discuss'): boolean {
  if (mode === 'discuss') {
    return false;
  }

  const clean = prompt.trim();

  if (clean.length < 6) {
    return false;
  }

  if (/^(?:باشه|اوکی|ادامه بده|تأیید|تایید|yes|ok|okay|continue)[.!\s]*$/iu.test(clean)) {
    return false;
  }

  if (clean.startsWith('[APPROVED') || clean.startsWith('[CODEART SILENT AUTO-HEAL')) {
    return false;
  }

  return true;
}

/** Prevent casual messages from entering the expensive Build/Agent pipeline. */
export function isActionableBuildRequest(prompt: string): boolean {
  const clean = prompt.trim();

  if (!clean) {
    return false;
  }

  if (
    /^(?:سلام|درود|هلو|hello|hi|hey|صبح بخیر|شب بخیر|خوبی|چطوری|چه خبر|ممنون|مرسی|باشه|اوکی|اوکیه|تایید|تأیید|ادامه بده|continue|thanks|thank you|ok|okay)[.!؟?\s]*$/iu.test(
      clean,
    )
  ) {
    return false;
  }

  return clean.length >= 8;
}
