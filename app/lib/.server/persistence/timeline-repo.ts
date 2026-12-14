import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';

export interface CanonicalTimelineEntry {
  id: string;
  kind: string;
  status: 'in-progress' | 'complete';
  startedAt: number;
  completedAt?: number;
  durationSec?: number;
  title: string;
  detail?: string;
  filePath?: string;
  command?: string;
  addedLines?: number;
  removedLines?: number;
  diffPreview?: string;
}

export interface CanonicalTimelineRecord {
  runId: string;
  messageId: string;
  engine: string;
  workspaceId: string;
  entries: CanonicalTimelineEntry[];
  updatedAt: string;
}

interface TimelineRow {
  run_id: string;
  message_id: string;
  engine: string;
  workspace_id: string;
  entries_json: CanonicalTimelineEntry[];
  updated_at: Date | string;
}

export class TimelineRepoError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'TimelineRepoError';
    this.status = status;
  }
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Persists the canonical reasoning/activity timeline for a run.
 * The row is owner-scoped, so one account can never read or overwrite another
 * account's timeline.
 */
export async function saveUserExecutionTimeline(
  userId: string,
  record: Omit<CanonicalTimelineRecord, 'updatedAt'>,
  env?: RuntimeEnv,
): Promise<void> {
  const db = await ensureDatabaseReady(env);

  await db.query(
    `INSERT INTO execution_timelines (run_id, user_id, message_id, engine, workspace_id, entries_json, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())
     ON CONFLICT (run_id, user_id) DO UPDATE
     SET message_id = EXCLUDED.message_id,
         engine = EXCLUDED.engine,
         workspace_id = EXCLUDED.workspace_id,
         entries_json = EXCLUDED.entries_json,
         updated_at = NOW()`,
    [record.runId, userId, record.messageId, record.engine, record.workspaceId, JSON.stringify(record.entries)],
  );
}

export async function getUserExecutionTimeline(
  userId: string,
  runId: string,
  env?: RuntimeEnv,
): Promise<CanonicalTimelineRecord | null> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<TimelineRow>(
    `SELECT run_id, message_id, engine, workspace_id, entries_json, updated_at
     FROM execution_timelines
     WHERE run_id = $1 AND user_id = $2
     LIMIT 1`,
    [runId, userId],
  );

  const row = result.rows[0];

  if (!row) {
    return null;
  }

  return {
    runId: row.run_id,
    messageId: row.message_id,
    engine: row.engine,
    workspaceId: row.workspace_id,
    entries: Array.isArray(row.entries_json) ? row.entries_json : [],
    updatedAt: toIso(row.updated_at),
  };
}

export async function listUserExecutionTimelines(
  userId: string,
  limit = 20,
  env?: RuntimeEnv,
): Promise<CanonicalTimelineRecord[]> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<TimelineRow>(
    `SELECT run_id, message_id, engine, workspace_id, entries_json, updated_at
     FROM execution_timelines
     WHERE user_id = $1
     ORDER BY updated_at DESC
     LIMIT $2`,
    [userId, Math.max(1, Math.min(limit, 100))],
  );

  return result.rows.map((row) => ({
    runId: row.run_id,
    messageId: row.message_id,
    engine: row.engine,
    workspaceId: row.workspace_id,
    entries: Array.isArray(row.entries_json) ? row.entries_json : [],
    updatedAt: toIso(row.updated_at),
  }));
}
