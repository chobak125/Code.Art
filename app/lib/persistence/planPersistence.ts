import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';

/**
 * Phase 9 — the browser side of durable plan persistence.
 *
 * The contract of this module:
 *
 * - The **server** is the source of truth. `localStorage` is only a cache that
 *   makes the plan visible before the network answers.
 * - `restorePlan` prefers the server record and falls back to the cache only
 *   when the server has no plan for the workspace.
 * - `savePlan` writes to the server first. The cache is updated only after the
 *   server accepted the revision, so the cache can never advertise a revision
 *   the server never stored.
 * - `approvePlan` asks the server to approve **one exact revision**. A stale
 *   revision fails closed with `plan_revision_stale`, and the caller must not
 *   execute anything in that case.
 */

export interface PlanRevisionPayload {
  planId: string;
  revision: number;
  title: string;
  markdown: string;
  originalPrompt: string;
  status: 'draft' | 'approved' | 'superseded';

  /** ISO timestamps straight from the server record; the history strip shows them. */
  createdAt: string;
  updatedAt: string;
}

export interface PlanSaveResult {
  ok: boolean;
  code?: string;
  error?: string;
  revision?: PlanRevisionPayload;
  plan?: StructuredPlan;
}

const PLAN_STORAGE_PREFIX = 'codeart_active_plan:';

function storageKey(workspaceId: string): string {
  return `${PLAN_STORAGE_PREFIX}${workspaceId || 'default'}`;
}

function readCache(workspaceId: string): StructuredPlan | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(storageKey(workspaceId));

    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as StructuredPlan;

    if (parsed && typeof parsed.markdown === 'string' && parsed.markdown.length > 50) {
      return parsed;
    }
  } catch {
    /* ignore a corrupt cache */
  }

  return null;
}

function writeCache(workspaceId: string, plan: StructuredPlan | null): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    const key = storageKey(workspaceId);

    if (!plan) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);

      return;
    }

    window.localStorage.setItem(key, JSON.stringify(plan));
  } catch {
    /* ignore storage quota errors */
  }
}

async function readError(response: Response): Promise<{ code?: string; error?: string }> {
  const body = (await response
    .clone()
    .json()
    .catch(() => ({}))) as { code?: string; error?: string; message?: string };

  return { code: body.code, error: body.error || body.message };
}

/**
 * Saves a plan as a new server-side revision.
 */
export async function savePlanToServer(input: { workspaceId: string; plan: StructuredPlan }): Promise<PlanSaveResult> {
  try {
    const response = await fetch('/api/plans', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        workspaceId: input.workspaceId,
        planId: input.plan.id,
        title: input.plan.title,
        markdown: input.plan.markdown,
        originalPrompt: input.plan.originalPrompt,
      }),
    });

    if (!response.ok) {
      const failure = await readError(response);

      return { ok: false, code: failure.code, error: failure.error };
    }

    const body = (await response.json()) as {
      revision?: PlanRevisionPayload;
      plan?: StructuredPlan;
    };

    if (body.plan) {
      writeCache(input.workspaceId, body.plan);
    }

    return { ok: true, revision: body.revision, plan: body.plan };
  } catch (error) {
    return {
      ok: false,
      code: 'plan_save_unreachable',
      error: error instanceof Error ? error.message : 'ذخیرهٔ پلن روی سرور ناموفق بود.',
    };
  }
}

/**
 * Approves exactly one revision.
 *
 * A stale revision fails closed: `ok` is `false` and the caller must not
 * start an execution.
 */
export async function approvePlanOnServer(input: {
  workspaceId: string;
  planId: string;
  revision: number;
}): Promise<PlanSaveResult> {
  try {
    const response = await fetch('/api/plans', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'approve',
        workspaceId: input.workspaceId,
        planId: input.planId,
        revision: input.revision,
      }),
    });

    if (!response.ok) {
      const failure = await readError(response);

      return { ok: false, code: failure.code, error: failure.error };
    }

    const body = (await response.json()) as {
      revision?: PlanRevisionPayload;
      plan?: StructuredPlan;
    };

    if (body.plan) {
      writeCache(input.workspaceId, body.plan);
    }

    return { ok: true, revision: body.revision, plan: body.plan };
  } catch (error) {
    return {
      ok: false,
      code: 'plan_approval_unreachable',
      error: error instanceof Error ? error.message : 'تأیید پلن روی سرور ناموفق بود.',
    };
  }
}

/**
 * Resolves the approved revision of a plan, but only when it is **exactly**
 * the revision the caller asked for.
 *
 * This is the gate in front of an execution: a plan that was edited after the
 * user saw it must never be executed, so a mismatch resolves to `null` instead
 * of to a different plan.
 */
export async function resolveApprovedPlan(
  workspaceId: string,
  planId: string,
  revision: number,
): Promise<StructuredPlan | null> {
  try {
    const params = new URLSearchParams({
      workspaceId: workspaceId || 'default',
      planId,
      approved: '1',
    });

    const response = await fetch(`/api/plans?${params.toString()}`, { credentials: 'same-origin' });

    if (!response.ok) {
      return null;
    }

    const body = (await response.json()) as {
      revision?: PlanRevisionPayload | null;
      plan?: StructuredPlan | null;
    };

    if (!body.revision || body.revision.revision !== revision) {
      return null;
    }

    return body.plan ?? null;
  } catch {
    return null;
  }
}

/**
 * Restores the plan of a workspace.
 *
 * The server wins. The cache is only used when the server has no plan yet, so
 * a refresh, a logout/login, a device change and a reconnect all show the
 * same plan.
 */
export async function restorePlan(workspaceId: string): Promise<StructuredPlan | null> {
  try {
    const response = await fetch(`/api/plans?workspaceId=${encodeURIComponent(workspaceId || 'default')}`, {
      credentials: 'same-origin',
    });

    if (response.ok) {
      const body = (await response.json()) as { plan?: StructuredPlan | null };

      if (body.plan && typeof body.plan.markdown === 'string') {
        writeCache(workspaceId, body.plan);

        return body.plan;
      }

      // The server answered and has no plan: the cache must not resurrect one.
      writeCache(workspaceId, null);

      return null;
    }
  } catch {
    /* fall through to the cache */
  }

  return readCache(workspaceId);
}

/**
 * The revision history of a plan, newest first.
 */
export async function listPlanRevisionHistory(workspaceId: string, planId?: string): Promise<PlanRevisionPayload[]> {
  const params = new URLSearchParams({ workspaceId: workspaceId || 'default', history: '1' });

  if (planId) {
    params.set('planId', planId);
  }

  try {
    const response = await fetch(`/api/plans?${params.toString()}`, { credentials: 'same-origin' });

    if (!response.ok) {
      return [];
    }

    const body = (await response.json()) as { revisions?: PlanRevisionPayload[] };

    return body.revisions ?? [];
  } catch {
    return [];
  }
}

/**
 * The current plan revision of a workspace, with its revision number.
 */
export async function fetchCurrentPlanRevision(workspaceId: string): Promise<PlanRevisionPayload | null> {
  try {
    const response = await fetch(`/api/plans?workspaceId=${encodeURIComponent(workspaceId || 'default')}`, {
      credentials: 'same-origin',
    });

    if (!response.ok) {
      return null;
    }

    const body = (await response.json()) as { revision?: PlanRevisionPayload | null };

    return body.revision ?? null;
  } catch {
    return null;
  }
}

/**
 * Phase 15 — section-scoped comments.
 *
 * `revisePlanSection` asks the server to rewrite **one** section and returns a
 * preview; nothing is stored. `commitPlanSection` sends the exact section text
 * back and the server re-derives the merge and stores a new revision. A preview
 * against a revision that is no longer current fails with `plan_revision_stale`
 * instead of rewriting a document the user is not looking at.
 */

export interface PlanSectionPreview {
  id: string;
  heading: string;
  level: number;
  previousText: string;
  revisedText: string;
}

export interface PlanSectionReviseResult {
  ok: boolean;
  code?: string;
  error?: string;
  planId?: string;
  baseRevision?: number;
  section?: PlanSectionPreview;
  mergedMarkdown?: string;
  untouchedSectionIds?: string[];
}

async function postSectionRevision(body: Record<string, unknown>): Promise<PlanSectionReviseResult> {
  try {
    const response = await fetch('/api/plan/section', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
      ok?: boolean;
      code?: string;
      error?: string;
    };

    if (!response.ok || payload.ok === false) {
      return {
        ok: false,
        code: payload.code ?? (response.status === 409 ? 'plan_revision_stale' : 'section_revision_failed'),
        error: payload.error || 'بازنویسی این بخش ناموفق بود.',
      };
    }

    return payload as PlanSectionReviseResult;
  } catch (error) {
    return {
      ok: false,
      code: 'section_revision_unreachable',
      error: error instanceof Error ? error.message : 'ارتباط با سرور پلن ناموفق بود.',
    };
  }
}

export function revisePlanSection(input: {
  workspaceId: string;
  planId: string;
  baseRevision: number;
  sectionId: string;
  comment: string;
  selectedText?: string;
  provider?: string;
  model?: string;
}): Promise<PlanSectionReviseResult> {
  return postSectionRevision({
    mode: 'revise',
    workspaceId: input.workspaceId,
    planId: input.planId,
    baseRevision: input.baseRevision,
    sectionId: input.sectionId,
    comment: input.comment,
    selectedText: input.selectedText || undefined,
    provider: input.provider,
    model: input.model,
  });
}

export function commitPlanSection(input: {
  workspaceId: string;
  planId: string;
  baseRevision: number;
  sectionId: string;
  revisedSection: string;
  provider?: string;
  model?: string;
}): Promise<PlanSectionReviseResult & { plan?: StructuredPlan }> {
  return postSectionRevision({
    mode: 'commit',
    workspaceId: input.workspaceId,
    planId: input.planId,
    baseRevision: input.baseRevision,
    sectionId: input.sectionId,
    revisedSection: input.revisedSection,
    provider: input.provider,
    model: input.model,
  }) as Promise<PlanSectionReviseResult & { plan?: StructuredPlan }>;
}

export { writeCache as writePlanCache, readCache as readPlanCache };
