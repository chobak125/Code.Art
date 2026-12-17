/**
 * Phase 13 — verification & real evidence.
 *
 * Acceptance criteria under test (plan section for Phase 13):
 * missing port, malformed response, timeout, wrong evidence, stale evidence
 * and fabricated evidence must all fail closed.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line no-restricted-imports
import {
  appendExecutionEvent,
  createExecutionRun,
  type ExecutionEventType,
  type ExecutionRunSnapshot,
} from '../../shared/execution-product-contract';
import { extractCodexCommandExecutionEvent, normalizeAgentCompleteCriteria } from '~/lib/.server/codex/server-codex';
import {
  CanonicalExecutionCore,
  describeCompletionEvidenceProblems,
  findCompletionEvidenceProblems,
} from '~/lib/.server/orchestration/canonical-execution-core';
import { createExecutionJournal, ExecutionRunJournal } from '~/lib/.server/orchestration/run-journal';
import { isEvidenceRelevant, resolveRequiredEvidenceKinds, type AgentEvidenceRecord } from '~/lib/common/agentLoop';
import {
  createAutoHealState,
  DEFAULT_MAX_AUTO_HEAL_ATTEMPTS,
  evaluateAutoHealAttempt,
} from '~/lib/orchestrator/auto-heal-controller';
import {
  buildVerificationEvidenceRecords,
  normalizeVerificationState,
  resolvePreviewRequirement,
} from '~/lib/orchestrator/browser-verification';
import { createVerificationToken, runUnifiedPostBuildAudit } from '~/lib/orchestrator/unified-build-pipeline';

const repositoryPath = (relativePath: string) => fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));

/** Minimal static-audit-clean workspace that still counts as project source. */
const AUDIT_FILES = {
  'index.html': '<!doctype html><html><body><div id="root"></div></body></html>',
};

const mockResponse = (payload: unknown, init?: { ok?: boolean; status?: number; jsonThrows?: boolean }) =>
  ({
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    json: init?.jsonThrows
      ? async () => {
          throw new Error('invalid json');
        }
      : async () => payload,
  }) as unknown as Response;

function buildSnapshot(events: Array<[ExecutionEventType, Record<string, unknown>]>): ExecutionRunSnapshot {
  let snapshot: ExecutionRunSnapshot = {
    run: createExecutionRun({
      runId: 'phase13-evidence-run',
      engine: 'api',
      ownerKey: 'owner-a',
      workspaceId: 'ws-a',
      mode: 'build',
    }),
    events: [],
  };

  for (const [type, payload] of events) {
    snapshot = appendExecutionEvent(snapshot, type, payload);
  }

  return snapshot;
}

describe('Phase 13 — post-build audit fails closed', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fails closed when the preview port is missing but a preview is required', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const report = await runUnifiedPostBuildAudit({ files: AUDIT_FILES, workspaceId: 'ws-1' });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(report.previewRequirementSource).toBe('workspace');
    expect(report.browserState).toBe('unavailable');
    expect(report.browserPassed).toBe(false);
    expect(report.passed).toBe(false);
    expect(report.diagnosticPrompt).toContain('Browser Preview Audit Unavailable');
  });

  it('fails closed on a non-OK audit response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse({}, { ok: false, status: 404 })),
    );

    const report = await runUnifiedPostBuildAudit({
      files: AUDIT_FILES,
      workspaceId: 'ws-1',
      previewPort: 5173,
    });

    expect(report.browserState).toBe('unavailable');
    expect(report.passed).toBe(false);
  });

  it('fails closed on malformed audit responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse({ ok: true, audit: null })),
    );

    const incomplete = await runUnifiedPostBuildAudit({
      files: AUDIT_FILES,
      workspaceId: 'ws-1',
      previewPort: 5173,
    });

    expect(incomplete.browserState).toBe('unavailable');
    expect(incomplete.passed).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse(null, { jsonThrows: true })),
    );

    const unparseable = await runUnifiedPostBuildAudit({
      files: AUDIT_FILES,
      workspaceId: 'ws-1',
      previewPort: 5173,
    });

    expect(unparseable.browserState).toBe('unavailable');
    expect(unparseable.passed).toBe(false);
  });

  it('fails closed on audit transport timeouts', async () => {
    // AbortError is exactly what fetch throws on signal timeout and is not retryable.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('The operation was aborted due to timeout', 'AbortError');
      }),
    );

    const report = await runUnifiedPostBuildAudit({
      files: AUDIT_FILES,
      workspaceId: 'ws-1',
      previewPort: 5173,
    });

    expect(report.browserState).toBe('unavailable');
    expect(report.passed).toBe(false);
    expect(report.diagnosticPrompt).toContain('Browser Preview Audit Unavailable');
  });

  it('fails closed after retries are exhausted on persistent transport timeouts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('fetch failed: ETIMEDOUT while connecting to preview');
      }),
    );

    const report = await runUnifiedPostBuildAudit({
      files: AUDIT_FILES,
      workspaceId: 'ws-1',
      previewPort: 5173,
    });

    expect(report.browserState).toBe('unavailable');
    expect(report.passed).toBe(false);
  });

  it('passes only with a real passing audit and records separate evidence categories', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockResponse({
          ok: true,
          audit: {
            passed: true,
            summary: 'Preview audit passed.',
            quality: {
              passed: true,
              dimensions: {
                functional: { passed: true, findings: [] },
                visual: { passed: true, findings: [] },
                responsive: { passed: false, findings: [] },
                accessibility: { passed: true, findings: [] },
                rtl: { passed: true, findings: [] },
              },
            },
          },
        }),
      ),
    );

    const report = await runUnifiedPostBuildAudit({
      files: AUDIT_FILES,
      workspaceId: 'ws-1',
      previewPort: 5173,
      runState: 'passed',
      testState: 'passed',
    });

    expect(report.browserState).toBe('passed');
    expect(report.passed).toBe(true);

    const categories = report.verificationEvidence.map((record) => record.category);
    expect(categories).toEqual(['functional', 'visual', 'responsive', 'accessibility', 'rtl', 'run', 'test']);

    const byCategory = new Map(report.verificationEvidence.map((record) => [record.category, record.state]));
    expect(byCategory.get('responsive')).toBe('failed');
    expect(byCategory.get('visual')).toBe('passed');
    expect(byCategory.get('run')).toBe('passed');
    expect(byCategory.get('test')).toBe('passed');
  });

  it('never invents a blind preview requirement or reuses verification tokens', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse({ ok: true, audit: null })),
    );

    const emptyTurn = await runUnifiedPostBuildAudit({ files: {} });
    expect(emptyTurn.previewRequirementSource).toBe('default');
    expect(emptyTurn.browserState).toBe('not-run');
    expect(emptyTurn.passed).toBe(true);

    const explicit = await runUnifiedPostBuildAudit({ files: {}, workspaceId: 'ws-1', previewRequired: true });
    expect(explicit.previewRequirementSource).toBe('explicit');
    expect(explicit.browserState).toBe('unavailable');
    expect(explicit.passed).toBe(false);

    const fromPlan = await runUnifiedPostBuildAudit({ files: {}, criteriaRequirePreview: true });
    expect(fromPlan.previewRequirementSource).toBe('plan-criterion');
    expect(fromPlan.passed).toBe(false);

    const first = await runUnifiedPostBuildAudit({ files: AUDIT_FILES, workspaceId: 'ws-1' });
    const second = await runUnifiedPostBuildAudit({ files: AUDIT_FILES, workspaceId: 'ws-1' });
    expect(first.verificationToken).toMatch(/^verify-/);
    expect(first.verificationToken).not.toBe(second.verificationToken);
    expect(createVerificationToken()).toMatch(/^verify-/);
    expect(createVerificationToken()).not.toBe(createVerificationToken());
  });
});

describe('Phase 13 — verification vocabulary and preview requirement', () => {
  it('normalizes states into the shared passed/failed/unavailable/not-run vocabulary', () => {
    expect(normalizeVerificationState('passed', true)).toBe('passed');
    expect(normalizeVerificationState('failed', false)).toBe('failed');
    expect(normalizeVerificationState('not-required', true)).toBe('not-run');
    expect(normalizeVerificationState(undefined, true)).toBe('unavailable');
    expect(normalizeVerificationState(undefined, false)).toBe('not-run');
    expect(normalizeVerificationState('bogus-state', true)).toBe('unavailable');
    expect(normalizeVerificationState('bogus-state', false)).toBe('not-run');
  });

  it('derives the preview requirement without a blind true default', () => {
    expect(resolvePreviewRequirement({})).toEqual({ required: false, source: 'default' });
    expect(resolvePreviewRequirement({ previewRequired: false })).toEqual({ required: false, source: 'explicit' });
    expect(resolvePreviewRequirement({ previewRequired: true })).toEqual({ required: true, source: 'explicit' });
    expect(resolvePreviewRequirement({ planRequiresPreview: true })).toEqual({
      required: true,
      source: 'plan-criterion',
    });
    expect(resolvePreviewRequirement({ criteriaRequirePreview: true })).toEqual({
      required: true,
      source: 'plan-criterion',
    });
    expect(resolvePreviewRequirement({ hasSourceFiles: true })).toEqual({ required: true, source: 'workspace' });
  });

  it('records run and test evidence separately with not-run defaults', () => {
    const records = buildVerificationEvidenceRecords({ browserState: 'unavailable' });

    expect(records).toHaveLength(7);
    expect(records.find((record) => record.category === 'run')?.state).toBe('not-run');
    expect(records.find((record) => record.category === 'test')?.state).toBe('not-run');
    expect(records.find((record) => record.category === 'visual')?.state).toBe('unavailable');
  });
});

describe('Phase 13 — canonical completion evidence gate', () => {
  const validEvents: Array<[ExecutionEventType, Record<string, unknown>]> = [
    ['tool.completed', { toolCallId: 'edit-1', toolName: 'project_write_file', state: 'complete' }],
    ['tool.completed', { toolCallId: 'cmd-1', toolName: 'codex_command', state: 'complete' }],
    ['verification.completed', { criterionId: 'build', state: 'passed', evidence: ['cmd-1'] }],
  ];

  it('accepts criteria proven by successful post-edit tool events and a passed verification', () => {
    const problems = findCompletionEvidenceProblems([{ id: 'build', evidence: ['cmd-1'] }], buildSnapshot(validEvents));
    expect(problems).toEqual([]);
  });

  it('rejects fabricated evidence ids that never resolved to a real tool event', () => {
    const problems = findCompletionEvidenceProblems(
      [{ id: 'build', evidence: ['ghost-99'] }],
      buildSnapshot(validEvents),
    );
    expect(problems).toEqual([{ criterionId: 'build', evidenceId: 'ghost-99', code: 'unknown-evidence' }]);
    expect(describeCompletionEvidenceProblems(problems)).toContain('build:ghost-99:unknown-evidence');
  });

  it('rejects evidence from unsuccessful tool events', () => {
    const problems = findCompletionEvidenceProblems(
      [{ id: 'build', evidence: ['cmd-fail'] }],
      buildSnapshot([
        ['tool.completed', { toolCallId: 'edit-1', toolName: 'project_write_file', state: 'complete' }],
        ['tool.completed', { toolCallId: 'cmd-fail', toolName: 'codex_command', state: 'error' }],
        ['verification.completed', { criterionId: 'build', state: 'passed' }],
      ]),
    );
    expect(problems).toContainEqual({ criterionId: 'build', evidenceId: 'cmd-fail', code: 'unknown-evidence' });
  });

  it('rejects stale evidence observed before the last edit', () => {
    const problems = findCompletionEvidenceProblems(
      [{ id: 'build', evidence: ['cmd-1'] }],
      buildSnapshot([
        ['tool.completed', { toolCallId: 'cmd-1', toolName: 'codex_command', state: 'complete' }],
        ['progress', { kind: 'edit', filePath: 'src/App.tsx' }],
        ['verification.completed', { criterionId: 'build', state: 'passed', evidence: ['cmd-1'] }],
      ]),
    );
    expect(problems).toContainEqual({ criterionId: 'build', evidenceId: 'cmd-1', code: 'stale-evidence' });
  });

  it('rejects criteria without a passed verification event or with empty evidence', () => {
    const missing = findCompletionEvidenceProblems(
      [{ id: 'build', evidence: ['cmd-1'] }],
      buildSnapshot(validEvents.filter(([type]) => type !== 'verification.completed')),
    );
    expect(missing).toEqual([{ criterionId: 'build', evidenceId: null, code: 'missing-verification' }]);

    const failedVerification = findCompletionEvidenceProblems(
      [{ id: 'build', evidence: ['cmd-1'] }],
      buildSnapshot([
        ['tool.completed', { toolCallId: 'cmd-1', toolName: 'codex_command', state: 'complete' }],
        ['verification.completed', { criterionId: 'build', state: 'failed' }],
      ]),
    );
    expect(failedVerification).toEqual([{ criterionId: 'build', evidenceId: null, code: 'missing-verification' }]);

    const empty = findCompletionEvidenceProblems(
      [{ id: 'build', evidence: [] }],
      buildSnapshot([
        ['tool.completed', { toolCallId: 'edit-1', toolName: 'project_write_file', state: 'complete' }],
        ['verification.completed', { criterionId: 'build', state: 'passed' }],
      ]),
    );
    expect(empty).toContainEqual({ criterionId: 'build', evidenceId: null, code: 'empty-evidence' });
  });

  it('blocks verified completions whose criteria carry fabricated or stale evidence', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-p13-core-'));

    try {
      const env = { CODEART_RUNS_DIR: root };

      const journal = new ExecutionRunJournal(
        await createExecutionJournal({
          runId: 'phase13-core-blocked',
          ownerKey: 'owner-a',
          workspaceId: 'ws-a',
          engine: 'web-codex',
          mode: 'build',
          env,
        }),
      );
      await journal.append('tool.completed', {
        toolCallId: 'edit-1',
        toolName: 'project_write_file',
        state: 'complete',
      });
      await journal.append('tool.completed', { toolCallId: 'cmd-1', toolName: 'codex_command', state: 'complete' });
      await journal.append('verification.completed', { criterionId: 'build', state: 'passed', evidence: ['cmd-1'] });

      const core = new CanonicalExecutionCore(journal);
      await core.complete({
        outcome: 'complete',
        summary: 'everything works',
        verified: true,
        criteria: [{ id: 'build', evidence: ['fabricated-call-id'] }],
      });

      expect(core.snapshot.run.report?.outcome).toBe('blocked');
      expect(core.snapshot.run.report?.verified).toBe(false);
      expect(core.snapshot.run.report?.summary).toContain('Completion blocked');
      expect(core.snapshot.run.report?.summary).toContain('unknown-evidence');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('blocks verified completions when verification predates the last edit', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-p13-core-stale-'));

    try {
      const env = { CODEART_RUNS_DIR: root };

      const journal = new ExecutionRunJournal(
        await createExecutionJournal({
          runId: 'phase13-core-stale',
          ownerKey: 'owner-a',
          workspaceId: 'ws-a',
          engine: 'web-codex',
          mode: 'build',
          env,
        }),
      );
      await journal.append('tool.completed', { toolCallId: 'cmd-1', toolName: 'codex_command', state: 'complete' });
      await journal.append('verification.completed', { criterionId: 'build', state: 'passed', evidence: ['cmd-1'] });
      await journal.append('progress', { kind: 'edit', filePath: 'src/App.tsx' });

      const core = new CanonicalExecutionCore(journal);
      await core.complete({
        outcome: 'complete',
        summary: 'everything works',
        verified: true,
        criteria: [{ id: 'build', evidence: ['cmd-1'] }],
      });

      expect(core.snapshot.run.report?.outcome).toBe('blocked');
      expect(core.snapshot.run.report?.summary).toContain('stale-evidence');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('completes verified runs whose criteria are fully proven, and blocks unverified ones', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-p13-core-ok-'));

    try {
      const env = { CODEART_RUNS_DIR: root };

      const journal = new ExecutionRunJournal(
        await createExecutionJournal({
          runId: 'phase13-core-complete',
          ownerKey: 'owner-a',
          workspaceId: 'ws-a',
          engine: 'web-codex',
          mode: 'build',
          env,
        }),
      );
      await journal.append('tool.completed', {
        toolCallId: 'edit-1',
        toolName: 'project_write_file',
        state: 'complete',
      });
      await journal.append('tool.completed', { toolCallId: 'cmd-1', toolName: 'codex_command', state: 'complete' });
      await journal.append('verification.completed', { criterionId: 'build', state: 'passed', evidence: ['cmd-1'] });

      const core = new CanonicalExecutionCore(journal);
      await core.complete({
        outcome: 'complete',
        summary: 'everything works',
        verified: true,
        criteria: [{ id: 'build', evidence: ['cmd-1'] }],
      });

      expect(core.snapshot.run.report?.outcome).toBe('complete');
      expect(core.snapshot.run.report?.verified).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }

    const unverifiedJournal = new ExecutionRunJournal(
      await createExecutionJournal({
        runId: 'phase13-core-unverified',
        ownerKey: 'owner-a',
        workspaceId: 'ws-a',
        engine: 'web-codex',
        mode: 'build',
        env: { CODEART_RUNS_DIR: root },
      }),
    );

    const unverifiedCore = new CanonicalExecutionCore(unverifiedJournal);
    await unverifiedCore.complete({ outcome: 'complete', summary: 'trust me', verified: false });

    expect(unverifiedCore.snapshot.run.report?.outcome).toBe('blocked');
    expect(unverifiedCore.snapshot.run.report?.summary).toContain('verification evidence is missing');
  });
});

describe('Phase 13 — agent evidence relevance', () => {
  it('requires test evidence for plain tasks and test plus preview for preview tasks', () => {
    expect(resolveRequiredEvidenceKinds(undefined, false)).toEqual(['test']);
    expect(resolveRequiredEvidenceKinds(undefined, true)).toEqual(['test', 'preview']);
    expect(resolveRequiredEvidenceKinds(['run'], true)).toEqual(['run']);
  });

  it('rejects evidence that never produces a required kind', () => {
    const record = (kinds: AgentEvidenceRecord['kinds']): AgentEvidenceRecord => ({
      id: 'tool-1',
      toolName: 'project_read_file',
      position: 1,
      revision: 0,
      kinds,
    });

    expect(isEvidenceRelevant(record(['test']), ['test', 'preview'])).toBe(true);
    expect(isEvidenceRelevant(record(['inspect']), ['test'])).toBe(false);
    expect(isEvidenceRelevant(record([]), ['test'])).toBe(false);
  });

  it('keeps the agent_complete gate rejecting unknown, stale and wrong-kind evidence', async () => {
    const source = await readFile(repositoryPath('app/lib/.server/llm/agent-loop.ts'), 'utf8');

    expect(source).toContain('references unknown evidence');
    expect(source).toContain('references stale evidence');
    expect(source).toContain('references wrong-kind evidence');
  });
});

describe('Phase 13 — auto-heal consumes fresh verification tokens', () => {
  it('caps silent repair at two attempts and rejects stale or missing verification', () => {
    expect(DEFAULT_MAX_AUTO_HEAL_ATTEMPTS).toBe(2);

    const base = createAutoHealState();

    const missing = evaluateAutoHealAttempt(base, 'console error', { token: '   ' });
    expect(missing.decision.shouldHeal).toBe(false);
    expect(missing.decision.reason).toBe('invalid-verification');

    const first = evaluateAutoHealAttempt(base, 'console error', { token: 'verify-1' });
    expect(first.decision.shouldHeal).toBe(true);
    expect(first.decision.attemptNumber).toBe(1);
    expect(first.nextState.lastVerificationToken).toBe('verify-1');

    const stale = evaluateAutoHealAttempt(first.nextState, 'console error', { token: 'verify-1' });
    expect(stale.decision.shouldHeal).toBe(false);
    expect(stale.decision.reason).toBe('stale-verification');
    expect(stale.nextState.exhausted).toBe(true);

    const second = evaluateAutoHealAttempt(first.nextState, 'console error', { token: 'verify-2' });
    expect(second.decision.shouldHeal).toBe(true);
    expect(second.decision.attemptNumber).toBe(2);
    expect(second.decision.escalateToStrongModel).toBe(true);

    const third = evaluateAutoHealAttempt(second.nextState, 'console error', { token: 'verify-3' });
    expect(third.decision.shouldHeal).toBe(false);
    expect(third.decision.reason).toBe('max-attempts-reached');
  });
});

describe('Phase 13 — Codex criteria normalization and command evidence', () => {
  it('normalizes agent_complete criteria and drops malformed entries', () => {
    expect(normalizeAgentCompleteCriteria(null)).toEqual([]);
    expect(normalizeAgentCompleteCriteria({ criteria: 'nope' })).toEqual([]);

    expect(
      normalizeAgentCompleteCriteria({
        criteria: [
          { id: ' build ', evidence: [' cmd-1 ', 'cmd-1', '', 42] },
          'garbage',
          null,
          { evidence: ['x'] },
          { id: 'build' },
        ],
      }),
    ).toEqual([{ id: 'build', evidence: ['cmd-1'] }]);
  });

  it('extracts Codex command executions as journaled tool evidence', () => {
    expect(
      extractCodexCommandExecutionEvent(
        JSON.stringify({
          type: 'item.completed',
          item: { type: 'command_execution', id: 'cmd-1', command: 'npm test', exit_code: 0 },
        }),
      ),
    ).toEqual({ callId: 'cmd-1', command: 'npm test', exitCode: 0 });

    expect(
      extractCodexCommandExecutionEvent(
        JSON.stringify({
          type: 'item.completed',
          msg: { item: { type: 'command_execution', id: 'cmd-2', command: 'npm run build', exit_code: 1 } },
        }),
      ),
    ).toEqual({ callId: 'cmd-2', command: 'npm run build', exitCode: 1 });

    expect(extractCodexCommandExecutionEvent(JSON.stringify({ type: 'command_execution', id: 'cmd-3' }))).toEqual({
      callId: 'cmd-3',
      command: '',
      exitCode: null,
    });

    expect(extractCodexCommandExecutionEvent('not json')).toBeNull();
    expect(
      extractCodexCommandExecutionEvent(
        JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', command: 'npm test' } }),
      ),
    ).toBeNull();
    expect(
      extractCodexCommandExecutionEvent(
        JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'done' } }),
      ),
    ).toBeNull();
  });
});
