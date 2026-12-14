import { atom } from 'nanostores';

export type ActivityEntryKind = 'thought' | 'narration' | 'read' | 'command' | 'edit' | 'screenshot' | 'audit';

export interface ActivityTimelineEntry {
  id: string;
  kind: ActivityEntryKind;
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
  screenshotDataUrl?: string;
  screenshotLabel?: string;
  viewport?: 'desktop' | 'mobile';
}

export interface ActivityTimelineState {
  turnStartedAt: number | null;
  turnFinishedAt: number | null;
  entries: ActivityTimelineEntry[];
}

const TIMELINE_STORAGE_KEY = 'codeart_activity_timeline_v1';
const TIMELINE_HISTORY_KEY = 'codeart_activity_timeline_history_v1';
const MAX_SAVED_TIMELINES = 15;

const timelineHistoryMap = new Map<string, ActivityTimelineState>();

function hydrateTimelineHistory(): void {
  if (typeof window === 'undefined' || timelineHistoryMap.size > 0) {
    return;
  }

  try {
    const raw = window.sessionStorage.getItem(TIMELINE_HISTORY_KEY);

    if (!raw) {
      return;
    }

    const parsed = JSON.parse(raw) as Record<string, ActivityTimelineState>;

    if (parsed && typeof parsed === 'object') {
      for (const [id, st] of Object.entries(parsed)) {
        if (st && Array.isArray(st.entries)) {
          timelineHistoryMap.set(id, st);
        }
      }
    }
  } catch {
    /* ignore */
  }
}

export function saveTimelineForMessage(messageId: string): void {
  if (!messageId) {
    return;
  }

  const cur = activityTimelineStore.get();

  if (cur.entries.length === 0) {
    return;
  }

  hydrateTimelineHistory();
  timelineHistoryMap.set(messageId, {
    turnStartedAt: cur.turnStartedAt,
    turnFinishedAt: cur.turnFinishedAt ?? Date.now(),
    entries: cur.entries.slice(-40),
  });

  while (timelineHistoryMap.size > MAX_SAVED_TIMELINES) {
    const oldestKey = timelineHistoryMap.keys().next().value;

    if (!oldestKey) {
      break;
    }

    timelineHistoryMap.delete(oldestKey);
  }

  if (typeof window !== 'undefined') {
    try {
      const serializable: Record<string, ActivityTimelineState> = {};

      for (const [id, st] of timelineHistoryMap.entries()) {
        serializable[id] = {
          ...st,
          entries: st.entries.map((e) => ({ ...e, screenshotDataUrl: undefined })),
        };
      }

      window.sessionStorage.setItem(TIMELINE_HISTORY_KEY, JSON.stringify(serializable));
    } catch {
      /* ignore quota */
    }
  }
}

export function hasTimelineForMessage(messageId: string): boolean {
  if (!messageId) {
    return false;
  }

  hydrateTimelineHistory();

  return timelineHistoryMap.has(messageId);
}

export function openTimelineForMessage(messageId: string): boolean {
  hydrateTimelineHistory();

  const saved = timelineHistoryMap.get(messageId);

  if (!saved) {
    return false;
  }

  activityTimelineStore.set(saved);

  return true;
}

/**
 * Saves the current timeline locally and mirrors it to the owner-scoped server
 * journal so it survives a refresh, a login on another device, or a reconnect.
 */
export function saveTimelineForMessageOnServer(input: {
  messageId: string;
  runId: string;
  engine: string;
  workspaceId: string;
}): void {
  saveTimelineForMessage(input.messageId);

  const cur = activityTimelineStore.get();

  if (cur.entries.length === 0) {
    return;
  }

  void import('./activityTimelinePersistence').then(({ persistTimelineOnServer }) =>
    persistTimelineOnServer({
      runId: input.runId,
      messageId: input.messageId,
      engine: input.engine,
      workspaceId: input.workspaceId,
      entries: cur.entries,
    }),
  );
}

function loadInitialTimelineState(): ActivityTimelineState {
  if (typeof window === 'undefined') {
    return { turnStartedAt: null, turnFinishedAt: null, entries: [] };
  }

  try {
    const raw = window.sessionStorage.getItem(TIMELINE_STORAGE_KEY);

    if (!raw) {
      return { turnStartedAt: null, turnFinishedAt: null, entries: [] };
    }

    const parsed = JSON.parse(raw) as ActivityTimelineState;

    if (parsed && Array.isArray(parsed.entries)) {
      // Never resume a stale ticking clock across a full page reload/crash
      const lastCompleted = parsed.entries.reduce(
        (max, e) => Math.max(max, e.completedAt ?? e.startedAt ?? 0),
        parsed.turnStartedAt ?? 0,
      );

      return {
        ...parsed,
        turnFinishedAt:
          parsed.turnStartedAt && !parsed.turnFinishedAt
            ? Math.max(parsed.turnStartedAt + 1000, lastCompleted)
            : parsed.turnFinishedAt,
      };
    }
  } catch {
    /* ignore storage errors */
  }

  return { turnStartedAt: null, turnFinishedAt: null, entries: [] };
}

function persistTimelineState(state: ActivityTimelineState): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    // Strip large base64 screenshots if storage is tight; keep last 40 entries
    const compact: ActivityTimelineState = {
      turnStartedAt: state.turnStartedAt,
      turnFinishedAt: state.turnFinishedAt,
      entries: state.entries.slice(-40),
    };
    window.sessionStorage.setItem(TIMELINE_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    try {
      const lite: ActivityTimelineState = {
        ...state,
        entries: state.entries.slice(-30).map((e) => ({ ...e, screenshotDataUrl: undefined })),
      };
      window.sessionStorage.setItem(TIMELINE_STORAGE_KEY, JSON.stringify(lite));
    } catch {
      /* ignore */
    }
  }
}

export const activityTimelineStore = atom<ActivityTimelineState>(loadInitialTimelineState());

activityTimelineStore.subscribe((next) => {
  persistTimelineState(next);
});

export function recordFileEditActivity(
  filePath: string,
  previousContent: string | undefined,
  nextContent: string,
): void {
  if (!isActivityTimelineTurnActive()) {
    return;
  }

  const prevLines = previousContent ? previousContent.split(/\r?\n/) : [];
  const nextLines = nextContent.split(/\r?\n/);

  const prevCounts = new Map<string, number>();

  for (const l of prevLines) {
    prevCounts.set(l, (prevCounts.get(l) ?? 0) + 1);
  }

  const added: string[] = [];

  for (const l of nextLines) {
    const c = prevCounts.get(l) ?? 0;

    if (c > 0) {
      prevCounts.set(l, c - 1);
    } else {
      added.push(l);
    }
  }

  const removed: string[] = [];

  for (const [line, count] of prevCounts.entries()) {
    for (let i = 0; i < count; i++) {
      removed.push(line);
    }
  }

  if (added.length === 0 && removed.length === 0) {
    return;
  }

  const diffPreview = [...removed.slice(0, 12).map((l) => `- ${l}`), ...added.slice(0, 16).map((l) => `+ ${l}`)].join(
    '\n',
  );

  const cleanPath = filePath.replace(/^\/home\/project\//, '');
  upsertActivityEntry({
    id: `edit-${cleanPath}`,
    kind: 'edit',
    status: 'complete',
    title: previousContent === undefined ? `ایجاد ${cleanPath}` : `ویرایش ${cleanPath}`,
    filePath: cleanPath,
    addedLines: added.length,
    removedLines: removed.length,
    diffPreview,
  });
}

export function isActivityTimelineTurnActive(): boolean {
  const cur = activityTimelineStore.get();
  return cur.turnStartedAt !== null && cur.turnFinishedAt === null;
}

export function startActivityTimelineTurn(): void {
  activityTimelineStore.set({
    turnStartedAt: Date.now(),
    turnFinishedAt: null,
    entries: [],
  });
}

export function finishActivityTimelineTurn(): void {
  const cur = activityTimelineStore.get();
  const now = Date.now();

  activityTimelineStore.set({
    ...cur,
    turnFinishedAt: now,
    entries: cur.entries.map((entry) =>
      entry.status === 'in-progress'
        ? {
            ...entry,
            status: 'complete',
            completedAt: now,
            durationSec: Math.max(1, Math.round((now - entry.startedAt) / 1000)),
          }
        : entry,
    ),
  });
}

export function upsertActivityEntry(partial: Omit<ActivityTimelineEntry, 'startedAt'> & { startedAt?: number }): void {
  const cur = activityTimelineStore.get();
  const now = Date.now();
  const existingIdx = cur.entries.findIndex((e) => e.id === partial.id);

  if (existingIdx >= 0) {
    const prev = cur.entries[existingIdx];
    const completedAt = partial.status === 'complete' ? (prev.completedAt ?? now) : prev.completedAt;

    const durationSec =
      partial.durationSec ??
      (completedAt ? Math.max(1, Math.round((completedAt - prev.startedAt) / 1000)) : prev.durationSec);

    const updated: ActivityTimelineEntry = {
      ...prev,
      ...partial,
      startedAt: prev.startedAt,
      completedAt,
      durationSec,
    };

    const nextEntries = cur.entries.map((e, i) => (i === existingIdx ? updated : e));
    activityTimelineStore.set({
      turnStartedAt: cur.turnStartedAt ?? now,
      turnFinishedAt: cur.turnFinishedAt,
      entries: nextEntries,
    });

    return;
  }

  const startedAt = partial.startedAt ?? now;
  const completedAt = partial.status === 'complete' ? now : undefined;

  const entry: ActivityTimelineEntry = {
    ...partial,
    startedAt,
    completedAt,
    durationSec:
      partial.durationSec ?? (completedAt ? Math.max(1, Math.round((completedAt - startedAt) / 1000)) : undefined),
  };

  activityTimelineStore.set({
    turnStartedAt: cur.turnStartedAt ?? now,
    turnFinishedAt: cur.turnFinishedAt,
    entries: [...cur.entries, entry],
  });
}

export function formatElapsedDurationFa(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;

  if (mins === 0) {
    return `${secs.toLocaleString('fa-IR')} ثانیه`;
  }

  return `${mins.toLocaleString('fa-IR')} دقیقه و ${secs.toLocaleString('fa-IR')} ثانیه`;
}
