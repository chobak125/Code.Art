import { progress, usage } from './canonical-events';
import { ExecutionRunJournal } from './run-journal';
import {
  isTerminalExecutionStatus,
  normalizeExecutionUsage,
  type ExecutionCompletionReport,
  type ExecutionEvent,
  type ExecutionEventType,
  type ExecutionRunSnapshot,
  type ExecutionUsage,
} from '~/lib/orchestrator/execution-product-contract';

export type CanonicalExecutionPhase =
  'inspect' | 'plan' | 'implement' | 'run' | 'test' | 'verify' | 'repair' | 'complete';

/** Tools whose successful completion changes workspace files (an edit boundary). */
const EDIT_TOOL_NAMES = new Set([
  'project_write_file',
  'project_replace_lines',
  'project_patch_file',
  'project_delete_path',
  'project_create_directory',
]);

export interface CompletionEvidenceCriterion {
  id: string;
  evidence: string[];
}

export type CompletionEvidenceProblemCode =
  'missing-verification' | 'unknown-evidence' | 'stale-evidence' | 'empty-evidence';

export interface CompletionEvidenceProblem {
  criterionId: string;
  evidenceId: string | null;
  code: CompletionEvidenceProblemCode;
}

/**
 * Phase 13 — evidence gate for completion reports.
 *
 * A criterion is accepted only when the journal itself contains:
 * 1. a `verification.completed` event for that exact criterion in state
 *    `passed` (fabricated criteria without a verification event fail closed),
 * 2. every referenced evidence id resolving to a successful `tool.completed`
 *    journal event (unknown ids are fabricated evidence), and
 * 3. that event observed after the last edit event (stale evidence fails).
 */
export function findCompletionEvidenceProblems(
  criteria: CompletionEvidenceCriterion[] | undefined,
  snapshot: ExecutionRunSnapshot,
): CompletionEvidenceProblem[] {
  if (!criteria || criteria.length === 0) {
    return [];
  }

  const successfulToolEvents = new Map<string, ExecutionEvent>();
  const passedVerificationByCriterion = new Map<string, ExecutionEvent>();

  let lastEditSequence = 0;

  for (const event of snapshot.events) {
    if (event.type === 'completion') {
      continue;
    }

    const payload = (event.payload ?? {}) as Record<string, unknown>;

    if (event.type === 'tool.completed') {
      if (payload.state === 'complete') {
        const toolCallId = typeof payload.toolCallId === 'string' ? payload.toolCallId : null;

        if (toolCallId) {
          successfulToolEvents.set(toolCallId, event);
        }
      }

      if (EDIT_TOOL_NAMES.has(String(payload.toolName ?? ''))) {
        lastEditSequence = Math.max(lastEditSequence, event.sequence);
      }
    } else if (event.type === 'progress' && payload.kind === 'edit') {
      lastEditSequence = Math.max(lastEditSequence, event.sequence);
    } else if (event.type === 'verification.completed') {
      const criterionId = typeof payload.criterionId === 'string' ? payload.criterionId : null;

      if (criterionId && payload.state === 'passed') {
        passedVerificationByCriterion.set(criterionId, event);
      }
    }
  }

  const problems: CompletionEvidenceProblem[] = [];

  for (const criterion of criteria) {
    const verification = passedVerificationByCriterion.get(criterion.id);

    if (!verification) {
      problems.push({ criterionId: criterion.id, evidenceId: null, code: 'missing-verification' });
      continue;
    }

    if (verification.sequence <= lastEditSequence) {
      problems.push({ criterionId: criterion.id, evidenceId: null, code: 'stale-evidence' });
    }

    const evidence = Array.isArray(criterion.evidence) ? criterion.evidence : [];

    if (evidence.length === 0) {
      problems.push({ criterionId: criterion.id, evidenceId: null, code: 'empty-evidence' });
    }

    for (const evidenceId of evidence) {
      const toolEvent = successfulToolEvents.get(evidenceId);

      if (!toolEvent) {
        problems.push({ criterionId: criterion.id, evidenceId, code: 'unknown-evidence' });
        continue;
      }

      if (toolEvent.sequence <= lastEditSequence) {
        problems.push({ criterionId: criterion.id, evidenceId, code: 'stale-evidence' });
      }
    }
  }

  return problems;
}

export function describeCompletionEvidenceProblems(problems: CompletionEvidenceProblem[]): string {
  return problems.map((problem) => `${problem.criterionId}:${problem.evidenceId ?? '-'}:${problem.code}`).join(', ');
}

export class CanonicalExecutionCore {
  #phase: CanonicalExecutionPhase = 'inspect';
  #terminal = false;

  constructor(readonly journal: ExecutionRunJournal) {
    this.#terminal = isTerminalExecutionStatus(journal.snapshot.run.status);
  }

  get phase(): CanonicalExecutionPhase {
    return this.#phase;
  }

  get snapshot() {
    return this.journal.snapshot;
  }

  async start(): Promise<void> {
    if (this.#terminal) {
      return;
    }

    await this.journal.append('run.started', { status: 'running', phase: this.#phase });
  }

  async transition(phase: CanonicalExecutionPhase, payload: Record<string, unknown> = {}): Promise<void> {
    if (this.#terminal) {
      return;
    }

    this.#phase = phase;

    const event = progress(phase, 'in-progress', phase);
    await this.journal.append(event.type, { ...(event.payload as Record<string, unknown>), ...payload });
  }

  async append(type: Exclude<ExecutionEventType, 'completion' | 'run.started'>, payload: unknown): Promise<void> {
    if (this.#terminal) {
      return;
    }

    await this.journal.append(type, payload);
  }

  async recordUsage(value: Partial<ExecutionUsage>): Promise<void> {
    if (this.#terminal) {
      return;
    }

    const event = usage(normalizeExecutionUsage(value));
    await this.journal.append(event.type, event.payload);
  }

  async complete(input: Omit<ExecutionCompletionReport, 'verified'> & { verified: boolean }): Promise<void> {
    if (this.#terminal) {
      return;
    }

    let report: ExecutionCompletionReport = input;

    if (input.outcome === 'complete' && input.verified) {
      /*
       * Phase 13 — a verified completion that carries criteria must prove them
       * against the journal. Fabricated, stale or unsuccessful evidence blocks
       * the run instead of completing it.
       */
      const problems = findCompletionEvidenceProblems(input.criteria, this.journal.snapshot);

      if (problems.length > 0) {
        report = {
          ...input,
          outcome: 'blocked',
          verified: false,
          summary: `Completion blocked: criterion evidence failed validation (${describeCompletionEvidenceProblems(problems)}). ${input.summary}`,
        };
      }
    }

    if (report.outcome === 'complete' && !report.verified) {
      report = {
        ...report,
        outcome: 'blocked',
        verified: false,
        summary: `Completion blocked: verification evidence is missing. ${report.summary}`,
      };
    }

    this.#phase = 'complete';
    this.#terminal = true;
    await this.journal.finish(report);
  }
}
