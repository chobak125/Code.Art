import {
  AUTO_MODEL_ID,
  inferTaskKindFromPrompt,
  routeTaskToModel,
  selectLightAndStrongModels,
  type ModelTaskKind,
  type RoutedModelDecision,
} from '~/lib/modules/llm/model-router';
import type { ModelInfo } from '~/lib/modules/llm/types';

export type NanoClassifierFn = (prompt: string, lightModel: string) => Promise<'light' | 'strong' | null>;

export interface HybridRouteInput {
  requestedModel: string;
  availableModels: Array<ModelInfo | string>;
  prompt: string;
  chatMode: 'build' | 'discuss';
  existingFileCount: number;
  isAutoHeal?: boolean;
  autoHealAttempt?: number;

  /** Optional explicit task role (bypasses Layer 2 classifier with 0ms latency) */
  explicitTaskKind?: ModelTaskKind;

  /** Optional ultra-fast Nano-Classifier callback for ambiguous mid-project edits */
  nanoClassifier?: NanoClassifierFn;

  /** Strict timeout budget for Layer 2 Nano-Classifier so TTFT is never harmed */
  classifierTimeoutMs?: number;
}

const DEFAULT_CLASSIFIER_TIMEOUT_MS = 2_200;

/**
 * Parses a tiny Nano-Classifier response ("LIGHT" or "STRONG") safely.
 */
export function parseNanoClassifierVerdict(raw: string): 'light' | 'strong' | null {
  const clean = String(raw || '')
    .trim()
    .toUpperCase();

  if (!clean) {
    return null;
  }

  if (/\bSTRONG\b/.test(clean) && !/\bLIGHT\b/.test(clean)) {
    return 'strong';
  }

  if (/\bLIGHT\b/.test(clean) && !/\bSTRONG\b/.test(clean)) {
    return 'light';
  }

  return null;
}

/**
 * Builds the ultra-compact Nano-Classifier prompt (outputs 1 word: LIGHT or STRONG).
 */
export function buildNanoClassifierPrompt(userPrompt: string): string {
  return [
    'Classify this software edit request on an existing project into ONE tier:',
    '- LIGHT: trivial copy/text change, color/theme tweak, spacing/padding adjustment, icon swap, or single-element visual styling.',
    '- STRONG: new feature, business logic, state management, API/data fetching, database schema, authentication, multi-file refactor, complex animation, or bug debugging.',
    'Reply with ONLY one word: LIGHT or STRONG.',
    '',
    `Request: ${userPrompt.trim().slice(0, 600)}`,
  ].join('\n');
}

/**
 * Lovable / Cursor-grade 3-Layer Hybrid Model Router:
 * - Layer 1 (0ms): Deterministic role routing (auxiliary -> light; greenfield/plan/DB/auth -> strong; explicit user choice respected).
 * - Layer 2 (~150-400ms, strict 2.2s timeout): Nano-Classifier ONLY for ambiguous mid-project edits (`existingFileCount > 0`), with instant fallback to heuristic.
 * - Layer 3 (Auto-Escalation): `autoHealAttempt >= 2` unconditionally escalates to the flagship strong model.
 */
export async function routeTaskHybrid(input: HybridRouteInput): Promise<RoutedModelDecision> {
  const isAuto =
    !input.requestedModel || input.requestedModel === AUTO_MODEL_ID || input.requestedModel === 'codex-auto';

  // Layer 1a: Explicit user-pinned model
  if (!isAuto) {
    return {
      model: input.requestedModel,
      tier: 'strong',
      wasAutoRouted: false,
      reason: 'user-selected-model',
    };
  }

  // Layer 3: Auto-Escalation on repeated failures
  if (input.isAutoHeal && (input.autoHealAttempt ?? 0) >= 2) {
    return routeTaskToModel({
      requestedModel: input.requestedModel,
      availableModels: input.availableModels,
      taskKind: 'auto-heal',
      autoHealAttempt: input.autoHealAttempt,
    });
  }

  // Layer 1b: Explicit auxiliary / heavy role (0ms latency)
  if (input.explicitTaskKind) {
    return routeTaskToModel({
      requestedModel: input.requestedModel,
      availableModels: input.availableModels,
      taskKind: input.explicitTaskKind,
      autoHealAttempt: input.autoHealAttempt,
    });
  }

  const heuristicKind = inferTaskKindFromPrompt({
    prompt: input.prompt,
    chatMode: input.chatMode,
    existingFileCount: input.existingFileCount,
    isAutoHeal: input.isAutoHeal,
  });

  // Layer 1c: Greenfield builds, discuss mode, DB/auth, or auto-heal have deterministic routing (0ms)
  if (
    input.existingFileCount === 0 ||
    input.chatMode === 'discuss' ||
    input.isAutoHeal ||
    heuristicKind === 'greenfield-build' ||
    heuristicKind === 'database-schema'
  ) {
    return routeTaskToModel({
      requestedModel: input.requestedModel,
      availableModels: input.availableModels,
      taskKind: heuristicKind,
      autoHealAttempt: input.autoHealAttempt,
    });
  }

  // Layer 2: Ambiguous mid-project edit — consult ultra-fast Nano-Classifier if available
  const { light, strong } = selectLightAndStrongModels(input.availableModels);

  if (input.nanoClassifier && light && strong && light !== strong) {
    const timeoutMs = input.classifierTimeoutMs ?? DEFAULT_CLASSIFIER_TIMEOUT_MS;

    try {
      const verdict = await Promise.race<'light' | 'strong' | null>([
        input.nanoClassifier(buildNanoClassifierPrompt(input.prompt), light).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);

      if (verdict === 'light') {
        return {
          model: light,
          tier: 'light',
          wasAutoRouted: true,
          reason: 'nano-classifier-light',
        };
      }

      if (verdict === 'strong') {
        return {
          model: strong,
          tier: 'strong',
          wasAutoRouted: true,
          reason: 'nano-classifier-strong',
        };
      }
    } catch {
      /* instant fallback to heuristic */
    }
  }

  return routeTaskToModel({
    requestedModel: input.requestedModel,
    availableModels: input.availableModels,
    taskKind: heuristicKind,
    autoHealAttempt: input.autoHealAttempt,
  });
}
