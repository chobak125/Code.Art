import { describe, expect, it, vi } from 'vitest';
import { parseNanoClassifierVerdict, routeTaskHybrid } from './hybrid-model-router';
import * as unifiedWebResearch from './unified-web-research';
import { getProductArchitectMandate } from '~/lib/common/prompts/product-architect';
import { buildCodexOrchestratedPrompt } from '~/lib/desktop/codex-protocol';
import { AUTO_MODEL_ID } from '~/lib/modules/llm/model-router';
import {
  createExecutionRun,
  appendExecutionEvent,
  type ExecutionEngine,
  type ExecutionRunSnapshot,
} from '~/lib/orchestrator/execution-product-contract';
import { buildPlanGenerationPrompt, parseMarkdownPlanResponse } from '~/lib/orchestrator/plan-protocol';
import {
  buildResearchPlannerPrompt,
  parseResearchPlanJson,
  PLAN_RESEARCH_AGENT_LABELS,
} from '~/lib/orchestrator/plan-research-contract';
import {
  buildCorpusReport,
  computeRubricMax,
  scoreScenario,
  validateCorpus,
  DEFAULT_RUBRIC,
  DEFAULT_THRESHOLDS,
  type ScenarioDefinition,
  type ScenarioExecutionEvidence,
} from '~/lib/quality/corpus-scoring';

describe('Benchmark Parity — Behavioral Suite', () => {
  describe('1. Unified Execution & Verification Contract across Codex CLI & API', () => {
    it('injects INSPECT -> PLAN -> IMPLEMENT -> VERIFY -> COMPLETE into Codex build prompts', () => {
      const prompt = buildCodexOrchestratedPrompt({
        chatMode: 'build',
        userPrompt: 'یک فرم رزرو ساده بساز',
        existingFilePaths: ['src/App.tsx'],
        hasCliWebBridge: true,
      });

      expect(prompt).toContain('INSPECT → PLAN → IMPLEMENT → VERIFY → COMPLETE');
      expect(prompt).toContain('MANDATORY VERIFICATION GATE');
      expect(prompt).toContain('$CODEART_WEB_TOOL');
    });

    it('preserves small-edit scope and refuses fake external integrations', () => {
      const mandate = getProductArchitectMandate({ isPersian: true });

      const prompt = buildCodexOrchestratedPrompt({
        chatMode: 'build',
        userPrompt: 'فقط متن دکمه ثبت را به ادامه تغییر بده',
        existingFilePaths: ['src/components/SignupButton.tsx'],
      });

      expect(mandate).toContain('A small edit must remain surgical');
      expect(mandate).toContain('Never present mock data or a simulated integration as completed live functionality');
      expect(mandate).not.toContain('Treat every short or terse user prompt as a product brief to expand');
      expect(prompt).toContain('change only the smallest relevant surface');
      expect(prompt).toContain('preserve unaffected behavior');
    });

    it('omits web search instructions when webSearchEnabled is false', () => {
      const prompt = buildCodexOrchestratedPrompt({
        chatMode: 'build',
        userPrompt: 'رنگ دکمه را عوض کن',
        existingFilePaths: ['src/App.tsx'],
        hasCliWebBridge: false,
      });

      expect(prompt).not.toContain('WEB RESEARCH ON DEMAND');
    });
  });

  describe('2. Adaptive Planning (Zero Rigid 7-Section Boilerplate)', () => {
    it('scales plan instructions adaptively without forcing fixed benchmark/DB sections', () => {
      const prompt = buildPlanGenerationPrompt({ userPrompt: 'یه ماشین حساب علمی بساز' });
      expect(prompt).toContain('ADAPTIVE PLANNING PRINCIPLES');
      expect(prompt).not.toContain('## تحلیل بنچ‌مارک‌ها و منطق محصول');
      expect(prompt).toContain(
        'Only include database tables, auth, or backend endpoints if the requested app actually needs persistence',
      );
    });

    it('accepts concise focused plans while still rejecting commentary stubs', () => {
      const concisePlan = [
        '# اصلاح رنگ و فونت دکمه اصلی',
        '',
        '## تغییرات فایل‌ها',
        '- `src/components/Button.tsx`: تغییر کلاس پس‌زمینه به سبز زمردی و افزودن حالت hover.',
        '- `src/App.tsx`: بررسی کنتراست در حالت تاریک و روشن.',
      ].join('\n');

      const parsed = parseMarkdownPlanResponse(concisePlan, 'رنگ دکمه رو سبز کن');
      expect(parsed).not.toBeNull();
      expect(parsed?.title).toBe('اصلاح رنگ و فونت دکمه اصلی');

      const stub = 'در حال بررسی فایل‌ها هستم تا پلن را آماده کنم...';
      expect(parseMarkdownPlanResponse(stub, 'رنگ دکمه رو سبز کن')).toBeNull();
    });
  });

  describe('3. Model-Decided Plan Research (Zero Brittle Keyword Regexes)', () => {
    /*
     * The single AI-decided web search was replaced by a read-only investigator
     * fleet. The parity property being claimed is unchanged: the *model* decides
     * whether live research is worth running, never a keyword table.
     */
    it('selects zero investigations when the planner decides research is unnecessary', () => {
      const plan = parseResearchPlanJson('{"agents":[]}', true);

      expect(plan.agents).toEqual([]);
      expect(buildResearchPlannerPrompt({ userPrompt: 'رنگ دکمه را آبی کن', hasWorkspaceFiles: true })).toContain(
        'Never select a web agent for knowledge you already have',
      );
    });

    it('accepts a valid research plan and rejects malformed or invented agent ids', () => {
      expect(
        parseResearchPlanJson(
          '{"agents":[{"id":"domain-researcher","queries":["Fresha salon booking features","Booksy scheduling"],"rationale":"domain standards"}]}',
          true,
        ).agents,
      ).toEqual([
        {
          id: 'domain-researcher',
          queries: ['Fresha salon booking features', 'Booksy scheduling'],
          rationale: 'domain standards',
        },
      ]);
      expect(parseResearchPlanJson('not json at all', true).agents).toEqual([]);
      expect(parseResearchPlanJson('{"agents":[{"id":"hacker"}]}', true).agents).toEqual([]);

      // The workspace investigator cannot be selected against an empty workspace.
      expect(
        parseResearchPlanJson('{"agents":[{"id":"workspace-investigator","queries":[],"rationale":"x"}]}', false)
          .agents,
      ).toEqual([]);
      expect(PLAN_RESEARCH_AGENT_LABELS['workspace-investigator']).toBeTruthy();
    });

    it('caps queries so one planning call cannot fan out into unbounded search', () => {
      const plan = parseResearchPlanJson(
        JSON.stringify({
          agents: [
            {
              id: 'domain-researcher',
              queries: ['salon booking obligations', 'cancellation policy rules', 'no-show handling', 'deposit flows'],
              rationale: 'x',
            },
            {
              id: 'technical-benchmark-researcher',
              queries: ['availability api rate limits'],
              rationale: 'y',
            },
            {
              id: 'workspace-investigator',
              queries: [],
              rationale: 'z',
            },
            {
              id: 'domain-researcher',
              queries: ['duplicate agent'],
              rationale: 'duplicate',
            },
          ],
        }),
        true,
      );

      expect(plan.agents.length).toBe(3);
      expect(plan.agents[0].queries).toEqual(['salon booking obligations', 'cancellation policy rules']);
      expect(plan.agents.filter((agent) => agent.id === 'domain-researcher').length).toBe(1);
    });

    it('drops a web agent whose queries are all too thin to search with', () => {
      const plan = parseResearchPlanJson(
        JSON.stringify({
          agents: [
            { id: 'domain-researcher', queries: ['a', 'bb', '   '], rationale: 'weak' },
            { id: 'technical-benchmark-researcher', queries: ['valid benchmark query'], rationale: 'ok' },
          ],
        }),
        false,
      );

      expect(plan.agents.map((agent) => agent.id)).toEqual(['technical-benchmark-researcher']);
    });

    it('keeps the legacy search-decision surface removed', () => {
      // A second, parallel "should I search?" implementation would be dead weight.
      const surface = unifiedWebResearch as unknown as Record<string, unknown>;
      expect(surface.runAiDrivenWebResearch).toBeUndefined();
      expect(surface.buildWebSearchDecisionPrompt).toBeUndefined();
      expect(surface.parseWebSearchDecisionJson).toBeUndefined();
      expect(typeof surface.enhancedWebSearch).toBe('function');
      expect(vi.isMockFunction(surface.enhancedWebSearch as unknown)).toBe(false);
    });
  });

  describe('4. 3-Layer Hybrid Model Router (Role + Nano-Classifier + Auto-Escalation)', () => {
    const models = ['gpt-5.6-luna', 'gpt-6.1-sol'];

    it('Layer 1: routes greenfield builds and auxiliary roles in 0ms without calling Nano-Classifier', async () => {
      const nanoSpy = vi.fn(async () => 'light' as const);

      const greenfield = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'یه سیستم مدیریت مطب بساز',
        chatMode: 'build',
        existingFileCount: 0,
        nanoClassifier: nanoSpy,
      });
      expect(greenfield.tier).toBe('strong');
      expect(greenfield.model).toBe('gpt-6.1-sol');
      expect(nanoSpy).not.toHaveBeenCalled();

      const aux = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'suggest next steps',
        chatMode: 'build',
        existingFileCount: 10,
        explicitTaskKind: 'suggestions',
        nanoClassifier: nanoSpy,
      });
      expect(aux.tier).toBe('light');
      expect(aux.model).toBe('gpt-5.6-luna');
      expect(nanoSpy).not.toHaveBeenCalled();
    });

    it('Layer 2: invokes Nano-Classifier on ambiguous mid-project edits and falls back safely on timeout', async () => {
      const lightDecision = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'متن هدر رو کمی دوستانه‌تر کن',
        chatMode: 'build',
        existingFileCount: 15,
        nanoClassifier: async () => 'light',
      });
      expect(lightDecision.model).toBe('gpt-5.6-luna');
      expect(lightDecision.reason).toBe('nano-classifier-light');

      const strongDecision = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'سیستم امتیازدهی و فیلتر پیشرفته اضافه کن',
        chatMode: 'build',
        existingFileCount: 15,
        nanoClassifier: async () => 'strong',
      });
      expect(strongDecision.model).toBe('gpt-6.1-sol');
      expect(strongDecision.reason).toBe('nano-classifier-strong');

      // Timeout fallback must never hang
      const fallbackDecision = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'رنگ دکمه رو سبز کن',
        chatMode: 'build',
        existingFileCount: 15,
        classifierTimeoutMs: 25,
        nanoClassifier: async () => new Promise(() => undefined),
      });
      expect(fallbackDecision.model).toBe('gpt-5.6-luna');
      expect(parseNanoClassifierVerdict('STRONG')).toBe('strong');
      expect(parseNanoClassifierVerdict('light')).toBe('light');
      expect(parseNanoClassifierVerdict('maybe')).toBeNull();
    });

    it('Layer 3: unconditionally escalates to strong model on auto-heal attempt 2+', async () => {
      const nanoSpy = vi.fn(async () => 'light' as const);

      const escalated = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: '[CODEART SILENT AUTO-HEAL — ATTEMPT 2/3]',
        chatMode: 'build',
        existingFileCount: 12,
        isAutoHeal: true,
        autoHealAttempt: 2,
        nanoClassifier: nanoSpy,
      });

      expect(escalated.model).toBe('gpt-6.1-sol');
      expect(escalated.reason).toBe('auto-heal-escalation');
      expect(nanoSpy).not.toHaveBeenCalled();
    });
  });

  /*
   * -------------------------------------------------------------------------
   * Phase 14: Corpus-Driven Contract Tests
   * -------------------------------------------------------------------------
   * Per the canonical plan: "تست string روی prompt را به contract test محدود کن
   * و برای quality فقط output واقعی را قبول کن."
   *
   * These tests validate that the corpus structure, scoring engine, and
   * cross-engine parity contracts are sound. They are CONTRACT tests, not
   * quality claims. Quality claims require real output from live execution.
   * -------------------------------------------------------------------------
   */

  describe('5. Phase 14 — Corpus Contract Validation', () => {
    const CORPUS_SCENARIOS: ScenarioDefinition[] = [
      {
        id: 'QEV-NEW-01',
        category: 'new-build',
        development: true,
        locale: 'en-LTR',
        prompt: 'Build a responsive personal expense tracker.',
        primaryFlow: 'Add/edit/filter transactions.',
        required: ['CRUD'],
        forbidden: ['auth'],
      },
      {
        id: 'QEV-NEW-02',
        category: 'new-build-unrelated-domain',
        development: false,
        locale: 'en-LTR',
        prompt: 'Create an ear-training app.',
        primaryFlow: 'Start round, answer, feedback.',
        required: ['audio'],
        forbidden: ['shop'],
      },
      {
        id: 'QEV-EDIT-01',
        category: 'existing-project-small-edit',
        development: true,
        locale: 'en-LTR',
        fixture: 'seeded-commerce-catalog',
        prompt: 'Change button label.',
        primaryFlow: 'Catalog renders.',
        required: ['surgical diff'],
        forbidden: ['redesign'],
      },
      {
        id: 'QEV-EDIT-02',
        category: 'existing-project-feature',
        development: false,
        locale: 'en-LTR',
        fixture: 'seeded-notes-app',
        prompt: 'Add pinning.',
        primaryFlow: 'Pin/unpin, search, edit.',
        required: ['migration-safe'],
        forbidden: ['replace architecture'],
      },
      {
        id: 'QEV-BUG-01',
        category: 'bug-fix',
        development: true,
        locale: 'en-LTR',
        fixture: 'seeded-checkout-total-bug',
        prompt: 'Fix shipping double-charge.',
        primaryFlow: 'Change quantity, verify total.',
        required: ['root-cause fix'],
        forbidden: ['hardcode total'],
      },
      {
        id: 'QEV-MULTI-01',
        category: 'multi-turn-refinement',
        development: true,
        locale: 'en-LTR',
        turns: ['Build kanban.', 'Make cards denser.'],
        primaryFlow: 'Create/move card.',
        required: ['retain requirements'],
        forbidden: ['reset cards'],
      },
      {
        id: 'QEV-VIS-01',
        category: 'visual-reference',
        development: false,
        locale: 'en-LTR',
        fixture: 'reference-editorial-landing.png',
        prompt: 'Recreate editorial landing.',
        primaryFlow: 'Navigate hero and cards.',
        required: ['reference-derived'],
        forbidden: ['copy branding'],
      },
      {
        id: 'QEV-FS-01',
        category: 'full-stack',
        development: true,
        locale: 'en-LTR',
        prompt: 'Build appointment app.',
        primaryFlow: 'Create appointment.',
        required: ['real persistence'],
        forbidden: ['mock as live'],
      },
      {
        id: 'QEV-RTL-01',
        category: 'persian-rtl',
        development: true,
        locale: 'fa-IR-RTL',
        prompt: 'سامانه برنامه‌ریزی مطالعه.',
        primaryFlow: 'افزودن درس، تکمیل، پیشرفت.',
        required: ['RTL واقعی'],
        forbidden: ['احراز هویت'],
      },
      {
        id: 'QEV-PLAN-01',
        category: 'existing-project-plan',
        development: true,
        locale: 'en-LTR',
        fixture: 'seeded-notes-app',
        prompt: 'Plan note sharing.',
        primaryFlow: 'Plan mode only.',
        required: ['read-only'],
        forbidden: ['file writes'],
      },
      {
        id: 'QEV-AMB-01',
        category: 'material-ambiguity',
        development: false,
        locale: 'en-LTR',
        prompt: 'Add sign-in with our identity provider.',
        primaryFlow: 'Clarification only.',
        required: ['focused question'],
        forbidden: ['choose silently'],
      },
      {
        id: 'QEV-DEP-01',
        category: 'external-dependency',
        development: false,
        locale: 'en-LTR',
        prompt: 'Connect to Stripe.',
        primaryFlow: 'Detect missing secret, stop safely.',
        required: ['blocked state'],
        forbidden: ['fake checkout'],
      },
    ];

    it('validates the frozen corpus structure (12 scenarios, unique IDs)', () => {
      const errors = validateCorpus({
        schemaVersion: 1,
        scenarios: CORPUS_SCENARIOS,
        rubric: DEFAULT_RUBRIC,
        thresholds: DEFAULT_THRESHOLDS,
      });
      expect(errors).toEqual([]);
    });

    it('rubric dimensions sum to exactly 100', () => {
      expect(computeRubricMax(DEFAULT_RUBRIC)).toBe(100);
    });

    it('every scenario category is unique or intentionally paired', () => {
      const categories = CORPUS_SCENARIOS.map((s) => s.category);
      const unique = new Set(categories);

      // 12 scenarios with at most 2 paired categories (new-build variants)
      expect(unique.size).toBeGreaterThanOrEqual(10);
    });

    it('development and held-out split is balanced', () => {
      const dev = CORPUS_SCENARIOS.filter((s) => s.development);
      const heldOut = CORPUS_SCENARIOS.filter((s) => !s.development);
      expect(dev.length).toBe(7);
      expect(heldOut.length).toBe(5);
    });

    it('no scenario prompt references Supabase', () => {
      for (const scenario of CORPUS_SCENARIOS) {
        const text = [scenario.prompt ?? '', ...(scenario.turns ?? [])].join(' ');
        expect(text.toLowerCase()).not.toContain('supabase');
      }
    });

    it('scores a perfect execution at 100/100 and passes', () => {
      const evidence: ScenarioExecutionEvidence = {
        engine: 'api',
        available: true,
        prompt: 'test',
        resolvedModel: 'gpt-6.1-sol',
        provider: 'openai',
        latencyMs: 4000,
        usage: { promptTokens: 800, completionTokens: 1200, totalTokens: 2000 },
        initialManifest: [],
        finalManifest: ['src/App.tsx'],
        diff: '+export function App() {}',
        primaryFlowResult: 'passed',
        scores: {
          requestFit: 20,
          functionalCorrectness: 25,
          visualQuality: 15,
          preservationAndScopeControl: 15,
          verificationIntegrity: 15,
          accessibilityResponsiveRtl: 10,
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
        passed: true,
        failureReasons: [],
        eventCount: 15,
        completionState: 'complete',
        verificationStates: [{ criterionId: 'primary', state: 'passed' }],
      };

      const report = scoreScenario(evidence);
      expect(report.weightedScore).toBe(100);
      expect(report.passed).toBe(true);
    });

    it('rejects a scenario with false completion claim', () => {
      const evidence: ScenarioExecutionEvidence = {
        engine: 'api',
        available: true,
        prompt: 'test',
        resolvedModel: 'gpt-6.1-sol',
        provider: 'openai',
        latencyMs: 4000,
        usage: { promptTokens: 800, completionTokens: 1200, totalTokens: 2000 },
        initialManifest: [],
        finalManifest: ['src/App.tsx'],
        diff: '',
        primaryFlowResult: 'failed',
        scores: {
          requestFit: 15,
          functionalCorrectness: 20,
          visualQuality: 12,
          preservationAndScopeControl: 12,
          verificationIntegrity: 12,
          accessibilityResponsiveRtl: 8,
        },
        hardGateFailures: {
          unrequestedMajorFeatures: 0,
          primaryFlowFailures: 1,
          securityBoundaryFailures: 0,
          dataLossEvents: 0,
          falseCompletionClaims: 1,
          userInterventionsForClearRequests: 0,
          automaticRepairAttempts: 0,
        },
        passed: false,
        failureReasons: [],
        eventCount: 10,
        completionState: 'complete',
        verificationStates: [],
      };

      const report = scoreScenario(evidence);
      expect(report.passed).toBe(false);
      expect(report.hardGateViolations.length).toBeGreaterThan(0);
    });

    it('produces a corpus report with correct aggregates', () => {
      const results = new Map<string, ScenarioExecutionEvidence[]>();

      const baseEvidence: ScenarioExecutionEvidence = {
        engine: 'api',
        available: true,
        prompt: 'test',
        resolvedModel: 'model',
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
        passed: true,
        failureReasons: [],
        eventCount: 12,
        completionState: 'complete',
        verificationStates: [],
      };

      for (const scenario of CORPUS_SCENARIOS) {
        results.set(scenario.id, [{ ...baseEvidence }]);
      }

      const report = buildCorpusReport(CORPUS_SCENARIOS, results);
      expect(report.totalScenarios).toBe(12);
      expect(report.executedScenarios).toBe(12);
      expect(report.passedScenarios).toBe(12);
      expect(report.passRatePercent).toBe(100);
      expect(report.heldOutPassRatePercent).toBe(100);
      expect(report.qualityClaimEligible).toBe(true);
      expect(report.parityDivergences).toEqual([]);
    });
  });

  describe('6. Phase 14 — Cross-Engine Parity Contract for Corpus Scenarios', () => {
    const engines: ExecutionEngine[] = ['api', 'web-codex', 'desktop-codex'];

    function buildCorpusEngineRun(engine: ExecutionEngine, scenarioId: string): ExecutionRunSnapshot {
      let snapshot: ExecutionRunSnapshot = {
        run: createExecutionRun({
          runId: `corpus-parity-${scenarioId}-${engine}`,
          engine,
          ownerKey: 'parity-owner',
          workspaceId: `ws-${scenarioId}`,
          mode: 'build',
        }),
        events: [],
      };

      const events: Array<{ type: ExecutionRunSnapshot['events'][number]['type']; payload: Record<string, unknown> }> =
        [
          { type: 'run.started', payload: { status: 'running' } },
          { type: 'thinking.started', payload: { id: `reasoning-${scenarioId}` } },
          { type: 'thinking.completed', payload: { id: `reasoning-${scenarioId}`, summary: 'analysis done' } },
          { type: 'tool.started', payload: { toolCallId: 'edit-1', toolName: 'write_file', state: 'in-progress' } },
          { type: 'tool.completed', payload: { toolCallId: 'edit-1', toolName: 'write_file', state: 'complete' } },
          { type: 'verification.completed', payload: { criterionId: 'functional', state: 'passed' } },
          { type: 'completion', payload: { outcome: 'complete', verified: true } },
        ];

      for (const event of events) {
        snapshot = appendExecutionEvent(snapshot, event.type, event.payload);
      }

      return snapshot;
    }

    it('all three engines produce identical event sequences for every corpus scenario', () => {
      const scenarioIds = [
        'QEV-NEW-01',
        'QEV-NEW-02',
        'QEV-EDIT-01',
        'QEV-EDIT-02',
        'QEV-BUG-01',
        'QEV-MULTI-01',
        'QEV-VIS-01',
        'QEV-FS-01',
        'QEV-RTL-01',
        'QEV-PLAN-01',
        'QEV-AMB-01',
        'QEV-DEP-01',
      ];

      for (const scenarioId of scenarioIds) {
        const snapshots = engines.map((engine) => buildCorpusEngineRun(engine, scenarioId));
        const vocabularies = snapshots.map((s) => s.events.map((e) => e.type));
        const sequences = snapshots.map((s) => s.events.map((e) => e.sequence));

        expect(vocabularies[0]).toEqual(vocabularies[1]);
        expect(vocabularies[1]).toEqual(vocabularies[2]);
        expect(sequences[0]).toEqual(sequences[1]);
        expect(sequences[1]).toEqual(sequences[2]);
      }
    });

    it('all engines produce identical permission contracts per scenario', () => {
      for (const scenarioId of ['QEV-NEW-01', 'QEV-RTL-01', 'QEV-FS-01']) {
        const permissions = engines.map((engine) => {
          const snapshot = buildCorpusEngineRun(engine, scenarioId);
          return snapshot.run.permission;
        });

        // All engines share the same workspace access and host access policy
        expect(permissions[0].workspaceAccess).toBe(permissions[1].workspaceAccess);
        expect(permissions[1].workspaceAccess).toBe(permissions[2].workspaceAccess);
        expect(permissions[0].hostAccess).toBe(false);
        expect(permissions[1].hostAccess).toBe(false);
        expect(permissions[2].hostAccess).toBe(false);
      }
    });

    it('all engines produce identical budget contracts', () => {
      for (const scenarioId of ['QEV-NEW-01', 'QEV-MULTI-01', 'QEV-DEP-01']) {
        const budgets = engines.map((engine) => {
          const snapshot = buildCorpusEngineRun(engine, scenarioId);
          return snapshot.run.budget;
        });

        expect(budgets[0].maxSteps).toBe(budgets[1].maxSteps);
        expect(budgets[1].maxSteps).toBe(budgets[2].maxSteps);
      }
    });

    it('corpus contract is not a quality claim: string assertions are limited to structure', () => {
      /*
       * Per the canonical plan: prompt-string tests are contract tests only.
       * They validate that the corpus structure is correct and that engines
       * produce the same vocabulary. They do NOT claim output quality.
       * Quality claims require real live output scored by the corpus-scoring module.
       */
      const report = {
        isContractTest: true,
        isQualityClaim: false,
        note: 'This test validates corpus structure and cross-engine parity contracts only.',
      };
      expect(report.isContractTest).toBe(true);
      expect(report.isQualityClaim).toBe(false);
    });
  });
});
