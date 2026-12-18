export interface AutoHealState {
  attempts: number;
  maxAttempts: number;
  lastErrorSignature: string | null;
  exhausted: boolean;

  /** Phase 13 — verification token consumed by the last heal attempt. */
  lastVerificationToken: string | null;
}

export interface AutoHealDecision {
  shouldHeal: boolean;
  attemptNumber: number;
  escalateToStrongModel: boolean;
  reason?: string;
}

/**
 * Phase 13 — every heal attempt must consume a fresh verification token
 * produced by a new audit run; reusing a token means the verification is stale.
 */
export interface AutoHealVerification {
  token: string;
}

export const DEFAULT_MAX_AUTO_HEAL_ATTEMPTS = 2;

export function createAutoHealState(maxAttempts = DEFAULT_MAX_AUTO_HEAL_ATTEMPTS): AutoHealState {
  return {
    attempts: 0,
    maxAttempts: Math.max(1, maxAttempts),
    lastErrorSignature: null,
    exhausted: false,
    lastVerificationToken: null,
  };
}

function fingerprintError(diagnostic: string): string {
  return diagnostic.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 260);
}

/**
 * Decides whether CodeArt should run another silent AI repair round,
 * prevents repeating identical unfixable errors, and signals escalation to the Strong model
 * on attempt 2+.
 *
 * Phase 13 — when a verification token is supplied, the attempt is only allowed
 * with a fresh token: an empty or already-consumed token fails closed so a heal
 * round can never be justified by stale verification evidence.
 */
export function evaluateAutoHealAttempt(
  state: AutoHealState,
  diagnostic: string,
  verification?: AutoHealVerification,
): { nextState: AutoHealState; decision: AutoHealDecision } {
  const cleanDiag = diagnostic.trim();

  if (!cleanDiag) {
    return {
      nextState: state,
      decision: { shouldHeal: false, attemptNumber: state.attempts, escalateToStrongModel: false, reason: 'no-error' },
    };
  }

  if (verification !== undefined) {
    const token = typeof verification.token === 'string' ? verification.token.trim() : '';

    if (!token) {
      return {
        nextState: state,
        decision: {
          shouldHeal: false,
          attemptNumber: state.attempts,
          escalateToStrongModel: false,
          reason: 'invalid-verification',
        },
      };
    }

    if (token === state.lastVerificationToken) {
      return {
        nextState: { ...state, exhausted: true },
        decision: {
          shouldHeal: false,
          attemptNumber: state.attempts,
          escalateToStrongModel: false,
          reason: 'stale-verification',
        },
      };
    }
  }

  if (state.attempts >= state.maxAttempts) {
    return {
      nextState: { ...state, exhausted: true },
      decision: {
        shouldHeal: false,
        attemptNumber: state.attempts,
        escalateToStrongModel: false,
        reason: 'max-attempts-reached',
      },
    };
  }

  const signature = fingerprintError(cleanDiag);

  if (state.lastErrorSignature && state.lastErrorSignature === signature && state.attempts >= 2) {
    return {
      nextState: { ...state, exhausted: true },
      decision: {
        shouldHeal: false,
        attemptNumber: state.attempts,
        escalateToStrongModel: false,
        reason: 'duplicate-error-loop',
      },
    };
  }

  const nextAttempt = state.attempts + 1;

  return {
    nextState: {
      ...state,
      attempts: nextAttempt,
      lastErrorSignature: signature,
      exhausted: false,
      lastVerificationToken: verification ? verification.token.trim() || null : state.lastVerificationToken,
    },
    decision: {
      shouldHeal: true,
      attemptNumber: nextAttempt,
      escalateToStrongModel: nextAttempt >= 2,
    },
  };
}

export function buildSilentAutoHealPrompt(diagnostic: string, attemptNumber: number, maxAttempts: number): string {
  return [
    `[CODEART SILENT AUTO-HEAL — ATTEMPT ${attemptNumber}/${maxAttempts}]`,
    'Automated CodeArt quality & browser verification detected the following blocking issues in the workspace:',
    '',
    diagnostic.trim(),
    '',
    'Fix ONLY the listed blocking issues with the smallest possible edits:',
    '- Do NOT use `// @ts-nocheck` or `// @ts-ignore`.',
    '- Wire only the controls listed as dead/unwired to real working state.',
    '- If the token layer still carries scaffold values, write the locked palette into src/index.css `:root`/`.dark` as H S% L% triples and consume it through semantic token classes.',
    '- Eliminate the listed browser console/runtime exceptions and ensure `#root` renders cleanly.',
    '- Do NOT refactor or restyle files that are not referenced above; keep every change surgical so the turn stays fast.',
    '- Keep your response concise in Persian once fixed.',
  ].join('\n');
}
