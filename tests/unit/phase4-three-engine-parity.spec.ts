import { describe, expect, it } from 'vitest';
import {
  buildCanonicalActivitySnapshot,
  canonicalActivityToProgressAnnotations,
  canonicalEventToActivityItem,
  canonicalEventToProgressInfo,
} from '~/lib/common/canonical-activity';
import { buildCodexOrchestratedPrompt } from '~/lib/desktop/codex-protocol';
import { serializeCanonicalRequest } from '~/lib/orchestrator/canonical-request-contract';
import {
  appendExecutionEvent,
  createExecutionRun,
  terminalStatusForReport,
  type ExecutionEngine,
  type ExecutionEvent,
  type ExecutionRunSnapshot,
} from '~/lib/orchestrator/execution-product-contract';
import {
  canonicalActivityStore,
  recordCanonicalProgress,
  resetCanonicalActivity,
} from '~/lib/stores/canonicalActivity';

/**
 * One fixture, three engines.
 *
 * The API path, the Web Codex path and the Desktop Codex path must produce the
 * same event vocabulary, the same sequence semantics and the same activity
 * snapshot for the same request. Only the engine name may differ.
 */
const FIXTURE_PROMPT = 'یک داشبورد ساده با جدول کاربران بساز.';

const FIXTURE_CONVERSATION = [
  { role: 'user', text: 'یک داشبورد ساده با جدول کاربران بساز.' },
  { role: 'assistant', text: 'پروژه با جدول کاربران ساخته شد.' },
];

const FIXTURE_EVENT_SEQUENCE: Array<{ type: ExecutionEvent['type']; payload: Record<string, unknown> }> = [
  { type: 'run.started', payload: { status: 'running' } },
  { type: 'thinking.started', payload: { id: 'reasoning-1' } },
  {
    type: 'thinking.updated',
    payload: { id: 'reasoning-1', summary: 'در حال بررسی ساختار داده کاربران' },
  },
  { type: 'thinking.completed', payload: { id: 'reasoning-1', summary: 'ساختار جدول کاربران مشخص شد.' } },
  {
    type: 'tool.started',
    payload: { toolCallId: 'call-1', toolName: 'write_file', state: 'in-progress' },
  },
  {
    type: 'tool.completed',
    payload: { toolCallId: 'call-1', toolName: 'write_file', state: 'complete', summary: 'users.ts نوشته شد.' },
  },
  {
    type: 'tool.started',
    payload: { toolCallId: 'call-2', toolName: 'run_tests', state: 'in-progress' },
  },
  {
    type: 'tool.completed',
    payload: { toolCallId: 'call-2', toolName: 'run_tests', state: 'complete', summary: '۳ تست موفق.' },
  },
];

function buildEngineSnapshot(engine: ExecutionEngine): ExecutionRunSnapshot {
  let snapshot: ExecutionRunSnapshot = {
    run: createExecutionRun({
      runId: `parity-${engine}`,
      engine,
      ownerKey: 'owner-parity',
      workspaceId: 'ws-parity',
      mode: 'build',
    }),
    events: [],
  };

  for (const event of FIXTURE_EVENT_SEQUENCE) {
    snapshot = appendExecutionEvent(snapshot, event.type, event.payload);
  }

  return snapshot;
}

describe('Phase 4 three-engine parity', () => {
  it('produces the same event vocabulary and sequence for API, Web Codex and Desktop Codex', () => {
    const api = buildEngineSnapshot('api');
    const webCodex = buildEngineSnapshot('web-codex');
    const desktopCodex = buildEngineSnapshot('desktop-codex');

    const vocabulary = (snapshot: ExecutionRunSnapshot) => snapshot.events.map((event) => event.type);

    expect(vocabulary(api)).toEqual(vocabulary(webCodex));
    expect(vocabulary(webCodex)).toEqual(vocabulary(desktopCodex));
    expect(vocabulary(api)).toEqual([
      'run.started',
      'thinking.started',
      'thinking.updated',
      'thinking.completed',
      'tool.started',
      'tool.completed',
      'tool.started',
      'tool.completed',
    ]);

    const sequences = (snapshot: ExecutionRunSnapshot) => snapshot.events.map((event) => event.sequence);

    expect(sequences(api)).toEqual(sequences(webCodex));
    expect(sequences(webCodex)).toEqual(sequences(desktopCodex));
  });

  it('produces the same event payloads for every engine', () => {
    const payloads = (snapshot: ExecutionRunSnapshot) => snapshot.events.map((event) => event.payload);

    expect(payloads(buildEngineSnapshot('api'))).toEqual(payloads(buildEngineSnapshot('web-codex')));
    expect(payloads(buildEngineSnapshot('web-codex'))).toEqual(payloads(buildEngineSnapshot('desktop-codex')));
  });

  it('produces an identical shared activity snapshot for every engine', () => {
    const snapshotFor = (engine: ExecutionEngine) => buildCanonicalActivitySnapshot(buildEngineSnapshot(engine).events);

    const api = snapshotFor('api');
    const webCodex = snapshotFor('web-codex');
    const desktopCodex = snapshotFor('desktop-codex');

    expect(webCodex).toEqual(api);
    expect(desktopCodex).toEqual(api);

    // Only the engine name may differ between the engines.
    expect(api.items.map((item) => item.id)).toEqual(['thinking-reasoning-1', 'tool-call-1', 'tool-call-2']);

    expect(api.items.every((item) => item.status === 'complete')).toBe(true);
    expect(api.hasPending).toBe(false);
  });

  it('produces identical renderer annotations for every engine', () => {
    const annotationsFor = (engine: ExecutionEngine) =>
      canonicalActivityToProgressAnnotations(buildCanonicalActivitySnapshot(buildEngineSnapshot(engine).events));

    const api = annotationsFor('api');

    expect(annotationsFor('web-codex')).toEqual(api);
    expect(annotationsFor('desktop-codex')).toEqual(api);

    expect(api.map((annotation) => annotation.label)).toEqual(['thinking-reasoning-1', 'tool-call-1', 'tool-call-2']);
  });

  it('produces identical transport progress payloads for every engine', () => {
    const progressFor = (engine: ExecutionEngine) =>
      buildEngineSnapshot(engine)
        .events.map((event) => canonicalEventToProgressInfo(event))
        .filter((value): value is NonNullable<typeof value> => value !== null);

    const api = progressFor('api');

    expect(progressFor('web-codex')).toEqual(api);
    expect(progressFor('desktop-codex')).toEqual(api);
  });

  it('drives the shared activity store identically regardless of the transport', () => {
    const runThroughStore = (engine: ExecutionEngine) => {
      resetCanonicalActivity();

      for (const event of buildEngineSnapshot(engine).events) {
        recordCanonicalProgress({
          label: canonicalEventToActivityItem(event, 0)?.id ?? 'unknown',
          status: canonicalEventToActivityItem(event, 0)?.status ?? 'in-progress',
          message: canonicalEventToActivityItem(event, 0)?.title ?? '',
          kind: canonicalEventToActivityItem(event, 0)?.kind,
        });
      }

      return canonicalActivityStore.get();
    };

    const api = runThroughStore('api');

    expect(runThroughStore('web-codex')).toEqual(api);
    expect(runThroughStore('desktop-codex')).toEqual(api);
  });

  it('renders the same canonical prompt for the Codex transport as the shared serializer', () => {
    const shared = serializeCanonicalRequest({
      request: {
        version: 1,
        prompt: FIXTURE_PROMPT,
        mode: 'build',
        conversation: FIXTURE_CONVERSATION,
      },
    });

    const codex = buildCodexOrchestratedPrompt({
      chatMode: 'build',
      userPrompt: FIXTURE_PROMPT,
      conversationTurns: FIXTURE_CONVERSATION,
    });

    // The Codex prompt embeds the canonical request block, never a separate builder.
    expect(codex).toContain('<current_user_request>');
    expect(codex).toContain(FIXTURE_PROMPT);
    expect(codex).toContain('<conversation_history>');
    expect(shared).toContain('<current_user_request>');
    expect(shared).toContain(FIXTURE_PROMPT);
    expect(shared).toContain('<conversation_history>');

    // The retired metadata markers never leak into the canonical prompt.
    expect(codex).not.toMatch(/\[Model:/);
    expect(codex).not.toMatch(/\[Provider:/);
  });

  it('keeps the terminal outcome identical when the same completion evidence is replayed', () => {
    const report = {
      outcome: 'complete' as const,
      summary: 'ساخته شد',
      verified: true,
      criteria: [{ id: 'c1', evidence: ['tool-call-2'] }],
    };

    const complete = (snapshot: ExecutionRunSnapshot) =>
      appendExecutionEvent(snapshot, 'completion', report, {
        status: terminalStatusForReport(report),
        report,
      });

    const api = complete(buildEngineSnapshot('api'));
    const webCodex = complete(buildEngineSnapshot('web-codex'));
    const desktopCodex = complete(buildEngineSnapshot('desktop-codex'));

    expect(webCodex.run.report).toEqual(api.run.report);
    expect(desktopCodex.run.report).toEqual(api.run.report);
    expect(api.run.status).toBe('completed');
  });
});
