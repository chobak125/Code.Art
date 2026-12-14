import type { ActivityTimelineEntry, ActivityTimelineState } from './activityTimeline';

const TIMELINE_ENDPOINT = '/api/execution/timeline';

interface ServerTimelineResponse {
  timeline?: {
    runId: string;
    messageId: string;
    engine: string;
    workspaceId: string;
    entries: ActivityTimelineEntry[];
    updatedAt: string;
  };
  timelines?: Array<{
    runId: string;
    messageId: string;
    engine: string;
    workspaceId: string;
    entries: ActivityTimelineEntry[];
    updatedAt: string;
  }>;
  error?: boolean;
}

function isServerPersistenceAvailable(): boolean {
  return typeof window !== 'undefined' && window.location.protocol.startsWith('http');
}

/**
 * Persists the canonical activity timeline on the server so it survives a
 * refresh, a login on another device, or a reconnect.
 */
export async function persistTimelineOnServer(input: {
  runId: string;
  messageId: string;
  engine: string;
  workspaceId: string;
  entries: ActivityTimelineEntry[];
}): Promise<boolean> {
  if (!isServerPersistenceAvailable() || input.entries.length === 0) {
    return false;
  }

  try {
    const response = await fetch(TIMELINE_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        runId: input.runId,
        messageId: input.messageId,
        engine: input.engine,
        workspaceId: input.workspaceId,
        entries: input.entries.map((entry) => ({ ...entry, screenshotDataUrl: undefined })),
      }),
    });

    return response.ok;
  } catch {
    return false;
  }
}

/** Restores the canonical activity timeline for a run from the server. */
export async function fetchTimelineFromServer(runId: string): Promise<ActivityTimelineState | null> {
  if (!isServerPersistenceAvailable() || !runId) {
    return null;
  }

  try {
    const response = await fetch(`${TIMELINE_ENDPOINT}?runId=${encodeURIComponent(runId)}`, {
      credentials: 'same-origin',
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as ServerTimelineResponse;

    if (!data.timeline || !Array.isArray(data.timeline.entries)) {
      return null;
    }

    const entries = data.timeline.entries;
    const startedAt = entries.reduce((min, entry) => Math.min(min, entry.startedAt ?? 0), Number.MAX_SAFE_INTEGER);

    return {
      turnStartedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null,
      turnFinishedAt: entries.reduce((max, entry) => Math.max(max, entry.completedAt ?? 0), 0) || null,
      entries,
    };
  } catch {
    return null;
  }
}
