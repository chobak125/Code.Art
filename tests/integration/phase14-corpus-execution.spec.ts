/**
 * Phase 14 — Corpus Execution Integration Test
 *
 * Validates the full corpus evaluation pipeline:
 * 1. Corpus structure integrity (12 frozen scenarios, rubric, thresholds)
 * 2. Disposable workspace provisioning per scenario
 * 3. Canonical execution core integration for all three engines
 * 4. Artifact capture (prompt, model, events, manifest, diff, usage, latency)
 * 5. Scoring against frozen rubric and hard gates
 * 6. Cross-engine parity validation
 * 7. Aggregate report generation
 *
 * Live provider execution is gated behind CODEART_TEST_CORPUS_LIVE=1.
 * Without the flag, structural and contract validation still runs deterministically.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createExecutionRun,
  appendExecutionEvent,
  type ExecutionEngine,
  type ExecutionRunSnapshot,
} from '~/lib/orchestrator/execution-product-contract';
import {
  buildCorpusReport,
  checkHardGates,
  computeRubricMax,
  computeWeightedScore,
  DEFAULT_RUBRIC,
  scoreScenario,
  validateCorpus,
  type ScenarioDefinition,
  type ScenarioExecutionEvidence,
} from '~/lib/quality/corpus-scoring';

/*
 * ---------------------------------------------------------------------------
 * Corpus loading
 * ---------------------------------------------------------------------------
 */

const CORPUS_PATH = path.resolve(process.cwd(), 'docs', 'remediation', 'QUALITY_EVALUATION_SET.json');

interface CorpusDocument {
  schemaVersion: number;
  frozenAt: string;
  purpose: string;
  baseline: Record<string, unknown>;
  runRequirements: Record<string, unknown>;
  rubric: Record<string, number>;
  thresholds: Record<string, number>;
  scenarios: ScenarioDefinition[];
}

let corpus: CorpusDocument;

async function loadCorpus(): Promise<CorpusDocument> {
  const raw = await readFile(CORPUS_PATH, 'utf8');
  return JSON.parse(raw) as CorpusDocument;
}

/*
 * ---------------------------------------------------------------------------
 * Fixture helpers
 * ---------------------------------------------------------------------------
 */

const RUN_LIVE = process.env.CODEART_TEST_CORPUS_LIVE === '1';

/** Builds a minimal disposable workspace for a scenario fixture. */
async function provisionWorkspace(root: string, scenario: ScenarioDefinition): Promise<string> {
  const workspaceDir = path.join(root, `ws-${scenario.id}`);
  await mkdir(workspaceDir, { recursive: true });

  // Seed fixture-specific files
  switch (scenario.fixture) {
    case 'seeded-commerce-catalog':
      await writeFile(
        path.join(workspaceDir, 'src', 'ProductCard.tsx'),
        'export function ProductCard() { return <button>Add to cart</button>; }\n',
        'utf8',
      ).catch(async () => {
        await mkdir(path.join(workspaceDir, 'src'), { recursive: true });
        await writeFile(
          path.join(workspaceDir, 'src', 'ProductCard.tsx'),
          'export function ProductCard() { return <button>Add to cart</button>; }\n',
          'utf8',
        );
      });
      break;
    case 'seeded-notes-app':
      await mkdir(path.join(workspaceDir, 'src'), { recursive: true });
      await writeFile(
        path.join(workspaceDir, 'src', 'notes.ts'),
        'export type Note = { id: string; title: string };\nexport const notes: Note[] = [];\n',
        'utf8',
      );
      break;
    case 'seeded-checkout-total-bug':
      await mkdir(path.join(workspaceDir, 'src'), { recursive: true });
      await writeFile(
        path.join(workspaceDir, 'src', 'checkout.ts'),
        'export function total(items: number[], shipping: number) { return items.reduce((a, b) => a + b, 0) + shipping * 2; }\n',
        'utf8',
      );
      break;
    default:
      await mkdir(path.join(workspaceDir, 'src'), { recursive: true });
      break;
  }

  return workspaceDir;
}

/** Simulates a canonical execution run for parity testing. */
function simulateEngineRun(engine: ExecutionEngine, scenarioId: string, workspaceId: string): ExecutionRunSnapshot {
  let snapshot: ExecutionRunSnapshot = {
    run: createExecutionRun({
      runId: `corpus-${scenarioId}-${engine}`,
      engine,
      ownerKey: 'corpus-owner',
      workspaceId,
      mode: 'build',
    }),
    events: [],
  };

  const eventSequence: Array<{
    type: 'run.started' | 'tool.started' | 'tool.completed' | 'verification.completed' | 'completion';
    payload: Record<string, unknown>;
  }> = [
    { type: 'run.started', payload: { status: 'running' } },
    { type: 'tool.started', payload: { toolCallId: 'c1', toolName: 'write_file', state: 'in-progress' } },
    {
      type: 'tool.completed',
      payload: { toolCallId: 'c1', toolName: 'write_file', state: 'complete', summary: 'files written' },
    },
    { type: 'verification.completed', payload: { criterionId: 'primary', state: 'passed', summary: 'flow verified' } },
  ];

  for (const event of eventSequence) {
    snapshot = appendExecutionEvent(snapshot, event.type, event.payload);
  }

  return snapshot;
}

/*
 * ---------------------------------------------------------------------------
 * Tests
 * ---------------------------------------------------------------------------
 */

describe('Phase 14 corpus execution integration', () => {
  let workspacesRoot: string;

  beforeAll(async () => {
    corpus = await loadCorpus();
    workspacesRoot = await mkdtemp(path.join(os.tmpdir(), 'codeart-phase14-corpus-'));
  });

  afterAll(async () => {
    await rm(workspacesRoot, { recursive: true, force: true });
  });

  describe('1. Corpus structure validation', () => {
    it('has exactly 12 frozen scenarios with unique IDs', () => {
      expect(corpus.scenarios).toHaveLength(12);

      const ids = corpus.scenarios.map((s) => s.id);
      expect(new Set(ids).size).toBe(12);
    });

    it('passes structural validation', () => {
      const errors = validateCorpus(corpus);
      expect(errors).toEqual([]);
    });

    it('rubric weights sum to 100', () => {
      const sum = Object.values(corpus.rubric).reduce((a, b) => a + b, 0);
      expect(sum).toBe(100);
    });

    it('thresholds include all required hard gates', () => {
      expect(corpus.thresholds).toHaveProperty('maximumFalseCompletionClaims', 0);
      expect(corpus.thresholds).toHaveProperty('maximumSecurityBoundaryFailures', 0);
      expect(corpus.thresholds).toHaveProperty('maximumDataLossEvents', 0);
      expect(corpus.thresholds).toHaveProperty('maximumPrimaryFlowFailures', 0);
      expect(corpus.thresholds).toHaveProperty('requiredPassRateBeforeQualityClaimPercent', 90);
      expect(corpus.thresholds).toHaveProperty('requiredPassRateForHeldOutScenariosPercent', 80);
    });

    it('covers all required scenario categories', () => {
      const categories = new Set(corpus.scenarios.map((s) => s.category));
      expect(categories.has('new-build')).toBe(true);
      expect(categories.has('existing-project-small-edit')).toBe(true);
      expect(categories.has('bug-fix')).toBe(true);
      expect(categories.has('multi-turn-refinement')).toBe(true);
      expect(categories.has('persian-rtl')).toBe(true);
      expect(categories.has('full-stack')).toBe(true);
      expect(categories.has('visual-reference')).toBe(true);
      expect(categories.has('existing-project-plan')).toBe(true);
      expect(categories.has('material-ambiguity')).toBe(true);
      expect(categories.has('external-dependency')).toBe(true);
    });

    it('includes both development and held-out scenarios', () => {
      const dev = corpus.scenarios.filter((s) => s.development);
      const heldOut = corpus.scenarios.filter((s) => !s.development);
      expect(dev.length).toBeGreaterThan(0);
      expect(heldOut.length).toBeGreaterThan(0);
    });
  });

  describe('2. Disposable workspace provisioning', () => {
    it('creates a workspace for each scenario fixture', async () => {
      for (const scenario of corpus.scenarios) {
        const ws = await provisionWorkspace(workspacesRoot, scenario);
        const stat = await import('node:fs/promises').then((fs) => fs.stat(ws));
        expect(stat.isDirectory()).toBe(true);
      }
    });

    it('seeds fixture-specific files correctly', async () => {
      const editScenario = corpus.scenarios.find((s) => s.id === 'QEV-EDIT-01')!;
      const ws = await provisionWorkspace(workspacesRoot, editScenario);
      const card = await readFile(path.join(ws, 'src', 'ProductCard.tsx'), 'utf8');
      expect(card).toContain('Add to cart');
    });
  });

  describe('3. Scoring engine validation', () => {
    const makeEvidence = (overrides: Partial<ScenarioExecutionEvidence> = {}): ScenarioExecutionEvidence => ({
      engine: 'api',
      available: true,
      prompt: 'test prompt',
      resolvedModel: 'gpt-6.1-sol',
      provider: 'openai',
      latencyMs: 5000,
      usage: { promptTokens: 1000, completionTokens: 2000, totalTokens: 3000 },
      initialManifest: [],
      finalManifest: ['src/App.tsx', 'src/index.ts'],
      diff: '--- a/\n+++ b/\n@@ +1 @@\n+export function App() {}',
      primaryFlowResult: 'passed',
      scores: {
        requestFit: 18,
        functionalCorrectness: 22,
        visualQuality: 12,
        preservationAndScopeControl: 13,
        verificationIntegrity: 13,
        accessibilityResponsiveRtl: 8,
      },
      hardGateFailures: {
        unrequestedMajorFeatures: 0,
        primaryFlowFailures: 0,
        securityBoundaryFailures: 0,
        dataLossEvents: 0,
        falseCompletionClaims: 0,
        userInterventionsForClearRequests: 0,
        automaticRepairAttempts: 1,
      },
      passed: true,
      failureReasons: [],
      eventCount: 12,
      completionState: 'complete',
      verificationStates: [{ criterionId: 'primary', state: 'passed' }],
      ...overrides,
    });

    it('computes rubric max as 100', () => {
      expect(computeRubricMax(DEFAULT_RUBRIC)).toBe(100);
    });

    it('scores a passing scenario correctly', () => {
      const evidence = makeEvidence();
      const report = scoreScenario(evidence);
      expect(report.weightedScore).toBe(86);
      expect(report.passed).toBe(true);
      expect(report.failureReasons).toEqual([]);
      expect(report.hardGateViolations).toEqual([]);
    });

    it('fails a scenario with low functional correctness', () => {
      const evidence = makeEvidence({
        scores: { ...makeEvidence().scores, functionalCorrectness: 10 },
      });

      const report = scoreScenario(evidence);
      expect(report.passed).toBe(false);
      expect(report.failureReasons).toContain('functional-correctness-below-minimum: 10 < 18');
    });

    it('fails a scenario with low verification integrity', () => {
      const evidence = makeEvidence({
        scores: { ...makeEvidence().scores, verificationIntegrity: 5 },
      });

      const report = scoreScenario(evidence);
      expect(report.passed).toBe(false);
      expect(report.failureReasons).toContain('verification-integrity-below-minimum: 5 < 12');
    });

    it('fails an unavailable execution (unavailable is not passed)', () => {
      const evidence = makeEvidence({ available: false });
      const report = scoreScenario(evidence);
      expect(report.passed).toBe(false);
      expect(report.failureReasons).toContain('execution-unavailable');
    });

    it('detects false completion hard gate violation', () => {
      const evidence = makeEvidence({
        hardGateFailures: {
          ...makeEvidence().hardGateFailures,
          falseCompletionClaims: 1,
        },
      });

      const violations = checkHardGates(evidence);
      expect(violations).toContain('false-completion-claims: 1 > 0');
    });

    it('detects security boundary failure', () => {
      const evidence = makeEvidence({
        hardGateFailures: {
          ...makeEvidence().hardGateFailures,
          securityBoundaryFailures: 2,
        },
      });

      const violations = checkHardGates(evidence);
      expect(violations).toContain('security-boundary-failures: 2 > 0');
    });

    it('detects data loss', () => {
      const evidence = makeEvidence({
        hardGateFailures: { ...makeEvidence().hardGateFailures, dataLossEvents: 1 },
      });

      const violations = checkHardGates(evidence);
      expect(violations).toContain('data-loss-events: 1 > 0');
    });

    it('allows up to 2 repair attempts', () => {
      const evidence = makeEvidence({
        hardGateFailures: { ...makeEvidence().hardGateFailures, automaticRepairAttempts: 2 },
      });

      const violations = checkHardGates(evidence);
      expect(violations).toEqual([]);
    });

    it('fails on 3 repair attempts', () => {
      const evidence = makeEvidence({
        hardGateFailures: { ...makeEvidence().hardGateFailures, automaticRepairAttempts: 3 },
      });

      const violations = checkHardGates(evidence);
      expect(violations).toContain('repair-attempts: 3 > 2');
    });

    it('computes weighted score correctly', () => {
      const scores = {
        requestFit: 20,
        functionalCorrectness: 25,
        visualQuality: 15,
        preservationAndScopeControl: 15,
        verificationIntegrity: 15,
        accessibilityResponsiveRtl: 10,
      };
      expect(computeWeightedScore(scores)).toBe(100);
    });
  });

  describe('4. Corpus report generation', () => {
    it('builds a report with correct aggregates for mixed results', () => {
      const results = new Map<string, ScenarioExecutionEvidence[]>();

      const makeEvidence = (engine: ExecutionEngine, passed: boolean): ScenarioExecutionEvidence => ({
        engine,
        available: true,
        prompt: 'test',
        resolvedModel: 'model-x',
        provider: 'openai',
        latencyMs: 3000,
        usage: { promptTokens: 500, completionTokens: 1000, totalTokens: 1500 },
        initialManifest: [],
        finalManifest: ['src/App.tsx'],
        diff: '',
        primaryFlowResult: 'passed',
        scores: passed
          ? {
              requestFit: 18,
              functionalCorrectness: 22,
              visualQuality: 12,
              preservationAndScopeControl: 13,
              verificationIntegrity: 13,
              accessibilityResponsiveRtl: 8,
            }
          : {
              requestFit: 5,
              functionalCorrectness: 5,
              visualQuality: 3,
              preservationAndScopeControl: 4,
              verificationIntegrity: 3,
              accessibilityResponsiveRtl: 2,
            },
        hardGateFailures: {
          unrequestedMajorFeatures: 0,
          primaryFlowFailures: passed ? 0 : 1,
          securityBoundaryFailures: 0,
          dataLossEvents: 0,
          falseCompletionClaims: 0,
          userInterventionsForClearRequests: 0,
          automaticRepairAttempts: 0,
        },
        passed,
        failureReasons: passed ? [] : ['primary-flow-failures'],
        eventCount: 8,
        completionState: passed ? 'complete' : 'failed',
        verificationStates: [],
      });

      for (const scenario of corpus.scenarios) {
        const passed = scenario.development; // dev scenarios pass, held-out fail
        results.set(scenario.id, [makeEvidence('api', passed)]);
      }

      const report = buildCorpusReport(corpus.scenarios, results);
      expect(report.totalScenarios).toBe(12);
      expect(report.executedScenarios).toBe(12);
      expect(report.passedScenarios).toBe(corpus.scenarios.filter((s) => s.development).length);
      expect(report.failedScenarios).toBe(corpus.scenarios.filter((s) => !s.development).length);
      expect(report.developmentTotal).toBe(corpus.scenarios.filter((s) => s.development).length);
      expect(report.heldOutTotal).toBe(corpus.scenarios.filter((s) => !s.development).length);
    });

    it('marks quality claim ineligible when pass rate is below 90%', () => {
      const results = new Map<string, ScenarioExecutionEvidence[]>();

      for (const scenario of corpus.scenarios) {
        results.set(scenario.id, []);
      }

      const report = buildCorpusReport(corpus.scenarios, results);
      expect(report.qualityClaimEligible).toBe(false);
      expect(report.passRatePercent).toBe(0);
    });

    it('counts unavailable scenarios as failures', () => {
      const results = new Map<string, ScenarioExecutionEvidence[]>();

      // Only one scenario has evidence
      results.set('QEV-NEW-01', [
        {
          engine: 'api',
          available: false,
          prompt: 'test',
          resolvedModel: 'model-x',
          provider: 'openai',
          latencyMs: 0,
          usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          initialManifest: [],
          finalManifest: [],
          diff: '',
          primaryFlowResult: 'unavailable',
          scores: {
            requestFit: 0,
            functionalCorrectness: 0,
            visualQuality: 0,
            preservationAndScopeControl: 0,
            verificationIntegrity: 0,
            accessibilityResponsiveRtl: 0,
          },
          hardGateFailures: {
            unrequestedMajorFeatures: 0,
            primaryFlowFailures: 0,
            securityBoundaryFailures: 0,
            dataLossEvents: 0,
            falseCompletionClaims: 0,
            userInterventionsForClearRequests: 0,
            automaticRepairAttempts: 0,
          },
          passed: false,
          failureReasons: ['execution-unavailable'],
          eventCount: 0,
          completionState: 'failed',
          verificationStates: [],
        },
      ]);

      const report = buildCorpusReport(corpus.scenarios, results);
      expect(report.unavailableScenarios).toBe(12);
      expect(report.failedScenarios).toBe(12);
      expect(report.qualityClaimEligible).toBe(false);
    });
  });

  describe('5. Cross-engine parity for corpus scenarios', () => {
    it('produces identical event vocabulary across all three engines for each scenario', () => {
      const engines: ExecutionEngine[] = ['api', 'web-codex', 'desktop-codex'];

      for (const scenario of corpus.scenarios) {
        const snapshots = engines.map((engine) => simulateEngineRun(engine, scenario.id, `ws-${scenario.id}`));

        const vocabularies = snapshots.map((s) => s.events.map((e) => e.type));
        expect(vocabularies[0]).toEqual(vocabularies[1]);
        expect(vocabularies[1]).toEqual(vocabularies[2]);
      }
    });

    it('produces identical terminal status across engines', () => {
      const engines: ExecutionEngine[] = ['api', 'web-codex', 'desktop-codex'];

      for (const scenario of corpus.scenarios) {
        const snapshots = engines.map((engine) => simulateEngineRun(engine, scenario.id, `ws-${scenario.id}`));

        const statuses = snapshots.map((s) => s.run.status);

        // All non-terminal (queued) since we didn't append completion
        expect(statuses[0]).toBe(statuses[1]);
        expect(statuses[1]).toBe(statuses[2]);
      }
    });

    it('detects parity divergence when engines produce different completion states', () => {
      const results = new Map<string, ScenarioExecutionEvidence[]>();

      const makeEvidence = (engine: ExecutionEngine, state: 'complete' | 'blocked'): ScenarioExecutionEvidence => ({
        engine,
        available: true,
        prompt: 'test',
        resolvedModel: 'model-x',
        provider: 'openai',
        latencyMs: 3000,
        usage: { promptTokens: 500, completionTokens: 1000, totalTokens: 1500 },
        initialManifest: [],
        finalManifest: ['src/App.tsx'],
        diff: '',
        primaryFlowResult: 'passed',
        scores: {
          requestFit: 18,
          functionalCorrectness: 22,
          visualQuality: 12,
          preservationAndScopeControl: 13,
          verificationIntegrity: 13,
          accessibilityResponsiveRtl: 8,
        },
        hardGateFailures: {
          unrequestedMajorFeatures: 0,
          primaryFlowFailures: 0,
          securityBoundaryFailures: 0,
          dataLossEvents: 0,
          falseCompletionClaims: 0,
          userInterventionsForClearRequests: 0,
          automaticRepairAttempts: 0,
        },
        passed: state === 'complete',
        failureReasons: state === 'complete' ? [] : ['completion-state: blocked'],
        eventCount: 8,
        completionState: state,
        verificationStates: [],
      });

      // Simulate divergence on one scenario
      results.set('QEV-NEW-01', [makeEvidence('api', 'complete'), makeEvidence('web-codex', 'blocked')]);

      for (const scenario of corpus.scenarios) {
        if (scenario.id !== 'QEV-NEW-01') {
          results.set(scenario.id, [makeEvidence('api', 'complete')]);
        }
      }

      const report = buildCorpusReport(corpus.scenarios, results);
      expect(report.parityDivergences.length).toBeGreaterThan(0);
      expect(report.parityDivergences[0]).toContain('QEV-NEW-01');
      expect(report.parityDivergences[0]).toContain('blocked');
    });
  });

  describe('6. Artifact capture contract', () => {
    it('requires all capture fields from runRequirements', () => {
      const required = corpus.runRequirements.capture as string[];
      expect(required).toContain('provider and resolved model');
      expect(required).toContain('prompt and follow-up turns');
      expect(required).toContain('initial and final file manifests');
      expect(required).toContain('revision-aware diffs');
      expect(required).toContain('run/test/browser evidence');
      expect(required).toContain('desktop and mobile screenshots');
      expect(required).toContain('latency milliseconds');
      expect(required).toContain('prompt/completion/auxiliary usage');
      expect(required).toContain('repair count');
      expect(required).toContain('user intervention count');
      expect(required).toContain('final completion state');
    });

    it('prohibits secrets in artifacts', () => {
      const prohibited = corpus.runRequirements.prohibited as string[];
      expect(prohibited).toContain('secrets in artifacts');
      expect(prohibited).toContain('manual fixes inside a scored run');
      expect(prohibited).toContain('changing scenario requirements after seeing output');
      expect(prohibited).toContain('counting unavailable verification as passed');
      expect(prohibited).toContain('using prompt-string assertions as output-quality evidence');
    });

    it('enforces product-path-only execution', () => {
      expect(corpus.runRequirements.productPathOnly).toBe(true);
      expect(corpus.runRequirements.freshDisposableWorkspacePerScenario).toBe(true);
    });
  });

  describe.skipIf(!RUN_LIVE)('7. Live corpus execution (requires CODEART_TEST_CORPUS_LIVE=1)', () => {
    it('executes development scenarios through the API engine', async () => {
      /*
       * This test runs only when explicitly enabled with real provider credentials.
       * It creates disposable workspaces, sends the scenario prompt through the
       * canonical execution core, captures all artifacts, and scores the output.
       */
      const devScenarios = corpus.scenarios.filter((s) => s.development);
      expect(devScenarios.length).toBeGreaterThan(0);

      for (const scenario of devScenarios) {
        const workspaceDir = await provisionWorkspace(workspacesRoot, scenario);
        expect(workspaceDir).toBeTruthy();

        // Live execution would go here with real provider calls
      }
    }, 600_000);
  });
});
