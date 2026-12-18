import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { runPlanResearch } from '~/lib/.server/llm/plan-research';
import {
  PLAN_RESEARCH_AGENT_LABELS,
  PLAN_RESEARCH_MAX_BLOCK_CHARS,
  PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT,
  PLAN_RESEARCH_MAX_SUMMARY_CHARS,
} from '~/lib/orchestrator/plan-research-contract';
import type { PlanWorkspaceContext } from '~/lib/common/project-context';

/**
 * Phase 15 — pre-plan research subagents.
 *
 * The claims being tested are the ones that separate a subagent fleet from a
 * prompt decoration: the investigations run **concurrently**, each one is
 * **bounded** in time and output size, each one **fails soft** so a dead search
 * provider degrades the evidence instead of blocking the plan, and every finding
 * is **traceable** — an agent may only cite a path or URL it was actually shown.
 */

const mocks = vi.hoisted(() => ({ search: vi.fn(), fetchPage: vi.fn() }));

vi.mock('~/lib/.server/llm/unified-web-research', () => ({
  enhancedWebSearch: mocks.search,
  enhancedWebFetch: mocks.fetchPage,
}));

type LightCompletion = (prompt: string) => Promise<string | null>;

const BASE = {
  userPrompt: 'یک اپ رزرو نوبت کلینیک با تقویم و پیامک یادآوری بساز',
  webSearchEnabled: true,
  plannerTimeoutMs: 500,
  agentTimeoutMs: 500,
} as const;

const TWO_WEB_AGENTS =
  '{"agents":[{"id":"domain-researcher","queries":["clinic booking requirements Iran"],"rationale":"domain obligations"},' +
  '{"id":"technical-benchmark-researcher","queries":["booking slot availability api"],"rationale":"live facts"}]}';

const ONE_DOMAIN_AGENT = '{"agents":[{"id":"domain-researcher","queries":["salon booking"],"rationale":"x"}]}';
const WORKSPACE_AGENT = '{"agents":[{"id":"workspace-investigator","queries":[],"rationale":"existing conventions"}]}';

function searchResults(query: string) {
  return [
    {
      title: `Result for ${query}`,
      url: `https://source.example/${encodeURIComponent(query.slice(0, 24))}`,
      snippet: 'Real clinics require confirmed appointments, a cancellation window and reminder messages.',
    },
  ];
}

/** A light model that answers the planner call and stays silent for everything else. */
function plannerSays(plannerJson: string, other?: (prompt: string) => string | null): LightCompletion {
  return vi.fn(async (prompt: string) => {
    if (prompt.includes('research planner')) {
      return plannerJson;
    }

    return other?.(prompt) ?? null;
  });
}

function workspaceOf(files: Array<{ path: string; content: string }>): PlanWorkspaceContext {
  return { version: 1, files, truncated: false };
}

function synthesizer(json: string): (prompt: string) => string | null {
  return (prompt) => (prompt.includes('research synthesizer') ? json : null);
}

beforeEach(() => {
  mocks.search.mockReset();
  mocks.fetchPage.mockReset();
  mocks.search.mockImplementation(async (query: string) => searchResults(String(query)));
  mocks.fetchPage.mockResolvedValue(null);
});

describe('plan research — orchestration', () => {
  it('runs the selected investigations concurrently instead of serially', async () => {
    let inFlight = 0;
    let peak = 0;

    mocks.search.mockImplementation(async (query: string) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 25));
      inFlight -= 1;

      return searchResults(String(query));
    });

    const report = await runPlanResearch({ ...BASE, runLightCompletion: plannerSays(TWO_WEB_AGENTS) });

    expect(peak).toBe(2);
    expect(report.findings.map((finding) => finding.agent).sort()).toEqual([
      'domain-researcher',
      'technical-benchmark-researcher',
    ]);
    expect(report.degraded).toBe(false);
  });

  it('selects zero investigations when the model decides research would not change the plan', async () => {
    const report = await runPlanResearch({ ...BASE, runLightCompletion: plannerSays('{"agents":[]}') });

    expect(mocks.search).not.toHaveBeenCalled();
    expect(report.findings).toEqual([]);
    expect(report.block).toBe('');
    expect(report.degraded).toBe(false);
  });

  it('never blocks planning when the search provider is dead', async () => {
    mocks.search.mockRejectedValue(new Error('429 rate limited'));

    const report = await runPlanResearch({ ...BASE, runLightCompletion: plannerSays(TWO_WEB_AGENTS) });

    expect(report.findings).toHaveLength(2);
    expect(report.findings.every((finding) => finding.status === 'failed')).toBe(true);
    expect(report.degraded).toBe(true);

    /* A failed investigation is declared, not hidden, so the plan knows what was not checked. */
    expect(report.block).toContain('[domain-researcher] FAILED');
    expect(report.block).toContain('no live search results');
  });

  it('cuts off a hanging investigation at its own deadline', async () => {
    mocks.search.mockImplementation(() => new Promise(() => undefined));
    const startedAt = Date.now();

    const report = await runPlanResearch({
      ...BASE,
      agentTimeoutMs: 40,
      runLightCompletion: plannerSays(TWO_WEB_AGENTS),
    });

    expect(Date.now() - startedAt).toBeLessThan(2000);
    expect(report.findings.every((finding) => finding.status === 'failed')).toBe(true);
  });

  it('reports a skipped investigation instead of searching when the user disabled web access', async () => {
    const events: Array<{ status: string; message: string }> = [];

    const report = await runPlanResearch({
      ...BASE,
      webSearchEnabled: false,
      runLightCompletion: plannerSays(TWO_WEB_AGENTS),
      onEvent: (event) => events.push({ status: event.status, message: event.message }),
    });

    expect(mocks.search).not.toHaveBeenCalled();
    expect(report.findings.every((finding) => finding.status === 'skipped')).toBe(true);
    expect(report.degraded).toBe(false);
    expect(report.block).toContain('SKIPPED');

    /* The timeline must not be told a non-run investigation completed successfully. */
    expect(events.filter((event) => event.status === 'skipped')).toHaveLength(2);
    expect(events.some((event) => event.status === 'complete')).toBe(false);
  });

  it('surfaces one start and one terminal event per agent for the activity timeline', async () => {
    const events: Array<{ agent: string; status: string }> = [];

    await runPlanResearch({
      ...BASE,
      runLightCompletion: plannerSays(TWO_WEB_AGENTS),
      onEvent: (event) => events.push({ agent: event.agent, status: event.status }),
    });

    const terminals = events.filter((event) => event.status !== 'in-progress');

    expect(events.some((event) => event.status === 'in-progress')).toBe(true);
    expect(terminals).toHaveLength(2);
    expect(terminals.every((event) => event.status === 'complete')).toBe(true);
  });

  it('labels findings with the Persian timeline label the UI renders', async () => {
    const report = await runPlanResearch({ ...BASE, runLightCompletion: plannerSays(TWO_WEB_AGENTS) });

    for (const finding of report.findings) {
      expect(finding.label).toBe(PLAN_RESEARCH_AGENT_LABELS[finding.agent]);
      expect(finding.durationMs).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('plan research — evidence traceability', () => {
  it('drops evidence URLs the agent was never shown', async () => {
    const report = await runPlanResearch({
      ...BASE,
      runLightCompletion: plannerSays(
        ONE_DOMAIN_AGENT,
        synthesizer(
          JSON.stringify({
            summary: 'Confirmed appointments and a cancellation window are mandatory.',
            evidence: ['https://invented.example/quote'],
          }),
        ),
      ),
    });

    const finding = report.findings[0];

    expect(finding.status).toBe('ok');
    expect(finding.evidence).toEqual([]);
    expect(finding.summary).toContain('cancellation window');
  });

  it('keeps the synthesized constraints and caps them per finding', async () => {
    const long = 'x'.repeat(PLAN_RESEARCH_MAX_SUMMARY_CHARS + 500);

    const report = await runPlanResearch({
      ...BASE,
      runLightCompletion: plannerSays(
        ONE_DOMAIN_AGENT,
        synthesizer(
          JSON.stringify({ summary: long, evidence: searchResults('salon booking').map((item) => item.url) }),
        ),
      ),
    });

    expect(report.findings[0].summary.length).toBeLessThanOrEqual(PLAN_RESEARCH_MAX_SUMMARY_CHARS);
    expect(report.findings[0].evidence[0].kind).toBe('url');
  });

  it('refuses workspace paths that are not in the snapshot', async () => {
    const report = await runPlanResearch({
      ...BASE,
      workspaceContext: workspaceOf([
        { path: 'src/App.tsx', content: 'export default function App() { return null; }' },
        { path: 'src/lib/utils.ts', content: 'export const cn = (...parts: string[]) => parts.join(" ");' },
      ]),
      runLightCompletion: plannerSays(WORKSPACE_AGENT, (prompt) =>
        prompt.includes('workspace investigator')
          ? JSON.stringify({
              summary: 'React + Tailwind project with a cn() class helper.',
              evidence: ['src/App.tsx', 'src/features/ghost/Invented.tsx'],
              keyFacts: ['src/App.tsx', 'a totally made-up symbol'],
            })
          : null,
      ),
    });

    const finding = report.findings[0];

    expect(finding.agent).toBe('workspace-investigator');
    expect(finding.evidence.map((item) => item.ref)).toEqual(['src/App.tsx']);
    expect(finding.evidence[0].kind).toBe('file');
    expect(finding.summary).toContain('React + Tailwind');
  });

  it('falls back to the raw inventory when the investigator cannot synthesize', async () => {
    const report = await runPlanResearch({
      ...BASE,
      workspaceContext: workspaceOf([
        { path: 'src/App.tsx', content: 'export default function App() { return null; }' },
      ]),
      runLightCompletion: plannerSays(WORKSPACE_AGENT),
    });

    expect(report.findings[0].status).toBe('ok');
    expect(report.findings[0].reason).toContain('raw inventory');
    expect(report.findings[0].evidence[0].ref).toBe('src/App.tsx');
  });

  it('never runs the workspace investigator against an empty workspace', async () => {
    const report = await runPlanResearch({
      ...BASE,
      workspaceContext: workspaceOf([]),
      runLightCompletion: plannerSays(WORKSPACE_AGENT),
    });

    expect(report.findings).toEqual([]);
    expect(report.block).toBe('');
  });
});

describe('plan research — prompt budget', () => {
  it('bounds the whole research block so one verbose answer cannot eat the planning context', async () => {
    mocks.search.mockImplementation(async (query: string) =>
      Array.from({ length: 4 }, (_unused, index) => ({
        title: `Long ${query} ${index}`,
        url: `https://bulk.example/${index}/${encodeURIComponent(query)}`,
        snippet: 'y'.repeat(320),
      })),
    );

    const report = await runPlanResearch({
      ...BASE,
      runLightCompletion: plannerSays(
        TWO_WEB_AGENTS,
        synthesizer(JSON.stringify({ summary: 'z'.repeat(PLAN_RESEARCH_MAX_SUMMARY_CHARS), evidence: [] })),
      ),
    });

    expect(report.block.length).toBeLessThanOrEqual(PLAN_RESEARCH_MAX_BLOCK_CHARS + '\n…[truncated]'.length);
  });

  it('caps cited evidence per agent', async () => {
    mocks.search.mockImplementation(async (query: string) =>
      Array.from({ length: 12 }, (_unused, index) => ({
        title: `Hit ${index}`,
        url: `https://many.example/${index}/${encodeURIComponent(query)}`,
        snippet: `snippet ${index}`,
      })),
    );

    const report = await runPlanResearch({ ...BASE, runLightCompletion: plannerSays(ONE_DOMAIN_AGENT) });

    expect(report.findings[0].evidence.length).toBeLessThanOrEqual(PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT);
  });

  it('tolerates a planner that answers with prose instead of JSON', async () => {
    const report = await runPlanResearch({
      ...BASE,
      runLightCompletion: plannerSays('I think we should look at the domain a bit.'),
    });

    expect(report.findings).toEqual([]);
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it('tolerates a planner call that never answers', async () => {
    const never: LightCompletion = () => new Promise<string>(() => undefined);

    const report = await runPlanResearch({ ...BASE, plannerTimeoutMs: 30, runLightCompletion: never });

    expect(report.findings).toEqual([]);
    expect(report.block).toBe('');
  });

  it('treats a light model that returns nothing as no research, not a crash', async () => {
    const report = await runPlanResearch({ ...BASE, runLightCompletion: vi.fn(async () => null) as Mock });

    expect(report.findings).toEqual([]);
    expect(mocks.search).not.toHaveBeenCalled();
  });
});
