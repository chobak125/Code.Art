import { atom, computed } from 'nanostores';
import {
  canonicalActivityToProgressAnnotations,
  canonicalEventToActivityItem,
  type CanonicalActivityItem,
} from '~/lib/common/canonical-activity';
import type { ExecutionEvent } from '~/lib/orchestrator/execution-product-contract';
import type { ProgressAnnotation } from '~/types/context';

/**
 * Single shared store for the canonical reasoning/activity timeline.
 * Every transport (API, Web Codex, Desktop Codex) writes into this store and
 * the renderer reads from it, so there is exactly one rendering pipeline.
 */
export const canonicalActivityStore = atom<CanonicalActivityItem[]>([]);

export const canonicalActivityHasPending = computed(canonicalActivityStore, (items) =>
  items.some((item) => item.status === 'in-progress'),
);

export const canonicalActivityPendingCount = computed(
  canonicalActivityStore,
  (items) => items.filter((item) => item.status === 'in-progress').length,
);

export const canonicalActivityAnnotations = computed(canonicalActivityStore, (items) =>
  canonicalActivityToProgressAnnotations({
    items,
    pendingCount: items.filter((item) => item.status === 'in-progress').length,
    hasPending: items.some((item) => item.status === 'in-progress'),
  }),
);

export function resetCanonicalActivity(): void {
  canonicalActivityStore.set([]);
}

function upsertItem(item: CanonicalActivityItem): void {
  const current = canonicalActivityStore.get();
  const existingIndex = current.findIndex((entry) => entry.id === item.id);

  if (existingIndex >= 0) {
    const existing = current[existingIndex];

    // A completed step never regresses back to in-progress.
    if (existing.status === 'complete' && item.status === 'in-progress') {
      return;
    }

    const next = [...current];
    next[existingIndex] = { ...existing, ...item, order: existing.order };
    canonicalActivityStore.set(next);

    return;
  }

  canonicalActivityStore.set([...current, item]);
}

/**
 * Records one canonical execution event into the shared activity timeline.
 */
export function recordCanonicalActivityEvent(event: Pick<ExecutionEvent, 'type' | 'payload'>, order?: number): void {
  const item = canonicalEventToActivityItem(event, order ?? canonicalActivityStore.get().length);

  if (!item) {
    return;
  }

  upsertItem(item);
}

/**
 * Records a transport-level progress payload (API annotation or Codex progress)
 * through the same canonical mapper so both engines produce identical items.
 */
export function recordCanonicalProgress(payload: Partial<ProgressAnnotation> & { label: string }): void {
  recordCanonicalActivityEvent({
    type: 'progress',
    payload: {
      label: payload.label,
      status: payload.status,
      message: payload.message,
      kind: payload.kind,
      detail: payload.detail,
      filePath: payload.filePath,
      addedLines: payload.addedLines,
      removedLines: payload.removedLines,
      diffPreview: payload.diffPreview,
    },
  });
}
