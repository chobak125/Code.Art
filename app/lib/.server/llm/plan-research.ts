import { enhancedWebSearch } from './unified-web-research';
import { formatPlanWorkspaceContext, type PlanWorkspaceContext } from '~/lib/common/project-context';
import {
  buildDomainSynthesisPrompt,
  buildResearchPlannerPrompt,
  buildWorkspaceInvestigationPrompt,
  parseResearchPlanJson,
  parseWorkspaceInvestigationJson,
  PLAN_RESEARCH_AGENT_LABELS,
  PLAN_RESEARCH_DEFAULT_TIMEOUT_MS,
  PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT,
  PLAN_RESEARCH_MAX_SUMMARY_CHARS,
  renderPlanResearchBlock,
  withTimeout,
  type PlanResearchAgentId,
  type PlanResearchFinding,
} from '~/lib/orchestrator/plan-research-contract';

/**
 * Read-only plan research agents.
 *
 * Three properties make this a *subagent* system rather than a prompt
 * decoration: each investigator runs in its own fresh, bounded context; they run
 * concurrently so planning latency does not grow linearly; and each one fails
 * soft — a dead search provider degrades the report, it never blocks the plan.
 *
 * No agent may edit files or run commands. That is enforced structurally: the
 * only capabilities handed to them are a read-only workspace snapshot string and
 * a light-model completion function.
 */

export interface PlanResearchEvent {
  agent: PlanResearchAgentId;

  /** `skipped` and `failed` are reported as themselves: the timeline must not dress a non-run as a success. */
  status: 'in-progress' | 'complete' | 'failed' | 'skipped';
  message: string;
  detail?: string;
}

export interface PlanResearchInput {
  userPrompt: string;
  conversationSummary?: string;
  workspaceContext?: PlanWorkspaceContext;
  env?: Record<string, string | undefined>;
  webSearchEnabled: boolean;

  /** Provider-agnostic light-model completion. Read-only by construction. */
  runLightCompletion: (prompt: string) => Promise<string | null>;
  plannerTimeoutMs?: number;
  agentTimeoutMs?: number;
  onEvent?: (event: PlanResearchEvent) => void;
}

export interface PlanResearchReport {
  findings: PlanResearchFinding[];

  /** True when at least one selected investigation could not complete. */
  degraded: boolean;
  block: string;
}

function normalizeWorkspacePath(path: string): string {
  return path.replace(/^\/home\/project\//, '').replace(/\\/g, '/');
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function elapsed(startedAt: number): number {
  return Math.max(0, Math.round(now() - startedAt));
}

function finding(
  agent: PlanResearchAgentId,
  status: PlanResearchFinding['status'],
  startedAt: number,
  extra: Partial<PlanResearchFinding> = {},
): PlanResearchFinding {
  return {
    agent,
    status,
    label: PLAN_RESEARCH_AGENT_LABELS[agent],
    summary: extra.summary ?? '',
    evidence: extra.evidence ?? [],
    durationMs: elapsed(startedAt),
    reason: extra.reason,
  };
}

async function runWorkspaceInvestigator(input: PlanResearchInput, timeoutMs: number): Promise<PlanResearchFinding> {
  const startedAt = now();
  const files = input.workspaceContext?.files ?? [];

  if (files.length === 0) {
    return finding('workspace-investigator', 'skipped', startedAt, { reason: 'no project files in workspace' });
  }

  const contextText = formatPlanWorkspaceContext(input.workspaceContext);

  if (!contextText) {
    return finding('workspace-investigator', 'skipped', startedAt, { reason: 'workspace snapshot unavailable' });
  }

  const knownPaths = new Set(files.map((file) => normalizeWorkspacePath(file.path)));

  const raw = await withTimeout(
    input.runLightCompletion(
      buildWorkspaceInvestigationPrompt({ userPrompt: input.userPrompt, workspaceContext: contextText }),
    ),
    timeoutMs,
    () => null,
  );

  if (!raw) {
    // Fall back to the raw inventory: still factual, just less digested.
    return finding('workspace-investigator', 'ok', startedAt, {
      summary: `Direct workspace inventory (${files.length} inspected files): ${Array.from(knownPaths)
        .slice(0, PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT)
        .join(', ')}.`,
      evidence: Array.from(knownPaths)
        .slice(0, PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT)
        .map((ref) => ({ ref, kind: 'file' as const })),
      reason: 'model synthesis unavailable, raw inventory used',
    });
  }

  const parsed = parseWorkspaceInvestigationJson(raw, knownPaths);

  if (!parsed) {
    return finding('workspace-investigator', 'failed', startedAt, { reason: 'unusable investigator output' });
  }

  return finding('workspace-investigator', 'ok', startedAt, {
    summary: [parsed.summary, parsed.keyFacts.length ? `must touch: ${parsed.keyFacts.join('; ')}` : '']
      .filter(Boolean)
      .join('\n'),
    evidence: parsed.evidence.map((ref) => ({ ref, kind: 'file' as const })),
  });
}

async function runWebInvestigator(
  input: PlanResearchInput,
  agent: Extract<PlanResearchAgentId, 'domain-researcher' | 'technical-benchmark-researcher'>,
  queries: string[],
  timeoutMs: number,
): Promise<PlanResearchFinding> {
  const startedAt = now();

  if (!input.webSearchEnabled) {
    return finding(agent, 'skipped', startedAt, { reason: 'web search disabled by user' });
  }

  const digested: string[] = [];
  const urls: string[] = [];

  for (const query of queries) {
    input.onEvent?.({ agent, status: 'in-progress', message: `جستجو: ${query}` });

    const results = await withTimeout(
      enhancedWebSearch(query, 4, input.env).catch(() => []),
      timeoutMs,
      () => [] as Awaited<ReturnType<typeof enhancedWebSearch>>,
    );

    for (const result of results) {
      urls.push(result.url);
      digested.push(`- ${result.title} (${result.url})\n  ${result.snippet ?? ''}`);
    }
  }

  if (digested.length === 0) {
    return finding(agent, 'failed', startedAt, { reason: 'no live search results' });
  }

  const digest = digested.slice(0, 12).join('\n');
  const allowed = new Set(urls);

  const raw = await withTimeout(
    input.runLightCompletion(buildDomainSynthesisPrompt({ agent, userPrompt: input.userPrompt, searchDigest: digest })),
    timeoutMs,
    () => null,
  );

  const synthesized = raw ? parseSynthesisJson(raw, allowed) : null;

  if (!synthesized) {
    return finding(agent, 'ok', startedAt, {
      summary: digest.slice(0, PLAN_RESEARCH_MAX_SUMMARY_CHARS),
      evidence: Array.from(allowed)
        .slice(0, PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT)
        .map((ref) => ({ ref, kind: 'url' as const })),
      reason: 'synthesis unavailable, raw digest passed',
    });
  }

  return finding(agent, 'ok', startedAt, {
    summary: synthesized.summary,
    evidence: synthesized.evidence.map((ref) => ({ ref, kind: 'url' as const })),
  });
}

function parseSynthesisJson(raw: string, allowedUrls: Set<string>): { summary: string; evidence: string[] } | null {
  const match = String(raw || '').match(/\{[\s\S]*\}/);

  if (!match) {
    return null;
  }

  try {
    const parsed = JSON.parse(match[0]) as { summary?: unknown; evidence?: unknown };

    if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) {
      return null;
    }

    const evidence = (Array.isArray(parsed.evidence) ? parsed.evidence : []).filter(
      (ref): ref is string => typeof ref === 'string' && allowedUrls.has(ref),
    );

    return {
      summary: parsed.summary.trim().slice(0, PLAN_RESEARCH_MAX_SUMMARY_CHARS),
      evidence: Array.from(new Set(evidence)).slice(0, PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT),
    };
  } catch {
    return null;
  }
}

/**
 * Runs the selected investigations in parallel and returns both the structured
 * report and the serialized block for the planning prompt.
 */
export async function runPlanResearch(input: PlanResearchInput): Promise<PlanResearchReport> {
  const agentTimeoutMs = input.agentTimeoutMs ?? PLAN_RESEARCH_DEFAULT_TIMEOUT_MS;
  const hasWorkspaceFiles = Boolean(input.workspaceContext?.files.length);
  const plannerBudget = input.plannerTimeoutMs ?? 8_000;

  const plan = await withTimeout(
    input
      .runLightCompletion(
        buildResearchPlannerPrompt({
          userPrompt: input.userPrompt,
          conversationSummary: input.conversationSummary,
          hasWorkspaceFiles,
        }),
      )
      .catch(() => null),
    plannerBudget,
    () => null,
  );

  const selected = plan ? parseResearchPlanJson(plan, hasWorkspaceFiles).agents : [];
  const tasks: Array<Promise<PlanResearchFinding>> = [];

  for (const agent of selected) {
    const agentId = agent.id;
    input.onEvent?.({ agent: agentId, status: 'in-progress', message: PLAN_RESEARCH_AGENT_LABELS[agentId] });

    if (agentId === 'workspace-investigator') {
      tasks.push(runWorkspaceInvestigator(input, agentTimeoutMs));
    } else {
      tasks.push(runWebInvestigator(input, agentId, agent.queries, agentTimeoutMs));
    }
  }

  const settled = await Promise.allSettled(tasks);

  const findings: PlanResearchFinding[] = settled.map((entry, index) => {
    const agent = selected[index]?.id ?? 'workspace-investigator';

    if (entry.status === 'fulfilled') {
      return entry.value;
    }

    return finding(agent, 'failed', now(), { reason: errorReason(entry.reason) });
  });

  for (const item of findings) {
    input.onEvent?.({
      agent: item.agent,
      status: item.status === 'ok' ? 'complete' : item.status,
      message: PLAN_RESEARCH_AGENT_LABELS[item.agent],
      detail: item.reason ?? `${item.evidence.length} مورد مستند شد`,
    });
  }

  return {
    findings,
    degraded: findings.some((item) => item.status === 'failed'),
    block: renderPlanResearchBlock(findings),
  };
}

function errorReason(entry: unknown): string {
  return entry instanceof Error ? entry.message.slice(0, 120) : 'investigation aborted';
}
