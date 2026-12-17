/**
 * Phase 13 — canonical verification vocabulary and evidence gate.
 *
 * The state vocabulary is intentionally identical to the shared
 * `ExecutionVerificationState` contract (`passed/failed/unavailable/not-run`)
 * so API, Web Codex and Desktop Codex report verification with the same
 * semantics. `not-required` survives only as a legacy journal input and is
 * normalized to `not-run` on read.
 */
export type VerificationState = 'passed' | 'failed' | 'unavailable' | 'not-run';

/** Legacy alias kept for historical readers; always normalized before use. */
export type BrowserVerificationState = VerificationState | 'not-required';

/** Every evidence dimension is recorded separately; none is inferred from another. */
export type VerificationEvidenceCategory =
  'visual' | 'responsive' | 'accessibility' | 'rtl' | 'functional' | 'run' | 'test';

export interface VerificationEvidenceRecord {
  category: VerificationEvidenceCategory;
  state: VerificationState;
  summary: string;
}

const VERIFICATION_STATES: ReadonlySet<string> = new Set(['passed', 'failed', 'unavailable', 'not-run']);

export function normalizeVerificationState(value: unknown, previewRequired: boolean): VerificationState {
  if (typeof value === 'string' && VERIFICATION_STATES.has(value)) {
    return value as VerificationState;
  }

  /*
   * Legacy journals may still carry `not-required`; it means "no verification
   * ran because none was needed", which is exactly `not-run` today.
   */
  if (value === 'not-required') {
    return 'not-run';
  }

  /*
   * Anything missing or malformed fails closed: a required preview without a
   * real audit result is `unavailable`, never `passed` or `not-run`.
   */
  return previewRequired ? 'unavailable' : 'not-run';
}

/**
 * Fail-closed completion gate. A required criterion is satisfied only by a
 * `passed` verification; `unavailable`, `failed` and `not-run` never pass it.
 */
export function browserVerificationAllowsCompletion(
  state: BrowserVerificationState,
  previewRequired: boolean,
): boolean {
  const normalized = normalizeVerificationState(state, previewRequired);

  if (previewRequired) {
    return normalized === 'passed';
  }

  return normalized === 'passed' || normalized === 'not-run';
}

export function readLegacyBrowserVerification(
  value: BrowserVerificationState | boolean | undefined,
  previewRequired: boolean,
): VerificationState {
  if (value === true) {
    return 'passed';
  }

  if (value === false) {
    return 'failed';
  }

  return normalizeVerificationState(value, previewRequired);
}

/**
 * Phase 13 — the preview requirement comes from the recorded plan criterion
 * when one exists. It is never a blind `true` default: without an explicit
 * decision or a plan criterion, a runnable workspace source tree implies a
 * preview requirement and an empty/discussion turn does not.
 */
export interface PreviewRequirementInput {
  /** Explicit caller decision (e.g. an approved plan criterion surfaced by the client). */
  previewRequired?: boolean;

  /** The recorded agent plan requires a preview. */
  planRequiresPreview?: boolean;

  /** Any planned criterion demands preview evidence. */
  criteriaRequirePreview?: boolean;

  /** The workspace actually contains project source files. */
  hasSourceFiles?: boolean;
}

export type PreviewRequirementSource = 'explicit' | 'plan-criterion' | 'workspace' | 'default';

export function resolvePreviewRequirement(input: PreviewRequirementInput): {
  required: boolean;
  source: PreviewRequirementSource;
} {
  if (typeof input.previewRequired === 'boolean') {
    return { required: input.previewRequired, source: 'explicit' };
  }

  if (input.planRequiresPreview === true || input.criteriaRequirePreview === true) {
    return { required: true, source: 'plan-criterion' };
  }

  if (input.hasSourceFiles === true) {
    return { required: true, source: 'workspace' };
  }

  return { required: false, source: 'default' };
}

export interface VerificationEvidenceInput {
  /** Normalized browser verification state of the whole audit. */
  browserState: VerificationState;

  /** Per-dimension results of the headless preview quality probe, when available. */
  qualityDimensions?: Partial<
    Record<'functional' | 'visual' | 'responsive' | 'accessibility' | 'rtl', { passed: boolean }>
  >;

  /** Command/run evidence observed for this turn; defaults to `not-run`. */
  runState?: VerificationState;

  /** Test evidence observed for this turn; defaults to `not-run`. */
  testState?: VerificationState;
}

/**
 * Phase 13 — visual, responsive, accessibility, RTL, functional, run and test
 * evidence are recorded as seven separate categories. A missing dimension is
 * never silently merged into another one.
 */
export function buildVerificationEvidenceRecords(input: VerificationEvidenceInput): VerificationEvidenceRecord[] {
  const fromAudit = (
    category: VerificationEvidenceCategory,
    dimension: 'functional' | 'visual' | 'responsive' | 'accessibility' | 'rtl',
  ): VerificationEvidenceRecord => {
    const result = input.qualityDimensions?.[dimension];

    if (result) {
      return {
        category,
        state: result.passed ? 'passed' : 'failed',
        summary: result.passed ? `${category} evidence passed.` : `${category} evidence failed.`,
      };
    }

    return {
      category,
      state: input.browserState,
      summary: `${category} evidence follows the browser audit state (${input.browserState}).`,
    };
  };

  return [
    fromAudit('functional', 'functional'),
    fromAudit('visual', 'visual'),
    fromAudit('responsive', 'responsive'),
    fromAudit('accessibility', 'accessibility'),
    fromAudit('rtl', 'rtl'),
    {
      category: 'run',
      state: normalizeVerificationState(input.runState, false),
      summary: 'Run evidence is recorded separately from preview evidence.',
    },
    {
      category: 'test',
      state: normalizeVerificationState(input.testState, false),
      summary: 'Test evidence is recorded separately from preview evidence.',
    },
  ];
}
