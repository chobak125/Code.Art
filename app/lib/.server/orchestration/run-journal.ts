import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { resolveRuntimeEnvVar, sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';
import {
  appendExecutionEvent,
  createExecutionRun,
  isTerminalExecutionStatus,
  replayExecutionEvents,
  terminalStatusForReport,
  type ExecutionCompletionReport,
  type ExecutionEvent,
  type ExecutionEventType,
  type ExecutionRunDescriptor,
  type ExecutionRunSnapshot,
} from '~/lib/orchestrator/execution-product-contract';

const snapshots = new Map<string, ExecutionRunSnapshot>();
const writeQueues = new Map<string, Promise<void>>();

function getRunsRoot(env?: RuntimeEnv): string {
  return path.resolve(
    resolveRuntimeEnvVar('CODEART_RUNS_DIR', env)?.trim() || path.join(process.cwd(), 'data', 'runs'),
  );
}

function getRunPath(ownerKey: string, runId: string, env?: RuntimeEnv): string {
  return path.join(getRunsRoot(env), sanitizeIdSegment(ownerKey, 'local'), `${sanitizeIdSegment(runId, 'run')}.json`);
}

async function persist(ownerKey: string, snapshot: ExecutionRunSnapshot, env?: RuntimeEnv): Promise<void> {
  const target = getRunPath(ownerKey, snapshot.run.runId, env);

  const queued = (writeQueues.get(target) ?? Promise.resolve()).then(async () => {
    await fs.mkdir(path.dirname(target), { recursive: true });

    const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(snapshot), 'utf8');

    try {
      await fs.rename(temporary, target);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;

      if (code !== 'EPERM' && code !== 'EEXIST') {
        throw error;
      }

      await fs.rm(target, { force: true });
      await fs.rename(temporary, target);
    }
  });
  writeQueues.set(
    target,
    queued.catch(() => undefined),
  );
  await queued;
}

export async function loadExecutionRun(
  ownerKey: string,
  runId: string,
  env?: RuntimeEnv,
): Promise<ExecutionRunSnapshot | null> {
  const key = `${ownerKey}:${runId}`;
  const cached = snapshots.get(key);

  if (cached) {
    return cached;
  }

  try {
    let parsed = JSON.parse(await fs.readFile(getRunPath(ownerKey, runId, env), 'utf8')) as ExecutionRunSnapshot;

    if (parsed.run.ownerKey !== ownerKey || parsed.run.runId !== runId) {
      return null;
    }

    if (!isTerminalExecutionStatus(parsed.run.status) && parsed.run.status !== 'queued') {
      const report: ExecutionCompletionReport = {
        outcome: 'interrupted',
        summary:
          'The executor process restarted before a terminal result was recorded. Side effects were not replayed.',
        verified: false,
      };
      parsed = appendExecutionEvent(parsed, 'completion', report, {
        status: 'interrupted',
        report,
      });
      await persist(ownerKey, parsed, env);
    }

    snapshots.set(key, parsed);

    return parsed;
  } catch {
    return null;
  }
}

export async function createExecutionJournal(input: {
  runId?: string;
  ownerKey: string;
  workspaceId: string;
  engine: ExecutionRunDescriptor['engine'];
  mode: ExecutionRunDescriptor['mode'];
  env?: RuntimeEnv;
  restartOf?: string;
}): Promise<ExecutionRunSnapshot> {
  if (input.runId) {
    const existing = await loadExecutionRun(input.ownerKey, input.runId, input.env);

    if (existing) {
      return existing;
    }
  }

  const run = createExecutionRun(input);
  const snapshot = { run, events: [] } satisfies ExecutionRunSnapshot;
  snapshots.set(`${input.ownerKey}:${run.runId}`, snapshot);
  await persist(input.ownerKey, snapshot, input.env);

  return snapshot;
}

export class ExecutionRunJournal {
  #snapshot: ExecutionRunSnapshot;
  readonly #env?: RuntimeEnv;
  #operationQueue: Promise<unknown> = Promise.resolve();

  constructor(snapshot: ExecutionRunSnapshot, env?: RuntimeEnv) {
    this.#snapshot = snapshot;
    this.#env = env;
  }

  get snapshot(): ExecutionRunSnapshot {
    return this.#snapshot;
  }

  async append<T>(type: ExecutionEventType, payload: T): Promise<ExecutionEvent<T> | null> {
    const operation = this.#operationQueue.then(async () => {
      const next = appendExecutionEvent(this.#snapshot, type, payload);

      if (next === this.#snapshot) {
        return null;
      }

      this.#snapshot = next;
      snapshots.set(`${next.run.ownerKey}:${next.run.runId}`, next);
      await persist(next.run.ownerKey, next, this.#env);

      return next.events.at(-1) as ExecutionEvent<T>;
    });
    this.#operationQueue = operation.catch(() => undefined);

    return operation;
  }

  async finish(report: ExecutionCompletionReport): Promise<ExecutionEvent | null> {
    const operation = this.#operationQueue.then(async () => {
      const next = appendExecutionEvent(this.#snapshot, 'completion', report, {
        status: terminalStatusForReport(report),
        report,
      });

      if (next === this.#snapshot) {
        return null;
      }

      this.#snapshot = next;
      snapshots.set(`${next.run.ownerKey}:${next.run.runId}`, next);
      await persist(next.run.ownerKey, next, this.#env);

      return next.events.at(-1) ?? null;
    });
    this.#operationQueue = operation.catch(() => undefined);

    return operation;
  }
}

export async function replayExecutionRun(
  ownerKey: string,
  runId: string,
  afterSequence: number,
  env?: RuntimeEnv,
): Promise<{ run: ExecutionRunDescriptor; events: ExecutionEvent[] } | null> {
  const snapshot = await loadExecutionRun(ownerKey, runId, env);

  if (!snapshot) {
    return null;
  }

  return { run: snapshot.run, events: replayExecutionEvents(snapshot, afterSequence) };
}

export async function markRunningRunsInterrupted(env?: RuntimeEnv): Promise<void> {
  for (const [key, snapshot] of snapshots) {
    if (!isTerminalExecutionStatus(snapshot.run.status) && snapshot.run.status !== 'queued') {
      const journal = new ExecutionRunJournal(snapshot, env);
      await journal.finish({
        outcome: 'interrupted',
        summary:
          'The executor process restarted before a terminal result was recorded. Side effects were not replayed.',
        verified: false,
      });
      snapshots.set(key, journal.snapshot);
    }
  }
}
