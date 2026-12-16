import { randomUUID } from 'node:crypto';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import {
  computeConversationDedupeKey,
  mapExecutionStatusToConversationStatus,
  type ConversationRunAction,
  type ConversationRunCheckpoint,
  type ConversationRunStatus,
} from '~/lib/orchestrator/conversation-revision-contract';

/**
 * Phase 10 — the durable registry of conversation runs.
 *
 * The rules this module enforces:
 *
 * 1. **Every action creates a new run.** Nothing is overwritten: the parent run
 *    stays readable and the new run points back at it through `parentRunId`.
 * 2. **The scope is owner + workspace.** Every statement filters on both, so a
 *    foreign run id resolves to `null` instead of to a row the caller must
 *    remember not to touch.
 * 3. **A repeated action does not repeat its side effects.** The `dedupe_key`
 *    is unique per scope, and a second request with the same key returns the
 *    existing run instead of creating a new one. This is what keeps a
 *    double-clicked "retry" from writing the same file or mutating the same
 *    database row twice.
 */

export interface ConversationRunRecord {
  id: string;
  ownerKey: string;
  workspaceId: string;
  runId: string;
  parentRunId?: string;
  rootRunId: string;
  revision: number;
  action: ConversationRunAction;
  sourceMessageId?: string;
  dedupeKey: string;
  status: ConversationRunStatus;
  prompt: string;
  model?: string;
  provider?: string;
  mode?: 'build' | 'discuss';
  filesRevision?: string;
  checkpoint?: ConversationRunCheckpoint;
  createdAt: string;
  updatedAt: string;
}

export class ConversationRunError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'ConversationRunError';
    this.code = code;
    this.status = status;
  }
}

interface ConversationRunRow {
  id: string;
  owner_key: string;
  workspace_id: string;
  run_id: string;
  parent_run_id: string | null;
  root_run_id: string;
  revision: number;
  action: ConversationRunAction;
  source_message_id: string | null;
  dedupe_key: string;
  status: ConversationRunStatus;
  prompt: string;
  model: string | null;
  provider: string | null;
  mode: 'build' | 'discuss' | null;
  files_revision: string | null;
  checkpoint_json: ConversationRunCheckpoint | null;
  created_at: string | Date;
  updated_at: string | Date;
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function rowToRecord(row: ConversationRunRow): ConversationRunRecord {
  return {
    id: row.id,
    ownerKey: row.owner_key,
    workspaceId: row.workspace_id,
    runId: row.run_id,
    ...(row.parent_run_id ? { parentRunId: row.parent_run_id } : {}),
    rootRunId: row.root_run_id,
    revision: Number(row.revision),
    action: row.action,
    ...(row.source_message_id ? { sourceMessageId: row.source_message_id } : {}),
    dedupeKey: row.dedupe_key,
    status: row.status,
    prompt: row.prompt,
    ...(row.model ? { model: row.model } : {}),
    ...(row.provider ? { provider: row.provider } : {}),
    ...(row.mode ? { mode: row.mode } : {}),
    ...(row.files_revision ? { filesRevision: row.files_revision } : {}),
    ...(row.checkpoint_json ? { checkpoint: row.checkpoint_json } : {}),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/**
 * Registers a new conversation run.
 *
 * The insert is idempotent on the dedupe key: when the same action is submitted
 * twice for the same source message, the existing run is returned and
 * `created` is `false`, so the caller must not execute its side effects again.
 */
export async function registerConversationRun(input: {
  ownerKey: string;
  workspaceId: string;
  runId: string;
  parentRunId?: string;
  rootRunId: string;
  revision: number;
  action: ConversationRunAction;
  sourceMessageId?: string;
  prompt: string;
  model?: string;
  provider?: string;
  mode?: 'build' | 'discuss';
  filesRevision?: string;
  checkpoint?: ConversationRunCheckpoint;
  env?: RuntimeEnv;
}): Promise<{ record: ConversationRunRecord; created: boolean }> {
  const db = await ensureDatabaseReady(input.env);

  const dedupeKey = computeConversationDedupeKey({
    action: input.action,
    sourceMessageId: input.sourceMessageId,
    parentRunId: input.parentRunId,
    revision: input.revision,
  });

  const existing = await db.query<ConversationRunRow>(
    `SELECT * FROM conversation_runs
       WHERE owner_key = $1 AND workspace_id = $2 AND dedupe_key = $3
       LIMIT 1`,
    [input.ownerKey, input.workspaceId, dedupeKey],
  );

  if (existing.rows[0]) {
    return { record: rowToRecord(existing.rows[0]), created: false };
  }

  /*
   * A second click on "retry" while the first attempt is still running must not
   * start a second execution: the side effects would be applied twice. An
   * action whose previous run is still non-terminal therefore resolves to that
   * run instead of creating a new one.
   */
  if (input.sourceMessageId) {
    const inFlight = await db.query<ConversationRunRow>(
      `SELECT * FROM conversation_runs
         WHERE owner_key = $1 AND workspace_id = $2
           AND action = $3 AND source_message_id = $4
           AND status IN ('queued', 'running')
         ORDER BY created_at DESC
         LIMIT 1`,
      [input.ownerKey, input.workspaceId, input.action, input.sourceMessageId],
    );

    if (inFlight.rows[0]) {
      return { record: rowToRecord(inFlight.rows[0]), created: false };
    }
  }

  const result = await db.query<ConversationRunRow>(
    `INSERT INTO conversation_runs (
       id, owner_key, workspace_id, run_id, parent_run_id, root_run_id, revision,
       action, source_message_id, dedupe_key, status, prompt, model, provider, mode,
       files_revision, checkpoint_json
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'queued', $11, $12, $13, $14, $15, $16::jsonb)
     ON CONFLICT (owner_key, workspace_id, dedupe_key) DO NOTHING
     RETURNING *`,
    [
      randomUUID(),
      input.ownerKey,
      input.workspaceId,
      input.runId,
      input.parentRunId ?? null,
      input.rootRunId,
      Math.max(1, Math.trunc(input.revision)),
      input.action,
      input.sourceMessageId ?? null,
      dedupeKey,
      input.prompt,
      input.model ?? null,
      input.provider ?? null,
      input.mode ?? null,
      input.filesRevision ?? null,
      input.checkpoint ? JSON.stringify(input.checkpoint) : null,
    ],
  );

  const row = result.rows[0];

  if (!row) {
    /*
     * Another request won the race on the unique dedupe key. The winner's run
     * is the authoritative one, so the caller must reuse it instead of
     * executing the side effects a second time.
     */
    const winner = await db.query<ConversationRunRow>(
      `SELECT * FROM conversation_runs
       WHERE owner_key = $1 AND workspace_id = $2 AND dedupe_key = $3
       LIMIT 1`,
      [input.ownerKey, input.workspaceId, dedupeKey],
    );

    if (!winner.rows[0]) {
      throw new ConversationRunError('conversation_run_conflict', 'ثبت اجرای گفتگو ناموفق بود.', 409);
    }

    return { record: rowToRecord(winner.rows[0]), created: false };
  }

  return { record: rowToRecord(row), created: true };
}

export async function getConversationRun(input: {
  ownerKey: string;
  workspaceId: string;
  runId: string;
  env?: RuntimeEnv;
}): Promise<ConversationRunRecord | null> {
  const db = await ensureDatabaseReady(input.env);

  const result = await db.query<ConversationRunRow>(
    `SELECT * FROM conversation_runs
     WHERE owner_key = $1 AND workspace_id = $2 AND run_id = $3
     LIMIT 1`,
    [input.ownerKey, input.workspaceId, input.runId],
  );

  const row = result.rows[0];

  return row ? rowToRecord(row) : null;
}

/**
 * The runs of a branch, newest first.
 *
 * The branch is identified by its root run, so an edit chain stays legible
 * even after several regenerations.
 */
export async function listConversationRuns(input: {
  ownerKey: string;
  workspaceId: string;
  rootRunId?: string;
  limit?: number;
  env?: RuntimeEnv;
}): Promise<ConversationRunRecord[]> {
  const db = await ensureDatabaseReady(input.env);
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200));

  const result = input.rootRunId
    ? await db.query<ConversationRunRow>(
        `SELECT * FROM conversation_runs
         WHERE owner_key = $1 AND workspace_id = $2 AND root_run_id = $3
         ORDER BY revision DESC LIMIT $4`,
        [input.ownerKey, input.workspaceId, input.rootRunId, limit],
      )
    : await db.query<ConversationRunRow>(
        `SELECT * FROM conversation_runs
         WHERE owner_key = $1 AND workspace_id = $2
         ORDER BY updated_at DESC LIMIT $3`,
        [input.ownerKey, input.workspaceId, limit],
      );

  return result.rows.map(rowToRecord);
}

/**
 * Updates the terminal status of a conversation run.
 *
 * The scope is part of the statement, so a foreign run is never touched.
 */
export async function updateConversationRunStatus(input: {
  ownerKey: string;
  workspaceId: string;
  runId: string;
  status: ConversationRunStatus;
  env?: RuntimeEnv;
}): Promise<ConversationRunRecord | null> {
  const db = await ensureDatabaseReady(input.env);

  const result = await db.query<ConversationRunRow>(
    `UPDATE conversation_runs
     SET status = $4, updated_at = NOW()
     WHERE owner_key = $1 AND workspace_id = $2 AND run_id = $3
     RETURNING *`,
    [input.ownerKey, input.workspaceId, input.runId, input.status],
  );

  const row = result.rows[0];

  return row ? rowToRecord(row) : null;
}

/**
 * The next revision number of a branch.
 */
export async function nextConversationRunRevision(input: {
  ownerKey: string;
  workspaceId: string;
  rootRunId: string;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<number> {
  const db = input.db ?? (await ensureDatabaseReady(input.env));

  const result = await db.query<{ max_revision: string | null }>(
    `SELECT MAX(revision)::text AS max_revision
     FROM conversation_runs
     WHERE owner_key = $1 AND workspace_id = $2 AND root_run_id = $3`,
    [input.ownerKey, input.workspaceId, input.rootRunId],
  );

  const max = Number(result.rows[0]?.max_revision ?? 0);

  return (Number.isFinite(max) ? max : 0) + 1;
}

export { mapExecutionStatusToConversationStatus };
