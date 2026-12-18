import { randomUUID } from 'node:crypto';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';

/**
 * Phase 9 — durable, versioned plan persistence.
 *
 * The rules this module enforces:
 *
 * 1. **Every plan belongs to exactly one owner and one workspace.** The scope
 *    is part of every query, so a plan id belonging to another owner resolves
 *    to `null` instead of to a row the caller must remember not to read.
 * 2. **An edit never overwrites.** Saving a plan creates a new revision; the
 *    previous revision stays readable through {@link listPlanRevisions}.
 * 3. **Approval is pinned to a revision.** {@link approvePlanRevision} marks
 *    one exact revision as approved. An approval request for a stale revision
 *    fails closed with `plan_revision_stale`, so an old plan can never be
 *    executed by accident.
 * 4. **The local cache is not the source of truth.** The browser keeps a
 *    cache, but the server record is what survives a refresh, a logout/login,
 *    a device change and a reconnect.
 */

export type PlanRevisionStatus = 'draft' | 'approved' | 'superseded';

export interface PlanRevisionRecord {
  id: string;
  ownerKey: string;
  workspaceId: string;
  planId: string;
  revision: number;
  title: string;
  markdown: string;
  originalPrompt: string;
  status: PlanRevisionStatus;
  createdAt: string;
  updatedAt: string;
}

export class PlanRepoError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'PlanRepoError';
    this.code = code;
    this.status = status;
  }
}

interface PlanRevisionRow {
  id: string;
  owner_key: string;
  workspace_id: string;
  plan_id: string;
  revision: number;
  title: string;
  markdown: string;
  original_prompt: string;
  status: PlanRevisionStatus;
  created_at: string | Date;
  updated_at: string | Date;
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function rowToRecord(row: PlanRevisionRow): PlanRevisionRecord {
  return {
    id: row.id,
    ownerKey: row.owner_key,
    workspaceId: row.workspace_id,
    planId: row.plan_id,
    revision: Number(row.revision),
    title: row.title,
    markdown: row.markdown,
    originalPrompt: row.original_prompt,
    status: row.status,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function toPlan(record: PlanRevisionRecord): StructuredPlan {
  return {
    id: record.planId,
    title: record.title,
    markdown: record.markdown,
    originalPrompt: record.originalPrompt,
    version: record.revision,
  };
}

async function nextRevision(tx: DbExecutor, ownerKey: string, workspaceId: string, planId: string): Promise<number> {
  const result = await tx.query<{ max_revision: string | null }>(
    `SELECT MAX(revision)::text AS max_revision
     FROM plan_revisions
     WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3`,
    [ownerKey, workspaceId, planId],
  );

  const max = Number(result.rows[0]?.max_revision ?? 0);

  return (Number.isFinite(max) ? max : 0) + 1;
}

/**
 * Saves a plan as a **new revision**.
 *
 * The previous revision is marked `superseded` so the history stays legible,
 * but nothing is deleted: an approval of an old revision can still be
 * detected and rejected.
 */
export async function savePlanRevision(input: {
  ownerKey: string;
  workspaceId: string;
  planId?: string;
  title: string;
  markdown: string;
  originalPrompt: string;
  status?: PlanRevisionStatus;
  env?: RuntimeEnv;
}): Promise<PlanRevisionRecord> {
  const db = await ensureDatabaseReady(input.env);
  const planId = input.planId?.trim() || `plan-${randomUUID()}`;

  return db.withTransaction(async (tx) => {
    const revision = await nextRevision(tx, input.ownerKey, input.workspaceId, planId);

    await tx.query(
      `UPDATE plan_revisions
       SET status = 'superseded', updated_at = NOW()
       WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3 AND status = 'draft'`,
      [input.ownerKey, input.workspaceId, planId],
    );

    const result = await tx.query<PlanRevisionRow>(
      `INSERT INTO plan_revisions (
         id, owner_key, workspace_id, plan_id, revision, title, markdown, original_prompt, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        randomUUID(),
        input.ownerKey,
        input.workspaceId,
        planId,
        revision,
        input.title,
        input.markdown,
        input.originalPrompt,
        input.status ?? 'draft',
      ],
    );

    return rowToRecord(result.rows[0]);
  });
}

/**
 * The current (latest) revision of the plan of a workspace.
 */
export async function getCurrentPlanRevision(input: {
  ownerKey: string;
  workspaceId: string;
  planId?: string;
  env?: RuntimeEnv;
}): Promise<PlanRevisionRecord | null> {
  const db = await ensureDatabaseReady(input.env);

  const result = input.planId
    ? await db.query<PlanRevisionRow>(
        `SELECT * FROM plan_revisions
         WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3
         ORDER BY revision DESC LIMIT 1`,
        [input.ownerKey, input.workspaceId, input.planId],
      )
    : await db.query<PlanRevisionRow>(
        `SELECT * FROM plan_revisions
         WHERE owner_key = $1 AND workspace_id = $2
         ORDER BY updated_at DESC, revision DESC LIMIT 1`,
        [input.ownerKey, input.workspaceId],
      );

  const row = result.rows[0];

  return row ? rowToRecord(row) : null;
}

export async function getPlanRevision(input: {
  ownerKey: string;
  workspaceId: string;
  planId: string;
  revision: number;
  env?: RuntimeEnv;
}): Promise<PlanRevisionRecord | null> {
  const db = await ensureDatabaseReady(input.env);

  const result = await db.query<PlanRevisionRow>(
    `SELECT * FROM plan_revisions
     WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3 AND revision = $4
     LIMIT 1`,
    [input.ownerKey, input.workspaceId, input.planId, input.revision],
  );

  const row = result.rows[0];

  return row ? rowToRecord(row) : null;
}

export async function listPlanRevisions(input: {
  ownerKey: string;
  workspaceId: string;
  planId?: string;
  limit?: number;
  env?: RuntimeEnv;
}): Promise<PlanRevisionRecord[]> {
  const db = await ensureDatabaseReady(input.env);
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200));

  const result = input.planId
    ? await db.query<PlanRevisionRow>(
        `SELECT * FROM plan_revisions
         WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3
         ORDER BY revision DESC LIMIT $4`,
        [input.ownerKey, input.workspaceId, input.planId, limit],
      )
    : await db.query<PlanRevisionRow>(
        `SELECT * FROM plan_revisions
         WHERE owner_key = $1 AND workspace_id = $2
         ORDER BY revision DESC LIMIT $3`,
        [input.ownerKey, input.workspaceId, limit],
      );

  return result.rows.map(rowToRecord);
}

/**
 * Approves **exactly** the given revision.
 *
 * A request for a revision that is not the current one fails closed: an old
 * plan must not be executable after the user already changed it.
 */
export async function approvePlanRevision(input: {
  ownerKey: string;
  workspaceId: string;
  planId: string;
  revision: number;
  env?: RuntimeEnv;
}): Promise<PlanRevisionRecord> {
  const db = await ensureDatabaseReady(input.env);

  return db.withTransaction(async (tx) => {
    const current = await tx.query<PlanRevisionRow>(
      `SELECT * FROM plan_revisions
       WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3
       ORDER BY revision DESC LIMIT 1`,
      [input.ownerKey, input.workspaceId, input.planId],
    );

    const latest = current.rows[0];

    if (!latest) {
      throw new PlanRepoError('plan_not_found', 'پلن موردنظر یافت نشد.', 404);
    }

    if (Number(latest.revision) !== input.revision) {
      throw new PlanRepoError(
        'plan_revision_stale',
        'این نسخه از پلن دیگر معتبر نیست؛ لطفاً آخرین نسخه را بررسی و دوباره تأیید کنید.',
        409,
      );
    }

    const result = await tx.query<PlanRevisionRow>(
      `UPDATE plan_revisions
       SET status = 'approved', updated_at = NOW()
       WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3 AND revision = $4
       RETURNING *`,
      [input.ownerKey, input.workspaceId, input.planId, input.revision],
    );

    const row = result.rows[0];

    if (!row) {
      throw new PlanRepoError('plan_revision_stale', 'این نسخه از پلن دیگر معتبر نیست.', 409);
    }

    return rowToRecord(row);
  });
}

/**
 * The approved revision of a plan, or `null` when nothing is approved.
 */
export async function getApprovedPlanRevision(input: {
  ownerKey: string;
  workspaceId: string;
  planId: string;
  env?: RuntimeEnv;
}): Promise<PlanRevisionRecord | null> {
  const db = await ensureDatabaseReady(input.env);

  const result = await db.query<PlanRevisionRow>(
    `SELECT * FROM plan_revisions
     WHERE owner_key = $1 AND workspace_id = $2 AND plan_id = $3 AND status = 'approved'
     ORDER BY revision DESC LIMIT 1`,
    [input.ownerKey, input.workspaceId, input.planId],
  );

  const row = result.rows[0];

  return row ? rowToRecord(row) : null;
}

export function toStructuredPlan(record: PlanRevisionRecord): StructuredPlan {
  return toPlan(record);
}
