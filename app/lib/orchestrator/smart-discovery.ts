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

/* ------------------------------------------------------------------ */
/*  Intent Classification                                               */
/* ------------------------------------------------------------------ */

/**
 * The four intents the system can auto-detect from a user prompt:
 * - `question`      — the user is asking something, not requesting a build
 * - `ambiguous`     — a build/create request that needs clarification first
 * - `clear_build`   — a well-specified implementation request, ready to go
 * - `continuation`  — a follow-up on an existing conversation topic
 */
export type UserIntent = 'question' | 'ambiguous' | 'clear_build' | 'continuation';

export interface IntentClassification {
  intent: UserIntent;
  confidence: number;
  reason: string;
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

/* ------------------------------------------------------------------ */
/*  Lightweight Heuristic Pre-Filter                                    */
/* ------------------------------------------------------------------ */

const TRIVIAL_PATTERN =
  /^(?:سلام|درود|هلو|hello|hi|hey|صبح بخیر|شب بخیر|خوبی|چطوری|چه خبر|ممنون|مرسی|باشه|اوکی|اوکیه|تایید|تأیید|ادامه بده|continue|thanks|thank you|ok|okay|yes|no|خب|آره|نه)[.!?؟\s]*$/iu;

const QUESTION_INDICATORS_EN =
  /^(?:what|why|how|when|where|who|which|explain|tell me|can you|could you|should|is it|are they|does|do|will|would|compare|difference between|pros and cons|advantages|disadvantages)\b/i;

const QUESTION_INDICATORS_FA =
  /(?:چیه|چیست|چطور|چگونه|چرا|کجاست|کی |کدوم|کدام|توضیح بده|بگو|فرقش چیه|تفاوتش چیه|مقایسه کن|آیا |چه |چند تا|آیا میتواند|میتونه|باید|آیا ممکن)/u;

const BUILD_VERB_PATTERN =
  /\b(?:build|create|implement|make|add|change|edit|fix|update|remove|move|replace|refactor|scaffold|generate|develop|design)\b/i;

const BUILD_VERB_PATTERN_FA =
  /(?:بساز|پیاده‌سازی|پیاده کن|اضافه کن|درست کن|اصلاح کن|تغییر بده|ویرایش کن|بنویس|حذف کن|آپدیت کن|طراحی کن|ایجاد کن|راه‌اندازی کن|گام به گام|مرحله به مرحله)/u;

/**
 * Heuristic intent classification — runs on the client before any API call.
 * This is a fast, zero-cost first pass; the AI clarify engine can override it.
 */
export function classifyUserIntent(prompt: string, hasConversationHistory: boolean): IntentClassification {
  const clean = prompt.trim();

  if (!clean) {
    return { intent: 'question', confidence: 1, reason: 'Empty prompt' };
  }

  if (TRIVIAL_PATTERN.test(clean)) {
    return { intent: 'continuation', confidence: 1, reason: 'Trivial/acknowledgment message' };
  }

  if (clean.startsWith('[APPROVED') || clean.startsWith('[CODEART SILENT AUTO-HEAL')) {
    return { intent: 'continuation', confidence: 1, reason: 'System/internal prompt' };
  }

  const hasQuestionIndicator = QUESTION_INDICATORS_EN.test(clean) || QUESTION_INDICATORS_FA.test(clean);

  const hasBuildVerb = BUILD_VERB_PATTERN.test(clean) || BUILD_VERB_PATTERN_FA.test(clean);
  const isShort = clean.length < 40;

  if (hasConversationHistory) {
    return { intent: 'continuation', confidence: 0.8, reason: 'Follow-up in existing conversation' };
  }

  if (hasQuestionIndicator && !hasBuildVerb) {
    return { intent: 'question', confidence: 0.9, reason: 'Question detected without build verbs' };
  }

  if (hasBuildVerb && !hasQuestionIndicator) {
    return { intent: isShort ? 'ambiguous' : 'clear_build', confidence: 0.85, reason: 'Build verb detected' };
  }

  if (hasBuildVerb && hasQuestionIndicator) {
    return { intent: 'ambiguous', confidence: 0.7, reason: 'Mixed question and build intent' };
  }

  return { intent: isShort ? 'ambiguous' : 'clear_build', confidence: 0.6, reason: 'No strong signal' };
}

/**
 * Hard ceiling for clarification rounds. Round 1 opens the material
 * ambiguities; round 2 is a FINAL, answers-driven pass that may only ask
 * about blocking decisions the first round's answers newly revealed.
 * Anything beyond two rounds hurts more than it helps and is never sent.
 */
export const MAX_DISCOVERY_ROUNDS = 2;

/** Marker embedded by DiscoveryCard when it enriches the prompt with answers. */
export const DISCOVERY_ANSWERS_MARKER = 'پاسخ‌های کاربر به سؤالات شفاف‌سازی:';

/**
 * Decides whether the AI clarification engine should be invoked.
 * NEVER fabricates static/canned questions — the AI alone decides whether
 * questions are needed and generates every question dynamically.
 *
 * Runs for both `build` and `plan` modes. Discovery is always available —
 * the AI decides whether questions are needed based on the prompt.
 */
export function shouldAskDiscoveryQuestions(prompt: string, mode: 'build' | 'plan' | 'discuss', round = 1): boolean {
  if (round > MAX_DISCOVERY_ROUNDS) {
    return false;
  }

  if (mode === 'discuss') {
    return false;
  }

  const clean = prompt.trim();

  if (clean.length < 6) {
    return false;
  }

  if (TRIVIAL_PATTERN.test(clean)) {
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

  if (TRIVIAL_PATTERN.test(clean)) {
    return false;
  }

  return clean.length >= 8;
}
