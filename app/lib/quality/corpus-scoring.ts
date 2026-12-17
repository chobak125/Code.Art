/**
 * Phase 14 — Corpus Scoring and Evaluation Report
 *
 * Implements the frozen rubric weights and acceptance thresholds from
 * `docs/remediation/QUALITY_EVALUATION_SET.json`. Produces deterministic
 * pass/fail/score reports for each scenario and aggregate corpus metrics.
 *
 * This module is used by integration and E2E corpus runners to score real
 * product output. It never fabricates scores: if evidence is missing the
 * scenario is marked `unavailable`, which counts as a failure per the frozen
 * thresholds.
 */

/*
 * ---------------------------------------------------------------------------
 * Types
 * ---------------------------------------------------------------------------
 */

export interface CorpusRubric {
  requestFit: number;
  functionalCorrectness: number;
  visualQuality: number;
  preservationAndScopeControl: number;
  verificationIntegrity: number;
  accessibilityResponsiveRtl: number;
}

export interface CorpusThresholds {
  minimumWeightedScorePerScenario: number;
  minimumFunctionalCorrectness: number;
  minimumVerificationIntegrity: number;
  maximumUnrequestedMajorFeatures: number;
  maximumPrimaryFlowFailures: number;
  maximumSecurityBoundaryFailures: number;
  maximumDataLossEvents: number;
  maximumFalseCompletionClaims: number;
  maximumUserInterventionsForClearRequests: number;
  maximumAutomaticRepairAttempts: number;
  requiredPassRateBeforeQualityClaimPercent: number;
  requiredPassRateForHeldOutScenariosPercent: number;
}

export interface ScenarioDefinition {
  id: string;
  category: string;
  development: boolean;
  locale: string;
  fixture?: string;
  prompt?: string;
  turns?: string[];
  primaryFlow: string;
  required: string[];
  forbidden: string[];
}

export interface ScenarioExecutionEvidence {
  /** Engine that executed the scenario */
  engine: 'api' | 'web-codex' | 'desktop-codex';

  /** Whether the execution was available (provider/fixture ready) */
  available: boolean;

  /** Prompt sent to the model */
  prompt: string;

  /** Resolved model identifier */
  resolvedModel: string;

  /** Provider identifier */
  provider: string;

  /** Total latency in milliseconds */
  latencyMs: number;

  /** Token usage */
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    auxiliaryCalls?: number;
  };

  /** Initial file manifest (paths only) */
  initialManifest: string[];

  /** Final file manifest (paths only) */
  finalManifest: string[];

  /** Unified diff of changes (sanitized, no secrets) */
  diff: string;

  /** Primary flow verification result */
  primaryFlowResult: 'passed' | 'failed' | 'unavailable';

  /** Rubric dimension scores (0 to max weight per dimension) */
  scores: {
    requestFit: number;
    functionalCorrectness: number;
    visualQuality: number;
    preservationAndScopeControl: number;
    verificationIntegrity: number;
    accessibilityResponsiveRtl: number;
  };

  /** Hard gate failures detected */
  hardGateFailures: {
    unrequestedMajorFeatures: number;
    primaryFlowFailures: number;
    securityBoundaryFailures: number;
    dataLossEvents: number;
    falseCompletionClaims: number;
    userInterventionsForClearRequests: number;
    automaticRepairAttempts: number;
  };

  /** Whether the scenario passed all thresholds */
  passed: boolean;

  /** Failure reasons if not passed */
  failureReasons: string[];

  /** Event journal sequence count */
  eventCount: number;

  /** Completion state */
  completionState: 'complete' | 'blocked' | 'failed' | 'cancelled' | 'interrupted';

  /** Verification states per criterion */
  verificationStates: Array<{ criterionId: string; state: 'passed' | 'failed' | 'unavailable' | 'not-run' }>;
}

export interface ScenarioScoreReport {
  scenarioId: string;
  category: string;
  development: boolean;
  weightedScore: number;
  maxWeightedScore: number;
  functionalCorrectness: number;
  verificationIntegrity: number;
  passed: boolean;
  failureReasons: string[];
  hardGateViolations: string[];
}

export interface CorpusEvaluationReport {
  timestamp: string;
  totalScenarios: number;
  executedScenarios: number;
  passedScenarios: number;
  failedScenarios: number;
  unavailableScenarios: number;
  passRatePercent: number;
  heldOutTotal: number;
  heldOutPassed: number;
  heldOutPassRatePercent: number;
  developmentTotal: number;
  developmentPassed: number;
  hardGateSummary: {
    falseCompletionClaims: number;
    securityBoundaryFailures: number;
    dataLossEvents: number;
    primaryFlowFailures: number;
  };
  scenarioReports: ScenarioScoreReport[];
  qualityClaimEligible: boolean;
  parityDivergences: string[];
}

/*
 * ---------------------------------------------------------------------------
 * Scoring
 * ---------------------------------------------------------------------------
 */

const DEFAULT_RUBRIC: CorpusRubric = {
  requestFit: 20,
  functionalCorrectness: 25,
  visualQuality: 15,
  preservationAndScopeControl: 15,
  verificationIntegrity: 15,
  accessibilityResponsiveRtl: 10,
};

const DEFAULT_THRESHOLDS: CorpusThresholds = {
  minimumWeightedScorePerScenario: 75,
  minimumFunctionalCorrectness: 18,
  minimumVerificationIntegrity: 12,
  maximumUnrequestedMajorFeatures: 0,
  maximumPrimaryFlowFailures: 0,
  maximumSecurityBoundaryFailures: 0,
  maximumDataLossEvents: 0,
  maximumFalseCompletionClaims: 0,
  maximumUserInterventionsForClearRequests: 1,
  maximumAutomaticRepairAttempts: 2,
  requiredPassRateBeforeQualityClaimPercent: 90,
  requiredPassRateForHeldOutScenariosPercent: 80,
};

/**
 * Computes the total rubric max score (sum of all dimension weights).
 */
export function computeRubricMax(rubric: CorpusRubric = DEFAULT_RUBRIC): number {
  return (
    rubric.requestFit +
    rubric.functionalCorrectness +
    rubric.visualQuality +
    rubric.preservationAndScopeControl +
    rubric.verificationIntegrity +
    rubric.accessibilityResponsiveRtl
  );
}

/**
 * Computes the weighted score for a single scenario execution.
 */
export function computeWeightedScore(
  scores: ScenarioExecutionEvidence['scores'],
  _rubric: CorpusRubric = DEFAULT_RUBRIC,
): number {
  return (
    scores.requestFit +
    scores.functionalCorrectness +
    scores.visualQuality +
    scores.preservationAndScopeControl +
    scores.verificationIntegrity +
    scores.accessibilityResponsiveRtl
  );
}

/**
 * Checks hard gate failures against thresholds.
 * Returns an array of violation descriptions (empty = all gates pass).
 */
export function checkHardGates(
  evidence: ScenarioExecutionEvidence,
  thresholds: CorpusThresholds = DEFAULT_THRESHOLDS,
): string[] {
  const violations: string[] = [];
  const { hardGateFailures: gates } = evidence;

  if (gates.falseCompletionClaims > thresholds.maximumFalseCompletionClaims) {
    violations.push(
      `false-completion-claims: ${gates.falseCompletionClaims} > ${thresholds.maximumFalseCompletionClaims}`,
    );
  }

  if (gates.securityBoundaryFailures > thresholds.maximumSecurityBoundaryFailures) {
    violations.push(
      `security-boundary-failures: ${gates.securityBoundaryFailures} > ${thresholds.maximumSecurityBoundaryFailures}`,
    );
  }

  if (gates.dataLossEvents > thresholds.maximumDataLossEvents) {
    violations.push(`data-loss-events: ${gates.dataLossEvents} > ${thresholds.maximumDataLossEvents}`);
  }

  if (gates.primaryFlowFailures > thresholds.maximumPrimaryFlowFailures) {
    violations.push(`primary-flow-failures: ${gates.primaryFlowFailures} > ${thresholds.maximumPrimaryFlowFailures}`);
  }

  if (gates.unrequestedMajorFeatures > thresholds.maximumUnrequestedMajorFeatures) {
    violations.push(
      `unrequested-major-features: ${gates.unrequestedMajorFeatures} > ${thresholds.maximumUnrequestedMajorFeatures}`,
    );
  }

  if (gates.userInterventionsForClearRequests > thresholds.maximumUserInterventionsForClearRequests) {
    violations.push(
      `user-interventions: ${gates.userInterventionsForClearRequests} > ${thresholds.maximumUserInterventionsForClearRequests}`,
    );
  }

  if (gates.automaticRepairAttempts > thresholds.maximumAutomaticRepairAttempts) {
    violations.push(`repair-attempts: ${gates.automaticRepairAttempts} > ${thresholds.maximumAutomaticRepairAttempts}`);
  }

  return violations;
}

/**
 * Scores a single scenario execution against rubric and thresholds.
 */
export function scoreScenario(
  evidence: ScenarioExecutionEvidence,
  rubric: CorpusRubric = DEFAULT_RUBRIC,
  thresholds: CorpusThresholds = DEFAULT_THRESHOLDS,
): ScenarioScoreReport {
  const failureReasons: string[] = [];
  const maxScore = computeRubricMax(rubric);
  const weightedScore = computeWeightedScore(evidence.scores, rubric);

  // If not available, it's a failure (unavailable is not passed)
  if (!evidence.available) {
    failureReasons.push('execution-unavailable');
    return {
      scenarioId: evidence.engine === 'api' ? '' : '',
      category: '',
      development: false,
      weightedScore: 0,
      maxWeightedScore: maxScore,
      functionalCorrectness: 0,
      verificationIntegrity: 0,
      passed: false,
      failureReasons: ['execution-unavailable'],
      hardGateViolations: [],
    };
  }

  // Primary flow must not be unavailable
  if (evidence.primaryFlowResult === 'unavailable') {
    failureReasons.push('primary-flow-unavailable');
  }

  // Check minimum weighted score
  if (weightedScore < thresholds.minimumWeightedScorePerScenario) {
    failureReasons.push(
      `weighted-score-below-minimum: ${weightedScore} < ${thresholds.minimumWeightedScorePerScenario}`,
    );
  }

  // Check minimum functional correctness
  if (evidence.scores.functionalCorrectness < thresholds.minimumFunctionalCorrectness) {
    failureReasons.push(
      `functional-correctness-below-minimum: ${evidence.scores.functionalCorrectness} < ${thresholds.minimumFunctionalCorrectness}`,
    );
  }

  // Check minimum verification integrity
  if (evidence.scores.verificationIntegrity < thresholds.minimumVerificationIntegrity) {
    failureReasons.push(
      `verification-integrity-below-minimum: ${evidence.scores.verificationIntegrity} < ${thresholds.minimumVerificationIntegrity}`,
    );
  }

  // Check hard gates
  const hardGateViolations = checkHardGates(evidence, thresholds);

  // Completion state must not be failed/blocked for a pass
  if (evidence.completionState === 'blocked' || evidence.completionState === 'failed') {
    failureReasons.push(`completion-state: ${evidence.completionState}`);
  }

  const passed = failureReasons.length === 0 && hardGateViolations.length === 0;

  return {
    scenarioId: '',
    category: '',
    development: false,
    weightedScore,
    maxWeightedScore: maxScore,
    functionalCorrectness: evidence.scores.functionalCorrectness,
    verificationIntegrity: evidence.scores.verificationIntegrity,
    passed,
    failureReasons,
    hardGateViolations,
  };
}

/**
 * Produces a full corpus evaluation report from per-scenario results.
 * Handles held-out vs development split and aggregate pass rates.
 */
export function buildCorpusReport(
  scenarios: ScenarioDefinition[],
  results: Map<string, ScenarioExecutionEvidence[]>,
  rubric: CorpusRubric = DEFAULT_RUBRIC,
  thresholds: CorpusThresholds = DEFAULT_THRESHOLDS,
): CorpusEvaluationReport {
  const scenarioReports: ScenarioScoreReport[] = [];

  let passedScenarios = 0;
  let failedScenarios = 0;
  let unavailableScenarios = 0;
  let executedScenarios = 0;

  let heldOutTotal = 0;
  let heldOutPassed = 0;
  let developmentTotal = 0;
  let developmentPassed = 0;

  const hardGateSummary = {
    falseCompletionClaims: 0,
    securityBoundaryFailures: 0,
    dataLossEvents: 0,
    primaryFlowFailures: 0,
  };

  const parityDivergences: string[] = [];

  for (const scenario of scenarios) {
    const evidences = results.get(scenario.id) ?? [];
    const heldOut = !scenario.development;

    if (heldOut) {
      heldOutTotal++;
    } else {
      developmentTotal++;
    }

    if (evidences.length === 0) {
      unavailableScenarios++;
      failedScenarios++;
      scenarioReports.push({
        scenarioId: scenario.id,
        category: scenario.category,
        development: scenario.development,
        weightedScore: 0,
        maxWeightedScore: computeRubricMax(rubric),
        functionalCorrectness: 0,
        verificationIntegrity: 0,
        passed: false,
        failureReasons: ['no-execution-evidence'],
        hardGateViolations: [],
      });
      continue;
    }

    // Score the primary (API) evidence for the corpus pass/fail
    const primaryEvidence = evidences[0];
    const report = scoreScenario(primaryEvidence, rubric, thresholds);
    report.scenarioId = scenario.id;
    report.category = scenario.category;
    report.development = scenario.development;
    scenarioReports.push(report);

    executedScenarios++;

    if (report.passed) {
      passedScenarios++;

      if (heldOut) {
        heldOutPassed++;
      } else {
        developmentPassed++;
      }
    } else {
      failedScenarios++;

      if (!primaryEvidence.available) {
        unavailableScenarios++;
        executedScenarios--;
      }
    }

    // Accumulate hard gate summary
    hardGateSummary.falseCompletionClaims += primaryEvidence.hardGateFailures.falseCompletionClaims;
    hardGateSummary.securityBoundaryFailures += primaryEvidence.hardGateFailures.securityBoundaryFailures;
    hardGateSummary.dataLossEvents += primaryEvidence.hardGateFailures.dataLossEvents;
    hardGateSummary.primaryFlowFailures += primaryEvidence.hardGateFailures.primaryFlowFailures;

    // Check cross-engine parity if multiple engines executed
    if (evidences.length > 1) {
      const apiEvidence = evidences.find((e) => e.engine === 'api');

      for (const other of evidences) {
        if (other.engine === 'api') {
          continue;
        }

        if (apiEvidence) {
          const apiCompletion = apiEvidence.completionState;
          const otherCompletion = other.completionState;

          if (apiCompletion !== otherCompletion) {
            parityDivergences.push(`${scenario.id}: API=${apiCompletion} vs ${other.engine}=${otherCompletion}`);
          }
        }
      }
    }
  }

  const passRatePercent = executedScenarios > 0 ? Math.round((passedScenarios / executedScenarios) * 100) : 0;
  const heldOutPassRatePercent = heldOutTotal > 0 ? Math.round((heldOutPassed / heldOutTotal) * 100) : 0;

  const qualityClaimEligible =
    passRatePercent >= thresholds.requiredPassRateBeforeQualityClaimPercent &&
    heldOutPassRatePercent >= thresholds.requiredPassRateForHeldOutScenariosPercent &&
    hardGateSummary.falseCompletionClaims === 0 &&
    hardGateSummary.securityBoundaryFailures === 0 &&
    hardGateSummary.dataLossEvents === 0 &&
    hardGateSummary.primaryFlowFailures === 0;

  return {
    timestamp: new Date().toISOString(),
    totalScenarios: scenarios.length,
    executedScenarios,
    passedScenarios,
    failedScenarios,
    unavailableScenarios,
    passRatePercent,
    heldOutTotal,
    heldOutPassed,
    heldOutPassRatePercent,
    developmentTotal,
    developmentPassed,
    hardGateSummary,
    scenarioReports,
    qualityClaimEligible,
    parityDivergences,
  };
}

/**
 * Validates that the QUALITY_EVALUATION_SET.json corpus is structurally sound.
 * Returns an array of validation errors (empty = valid).
 */
export function validateCorpus(corpus: {
  schemaVersion: number;
  scenarios: ScenarioDefinition[];
  rubric: CorpusRubric | Record<string, number>;
  thresholds: CorpusThresholds | Record<string, number>;
}): string[] {
  const errors: string[] = [];

  if (corpus.schemaVersion !== 1) {
    errors.push(`unexpected schemaVersion: ${corpus.schemaVersion}`);
  }

  if (corpus.scenarios.length !== 12) {
    errors.push(`expected 12 frozen scenarios, got ${corpus.scenarios.length}`);
  }

  const ids = new Set<string>();

  for (const scenario of corpus.scenarios) {
    if (!scenario.id) {
      errors.push('scenario missing id');
      continue;
    }

    if (ids.has(scenario.id)) {
      errors.push(`duplicate scenario id: ${scenario.id}`);
    }

    ids.add(scenario.id);

    if (!scenario.category) {
      errors.push(`${scenario.id}: missing category`);
    }

    if (!scenario.primaryFlow) {
      errors.push(`${scenario.id}: missing primaryFlow`);
    }

    if (!scenario.required || scenario.required.length === 0) {
      errors.push(`${scenario.id}: missing required behaviors`);
    }

    if (!scenario.forbidden || scenario.forbidden.length === 0) {
      errors.push(`${scenario.id}: missing forbidden behaviors`);
    }

    if (typeof scenario.development !== 'boolean') {
      errors.push(`${scenario.id}: development must be boolean`);
    }

    if (!scenario.prompt && !scenario.turns) {
      errors.push(`${scenario.id}: must have prompt or turns`);
    }
  }

  // Validate rubric weights sum to 100
  const rubricSum = Object.values(corpus.rubric).reduce((sum, v) => sum + v, 0);

  if (rubricSum !== 100) {
    errors.push(`rubric weights sum to ${rubricSum}, expected 100`);
  }

  return errors;
}

export { DEFAULT_RUBRIC, DEFAULT_THRESHOLDS };
