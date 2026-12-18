/**
 * Plan research contract — shared by the server orchestrator, the `/api/plan`
 * route and the activity timeline renderer.
 *
 * CodeArt used to bolt one web search onto the planning prompt and hope the
 * result was relevant. Real planning intelligence comes from *investigating
 * first*: inspect what already exists, learn what the domain actually requires,
 * and check current technical facts — each in its own bounded, read-only context
 * with traceable evidence. Every finding is labelled with how it was obtained so
 * the plan can never cite something no agent actually looked at.
 */

export type PlanResearchAgentId = 'workspace-investigator' | 'domain-researcher' | 'technical-benchmark-researcher';

export const PLAN_RESEARCH_AGENT_IDS: PlanResearchAgentId[] = [
  'workspace-investigator',
  'domain-researcher',
  'technical-benchmark-researcher',
];

export type PlanResearchStatus = 'ok' | 'failed' | 'skipped';

export interface PlanResearchEvidence {
  /** Workspace path, or source URL for web findings. */
  ref: string;
  kind: 'file' | 'url';
  note?: string;
}

export interface PlanResearchFinding {
  agent: PlanResearchAgentId;
  status: PlanResearchStatus;

  /** Short label shown in the activity timeline. */
  label: string;

  /** Model-shaped conclusions, hard-bounded. */
  summary: string;
  evidence: PlanResearchEvidence[];
  durationMs: number;

  /** Populated when status is `failed` or `skipped`. */
  reason?: string;
}

/** Per-finding budget: a researcher must inform the plan, not replace it. */
export const PLAN_RESEARCH_MAX_SUMMARY_CHARS = 1200;

/** Whole-block budget, applied after the per-finding caps. */
export const PLAN_RESEARCH_MAX_BLOCK_CHARS = 6_000;

export const PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT = 6;

export const PLAN_RESEARCH_DEFAULT_TIMEOUT_MS = 12_000;

export const PLAN_RESEARCH_AGENT_LABELS: Record<PlanResearchAgentId, string> = {
  'workspace-investigator': 'بررسی کدهای موجود پروژه',
  'domain-researcher': 'تحقیق دامنهٔ محصول',
  'technical-benchmark-researcher': 'بررسی فنی روز',
};

export interface PlanResearchPlan {
  agents: Array<{ id: PlanResearchAgentId; queries: string[]; rationale: string }>;
}

/**
 * One cheap light-model call decides *which* investigators are worth running.
 * No hardcoded keyword rules: the model itself judges whether live research
 * would change the plan.
 */
export function buildResearchPlannerPrompt(input: {
  userPrompt: string;
  conversationSummary?: string;
  hasWorkspaceFiles: boolean;
}): string {
  return [
    'You are CodeArt’s research planner. Before writing an implementation plan, decide which read-only investigations are genuinely worth running for the request below.',
    '',
    'Available investigators (choose ZERO to THREE):',
    '- "workspace-investigator": inspects the existing project files. Only selectable when the workspace already contains project files.',
    '- "domain-researcher": live web research about what real products in this exact domain require — data-model constraints, mandatory flows, regional/legal rules (payments, addresses, identifiers, formatting), user expectations.',
    '- "technical-benchmark-researcher": live web research about current, version-sensitive technical facts the plan would otherwise get wrong — a named library/API capability, protocol change, platform constraint.',
    '',
    'Rules:',
    '- Purely local UI tweaks, refactors and already-clear engineering work need NO web agents.',
    '- Never select a web agent for knowledge you already have; only pick questions where a current, external answer changes the plan.',
    '- `queries` must be 1-2 short, high-signal search strings per selected agent (English for global technical topics, Persian for Iran-specific services/regulations).',
    '- `workspace-investigator` takes an empty queries array.',
    '- `rationale` is one short sentence explaining why this investigation is needed.',
    '- Return ONLY valid JSON, no prose: {"agents":[{"id":"...","queries":["..."],"rationale":"..."}]}',
    input.hasWorkspaceFiles ? '' : 'The workspace is empty — do NOT select "workspace-investigator".',
    input.conversationSummary
      ? `\n<prior_conversation>\n${input.conversationSummary.slice(0, 1200)}\n</prior_conversation>`
      : '',
    `\n<user_request>\n${input.userPrompt.trim().slice(0, 1500)}\n</user_request>`,
  ]
    .filter(Boolean)
    .join('\n');
}

function isPlanResearchAgentId(value: unknown): value is PlanResearchAgentId {
  return typeof value === 'string' && (PLAN_RESEARCH_AGENT_IDS as string[]).includes(value);
}

/** Defensive parse: a malformed model answer degrades to "no research", never to a crash. */
export function parseResearchPlanJson(raw: string, hasWorkspaceFiles: boolean): PlanResearchPlan {
  const match = String(raw || '').match(/\{[\s\S]*\}/);

  if (!match) {
    return { agents: [] };
  }

  try {
    const parsed = JSON.parse(match[0]) as { agents?: unknown };

    if (!Array.isArray(parsed.agents)) {
      return { agents: [] };
    }

    const seen = new Set<PlanResearchAgentId>();
    const agents: PlanResearchPlan['agents'] = [];

    for (const entry of parsed.agents) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }

      const candidate = entry as { id?: unknown; queries?: unknown; rationale?: unknown };

      if (!isPlanResearchAgentId(candidate.id) || seen.has(candidate.id)) {
        continue;
      }

      if (candidate.id === 'workspace-investigator' && !hasWorkspaceFiles) {
        continue;
      }

      const queries =
        candidate.id === 'workspace-investigator'
          ? []
          : (Array.isArray(candidate.queries) ? candidate.queries : [])
              .filter((q): q is string => typeof q === 'string' && q.trim().length >= 3)
              .map((q) => q.trim().slice(0, 140))
              .slice(0, 2);

      if (candidate.id !== 'workspace-investigator' && queries.length === 0) {
        continue;
      }

      seen.add(candidate.id);
      agents.push({
        id: candidate.id,
        queries,
        rationale: typeof candidate.rationale === 'string' ? candidate.rationale.trim().slice(0, 160) : '',
      });

      if (agents.length === 3) {
        break;
      }
    }

    return { agents };
  } catch {
    return { agents: [] };
  }
}

/**
 * Researcher output shape. `evidence` must only list paths/URLs that were
 * actually supplied to the agent, which is what makes the plan auditable.
 */
export function buildWorkspaceInvestigationPrompt(input: { userPrompt: string; workspaceContext: string }): string {
  return [
    'You are CodeArt’s read-only workspace investigator. Inspect the supplied project snapshot and report ONLY facts that constrain an implementation plan for the request below.',
    'You must not propose the plan, edit files, or invent paths that are not in the snapshot.',
    '',
    'Report as compact JSON: {"summary":"...","evidence":["<exact path>", "..."],"keyFacts":["..."]}',
    '- summary: at most 900 characters — stack and framework, entry points, existing conventions (state, styling, data access), what is already implemented, and the real integration points a new feature must respect.',
    '- evidence: only exact paths present in the snapshot, maximum 6.',
    '- keyFacts: up to 5 short strings naming concrete files/symbols a plan must touch.',
    '',
    `<project_snapshot>\n${input.workspaceContext.slice(0, 12_000)}\n</project_snapshot>`,
    `\n<user_request>\n${input.userPrompt.trim().slice(0, 1200)}\n</user_request>`,
  ].join('\n');
}

export interface WorkspaceInvestigationResult {
  summary: string;
  evidence: string[];
  keyFacts: string[];
}

/** Rejects any path the snapshot does not contain, so evidence stays traceable. */
export function parseWorkspaceInvestigationJson(
  raw: string,
  knownPaths: Set<string>,
): WorkspaceInvestigationResult | null {
  const match = String(raw || '').match(/\{[\s\S]*\}/);

  if (!match) {
    return null;
  }

  try {
    const parsed = JSON.parse(match[0]) as { summary?: unknown; evidence?: unknown; keyFacts?: unknown };

    if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) {
      return null;
    }

    const evidence = (Array.isArray(parsed.evidence) ? parsed.evidence : []).filter(
      (ref): ref is string => typeof ref === 'string' && knownPaths.has(ref.replace(/^\/home\/project\//, '')),
    );

    const keyFacts = (Array.isArray(parsed.keyFacts) ? parsed.keyFacts : [])
      .filter((fact): fact is string => typeof fact === 'string' && fact.trim().length > 0)
      .map((fact) => fact.trim().slice(0, 200))
      .slice(0, 5);

    return {
      summary: parsed.summary.trim().slice(0, PLAN_RESEARCH_MAX_SUMMARY_CHARS),
      evidence: Array.from(new Set(evidence)).slice(0, PLAN_RESEARCH_MAX_EVIDENCE_PER_AGENT),
      keyFacts,
    };
  } catch {
    return null;
  }
}

export function buildDomainSynthesisPrompt(input: {
  agent: PlanResearchAgentId;
  userPrompt: string;
  searchDigest: string;
}): string {
  return [
    'You are CodeArt’s read-only research synthesizer. Turn the live search digest below into planning input.',
    'Do NOT write the implementation plan, do NOT invent sources, and do NOT repeat the digest verbatim.',
    '',
    'Return ONLY valid JSON: {"summary":"...","evidence":["<url>", "..."]}',
    '- summary: at most 900 characters of concrete, decision-changing constraints for THIS request (obligations, expected data shapes, local conventions, pitfalls).',
    '- evidence: only URLs present in the digest, maximum 6.',
    '',
    `Investigation type: ${input.agent === 'domain-researcher' ? 'domain product requirements' : 'current technical facts'}`,
    `\n<user_request>\n${input.userPrompt.trim().slice(0, 1200)}\n</user_request>`,
    `\n<search_digest>\n${input.searchDigest.slice(0, 9_000)}\n</search_digest>`,
  ].join('\n');
}

/**
 * Serialize findings into the block the planning model receives. Failed and
 * skipped investigations are stated explicitly instead of being silently
 * dropped, so the plan knows what was *not* checked.
 */
export function renderPlanResearchBlock(findings: PlanResearchFinding[]): string {
  if (findings.length === 0) {
    return '';
  }

  const sections = findings.map((finding) => {
    const head = `[${finding.agent}] ${finding.status.toUpperCase()}${finding.reason ? ` (${finding.reason})` : ''}`;
    const lines = [head, finding.summary || '(no findings)'];

    if (finding.evidence.length > 0) {
      lines.push(`evidence: ${finding.evidence.map((item) => item.ref).join(' | ')}`);
    }

    return lines.join('\n');
  });

  const block = [
    'VERIFIED PRE-PLAN RESEARCH (read-only investigations run by CodeArt for this exact request):',
    ...sections,
  ].join('\n\n');

  return block.length > PLAN_RESEARCH_MAX_BLOCK_CHARS
    ? `${block.slice(0, PLAN_RESEARCH_MAX_BLOCK_CHARS)}\n…[truncated]`
    : block;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, onTimeout: () => T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) {
        return;
      }

      settled = true;
      resolve(onTimeout());
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timer);
        resolve(onTimeout());
      },
    );
  });
}
