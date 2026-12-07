import type { ModelInfo } from './types';

export const AUTO_MODEL_ID = 'auto';

export type ModelTaskKind =
  | 'summary'
  | 'select-context'
  | 'enhancer'
  | 'suggestions'
  | 'quick-edit'
  | 'discuss-simple'
  | 'greenfield-build'
  | 'complex-feature'
  | 'database-schema'
  | 'auto-heal';

export type ModelTier = 'light' | 'strong';

export interface ModelRouterOverrides {
  lightModel?: string;
  strongModel?: string;
}

export interface RoutedModelDecision {
  model: string;
  tier: ModelTier;
  wasAutoRouted: boolean;
  reason: string;
}

const LIGHT_PATTERNS: RegExp[] = [
  /\bluna\b/i,
  /\bmini\b/i,
  /\bflash(?:-lite)?\b/i,
  /\bhaiku\b/i,
  /\bnano\b/i,
  /\bfast\b/i,
  /\bsmall\b/i,
  /\blite\b/i,
  /\bspark\b/i,
  /\binstant\b/i,
];

const STRONG_PATTERNS: RegExp[] = [
  /\bsol\b/i,
  /\bopus\b/i,
  /\bsonnet\b/i,
  /\bpro\b/i,
  /\bmax\b/i,
  /\bo[134]\b/i,
  /\bgpt-5(?:\.[1-9])?(?!.*mini|.*nano|.*luna)/i,
  /\bcodex(?!.*mini|.*luna)/i,
  /\bhigh\b/i,
  /\breason/i,
];

export function scoreModelStrength(modelName: string): number {
  const name = modelName.toLowerCase();

  let score = 50;

  if (LIGHT_PATTERNS.some((p) => p.test(name))) {
    score -= 30;
  }

  if (STRONG_PATTERNS.some((p) => p.test(name))) {
    score += 35;
  }

  // Prefer newer major/minor version numbers slightly (e.g. 6.1 > 5.6 > 4.1)
  const verMatch = name.match(/(\d+)\.(\d+)/);

  if (verMatch) {
    score += Math.min(20, Number(verMatch[1]) * 2 + Number(verMatch[2]) * 0.5);
  }

  return score;
}

export function selectLightAndStrongModels(
  models: Array<Pick<ModelInfo, 'name'> | string>,
  overrides?: ModelRouterOverrides,
): { light: string | null; strong: string | null } {
  const names = models
    .map((m) => (typeof m === 'string' ? m : m.name))
    .filter((n) => Boolean(n) && n !== AUTO_MODEL_ID && n !== 'codex-auto');

  if (names.length === 0) {
    return {
      light: overrides?.lightModel || null,
      strong: overrides?.strongModel || null,
    };
  }

  const scored = [...names]
    .map((name) => ({ name, score: scoreModelStrength(name) }))
    .sort((a, b) => a.score - b.score);

  const detectedLight = scored[0].name;
  const detectedStrong = scored[scored.length - 1].name;

  return {
    light: overrides?.lightModel && names.includes(overrides.lightModel) ? overrides.lightModel : detectedLight,
    strong: overrides?.strongModel && names.includes(overrides.strongModel) ? overrides.strongModel : detectedStrong,
  };
}

export function inferTaskKindFromPrompt(input: {
  prompt: string;
  chatMode: 'build' | 'discuss';
  existingFileCount: number;
  isAutoHeal?: boolean;
}): ModelTaskKind {
  if (input.isAutoHeal) {
    return 'auto-heal';
  }

  const prompt = input.prompt.trim();

  if (input.chatMode === 'discuss') {
    return prompt.length < 220 ? 'discuss-simple' : 'complex-feature';
  }

  if (input.existingFileCount === 0) {
    return 'greenfield-build';
  }

  if (
    /(?:دیتابیس|پایگاه داده|جدول|پستگرس|احراز هویت|لاگین|ورود|ثبت[\u200c\s]?نام|database|schema|postgres|supabase|auth)/i.test(
      prompt,
    )
  ) {
    return 'database-schema';
  }

  // Short prompts that still require real engineering/logic (API wiring, state, charts, booking, payments, animations)
  const hasComplexEngineeringIntent =
    /(?:صفحه جدید|قابلیت جدید|نمودار|چارت|api|دیتابیس|داشبورد|زنده کن|متصل کن|واچ[\u200c\s]?لیست|رزرو|نوبت|تقویم|پرداخت|سبد خرید|انیمیشن|فیلتر|جستجو|بک[\u200c\s]?اند|ریسپانسیو|new page|chart|dashboard|live|fetch|integrate|booking|calendar|payment|animation|filter|search|backend|refactor)/i.test(
      prompt,
    );

  const isSmallUiTweak =
    prompt.length < 130 &&
    !hasComplexEngineeringIntent &&
    /(?:رنگ|فونت|متن|عنوان|تایتل|حاشیه|فاصله|اندازه|تغییر نام|آیکون|کپی|color|font|rename|padding|margin|copy|text|label|icon|typo)/i.test(
      prompt,
    );

  return isSmallUiTweak ? 'quick-edit' : 'complex-feature';
}

export function routeTaskToModel(input: {
  requestedModel: string;
  availableModels: Array<Pick<ModelInfo, 'name'> | string>;
  taskKind: ModelTaskKind;
  autoHealAttempt?: number;
  overrides?: ModelRouterOverrides;
}): RoutedModelDecision {
  const isAuto = input.requestedModel === AUTO_MODEL_ID || input.requestedModel === 'codex-auto';
  const { light, strong } = selectLightAndStrongModels(input.availableModels, input.overrides);

  const needsStrong =
    input.taskKind === 'greenfield-build' ||
    input.taskKind === 'complex-feature' ||
    input.taskKind === 'database-schema' ||
    (input.taskKind === 'auto-heal' && (input.autoHealAttempt ?? 1) >= 2);

  const tier: ModelTier = needsStrong ? 'strong' : 'light';

  if (!isAuto) {
    /*
     * Even if user picked a fixed model, auxiliary background tasks use light if available?
     * Respect explicit manual model choice for main build turns; only escalate if explicitly auto.
     */
    return {
      model: input.requestedModel,
      tier,
      wasAutoRouted: false,
      reason: 'manual-selection',
    };
  }

  const picked = (tier === 'strong' ? strong || light : light || strong) || input.requestedModel;

  return {
    model: picked,
    tier,
    wasAutoRouted: true,
    reason:
      input.taskKind === 'auto-heal' && (input.autoHealAttempt ?? 1) >= 2
        ? 'auto-heal-escalation'
        : `auto-${input.taskKind}`,
  };
}

const ROUTER_OVERRIDES_STORAGE_KEY = 'codeart_model_router_overrides_v1';

export function getStoredModelRouterOverrides(providerName?: string): ModelRouterOverrides {
  if (typeof window === 'undefined' || !providerName) {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(ROUTER_OVERRIDES_STORAGE_KEY);

    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as Record<string, ModelRouterOverrides>;

    return parsed[providerName] ?? {};
  } catch {
    return {};
  }
}

export function setStoredModelRouterOverrides(providerName: string, overrides: ModelRouterOverrides): void {
  if (typeof window === 'undefined' || !providerName) {
    return;
  }

  try {
    const raw = window.localStorage.getItem(ROUTER_OVERRIDES_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, ModelRouterOverrides>) : {};
    parsed[providerName] = overrides;
    window.localStorage.setItem(ROUTER_OVERRIDES_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    /* ignore storage quota errors */
  }
}
