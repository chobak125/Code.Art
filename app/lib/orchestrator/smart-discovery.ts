export interface DiscoveryQuestion {
  id: string;
  question: string;
  category?: 'product' | 'audience' | 'design' | 'architecture';
  options: string[];
  multiSelect?: boolean;
  allowCustomText?: boolean;
}

export interface DiscoveryPlan {
  needsClarification: boolean;
  understanding: string;
  questions: DiscoveryQuestion[];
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

  if (clean.startsWith('[APPROVED IMPLEMENTATION PLAN') || clean.startsWith('[CODEART SILENT AUTO-HEAL')) {
    return false;
  }

  return true;
}
