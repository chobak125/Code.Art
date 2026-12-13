import { progress, usage } from './canonical-events';
import { ExecutionRunJournal } from './run-journal';
import {
  isTerminalExecutionStatus,
  normalizeExecutionUsage,
  type ExecutionCompletionReport,
  type ExecutionEventType,
  type ExecutionUsage,
} from '~/lib/orchestrator/execution-product-contract';

export type CanonicalExecutionPhase =
  'inspect' | 'plan' | 'implement' | 'run' | 'test' | 'verify' | 'repair' | 'complete';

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

    const report: ExecutionCompletionReport =
      input.outcome === 'complete' && !input.verified
        ? {
            ...input,
            outcome: 'blocked',
            verified: false,
            summary: `Completion blocked: verification evidence is missing. ${input.summary}`,
          }
        : input;

    this.#phase = 'complete';
    this.#terminal = true;
    await this.journal.finish(report);
  }
}
