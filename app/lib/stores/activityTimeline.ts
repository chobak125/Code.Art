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

export const activityTimelineStore = atom<ActivityTimelineState>({
  turnStartedAt: null,
  turnFinishedAt: null,
  entries: [],
});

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
