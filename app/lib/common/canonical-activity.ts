import type {
  ExecutionEvent,
  ExecutionEventType,
  ExecutionReasoningPayload,
  ExecutionToolPayload,
} from '~/lib/orchestrator/execution-product-contract';
import type { ProgressAnnotation } from '~/types/context';

export type CanonicalActivityKind = NonNullable<ProgressAnnotation['kind']>;

export interface CanonicalActivityItem {
  id: string;
  kind: CanonicalActivityKind;
  status: 'in-progress' | 'complete';
  title: string;
  detail?: string;
  filePath?: string;
  addedLines?: number;
  removedLines?: number;
  diffPreview?: string;
  order: number;
}

export interface CanonicalActivitySnapshot {
  items: CanonicalActivityItem[];
  pendingCount: number;
  hasPending: boolean;
}

const TOOL_KIND_BY_NAME: Array<{ pattern: RegExp; kind: CanonicalActivityKind }> = [
  { pattern: /read|cat|open|view|inspect/i, kind: 'read' },
  { pattern: /write|edit|patch|apply|update|create|delete/i, kind: 'edit' },
  { pattern: /test|lint|typecheck|build|verify|audit/i, kind: 'audit' },
  { pattern: /search|web|fetch|browse/i, kind: 'info' },
];

export function resolveCanonicalActivityKind(
  toolName: string | undefined,
  fallback: CanonicalActivityKind = 'command',
): CanonicalActivityKind {
  if (!toolName) {
    return fallback;
  }

  for (const entry of TOOL_KIND_BY_NAME) {
    if (entry.pattern.test(toolName)) {
      return entry.kind;
    }
  }

  return fallback;
}

function reasoningSummary(payload: ExecutionReasoningPayload): string {
  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';

  return summary || 'در حال تحلیل مدل...';
}

/**
 * Maps any canonical execution event to the single shared activity vocabulary.
 * Every transport (API, Web Codex, Desktop Codex) feeds this mapper so the
 * renderer never needs engine-specific branches.
 */
export function canonicalEventToActivityItem(
  event: Pick<ExecutionEvent, 'type' | 'payload'>,
  order: number,
): CanonicalActivityItem | null {
  const payload = (event.payload ?? {}) as Record<string, any>;

  switch (event.type) {
    case 'thinking.started':
      return {
        id: `thinking-${payload.id ?? 'model-reasoning'}`,
        kind: 'thinking',
        status: 'in-progress',
        title: 'در حال تحلیل مدل...',
        order,
      };

    case 'thinking.delta':
    case 'thinking.updated': {
      const summary = reasoningSummary(payload as ExecutionReasoningPayload);

      return {
        id: `thinking-${payload.id ?? 'model-reasoning'}`,
        kind: 'thinking',
        status: 'in-progress',
        title: summary,
        detail: summary,
        order,
      };
    }

    case 'thinking.completed': {
      const summary = reasoningSummary(payload as ExecutionReasoningPayload);

      return {
        id: `thinking-${payload.id ?? 'model-reasoning'}`,
        kind: 'thinking',
        status: 'complete',
        title: summary || 'تحلیل مدل تکمیل شد',
        detail: summary || undefined,
        order,
      };
    }

    case 'tool.started':
    case 'tool.updated':
    case 'tool.completed': {
      const tool = payload as ExecutionToolPayload & Record<string, any>;
      const toolName = tool.toolName ?? 'ابزار';
      const toolCallId = tool.toolCallId ?? toolName;

      return {
        id: `tool-${toolCallId}`,
        kind: resolveCanonicalActivityKind(toolName),
        status: event.type === 'tool.completed' ? 'complete' : 'in-progress',
        title: event.type === 'tool.completed' ? `اجرای ${toolName} انجام شد` : `در حال اجرای ${toolName}`,
        detail: typeof tool.summary === 'string' ? tool.summary : undefined,
        filePath: typeof tool.filePath === 'string' ? tool.filePath : undefined,
        order,
      };
    }

    case 'progress': {
      const label = typeof payload.label === 'string' ? payload.label : 'progress';

      const kind =
        typeof payload.kind === 'string' &&
        payload.kind in { thinking: 1, read: 1, edit: 1, audit: 1, info: 1, command: 1 }
          ? (payload.kind as CanonicalActivityKind)
          : 'command';

      return {
        id: label,
        kind,
        status: payload.status === 'complete' ? 'complete' : 'in-progress',
        title: typeof payload.message === 'string' ? payload.message : label,
        detail: typeof payload.detail === 'string' ? payload.detail : undefined,
        filePath: typeof payload.filePath === 'string' ? payload.filePath : undefined,
        addedLines: typeof payload.addedLines === 'number' ? payload.addedLines : undefined,
        removedLines: typeof payload.removedLines === 'number' ? payload.removedLines : undefined,
        diffPreview: typeof payload.diffPreview === 'string' ? payload.diffPreview : undefined,
        order,
      };
    }

    case 'verification.started':
    case 'verification.updated':
    case 'verification.completed':
      return {
        id: 'verification',
        kind: 'audit',
        status: event.type === 'verification.completed' ? 'complete' : 'in-progress',
        title:
          event.type === 'verification.completed'
            ? 'بررسی و اعتبارسنجی انجام شد'
            : 'در حال بررسی و اعتبارسنجی نتیجه...',
        detail: typeof payload.summary === 'string' ? payload.summary : undefined,
        order,
      };

    case 'database.started':
    case 'database.updated':
    case 'database.completed':
      return {
        id: 'database',
        kind: 'info',
        status: event.type === 'database.completed' ? 'complete' : 'in-progress',
        title:
          event.type === 'database.completed'
            ? 'عملیات دیتابیس داخلی انجام شد'
            : 'در حال انجام عملیات دیتابیس داخلی...',
        detail: typeof payload.summary === 'string' ? payload.summary : undefined,
        order,
      };

    default:
      return null;
  }
}

/**
 * Folds a canonical event stream into the shared activity snapshot used by the
 * single renderer. It is engine agnostic on purpose.
 */
export function buildCanonicalActivitySnapshot(
  events: Array<Pick<ExecutionEvent, 'type' | 'payload'>>,
): CanonicalActivitySnapshot {
  const items = new Map<string, CanonicalActivityItem>();

  let order = 0;

  for (const event of events) {
    const item = canonicalEventToActivityItem(event, order);

    if (!item) {
      continue;
    }

    const existing = items.get(item.id);

    if (existing) {
      if (existing.status === 'complete' && item.status === 'in-progress') {
        continue;
      }

      items.set(item.id, { ...existing, ...item, order: existing.order });
      continue;
    }

    items.set(item.id, item);
    order += 1;
  }

  const ordered = Array.from(items.values()).sort((a, b) => a.order - b.order);

  return {
    items: ordered,
    pendingCount: ordered.filter((item) => item.status === 'in-progress').length,
    hasPending: ordered.some((item) => item.status === 'in-progress'),
  };
}

/** Converts the shared activity snapshot back into the renderer annotation shape. */
export function canonicalActivityToProgressAnnotations(snapshot: CanonicalActivitySnapshot): ProgressAnnotation[] {
  return snapshot.items.map((item, index) => ({
    type: 'progress',
    label: item.id,
    status: item.status,
    order: index,
    message: item.title,
    kind: item.kind,
    ...(item.detail ? { detail: item.detail } : {}),
    ...(item.filePath ? { filePath: item.filePath } : {}),
    ...(typeof item.addedLines === 'number' ? { addedLines: item.addedLines } : {}),
    ...(typeof item.removedLines === 'number' ? { removedLines: item.removedLines } : {}),
    ...(item.diffPreview ? { diffPreview: item.diffPreview } : {}),
  }));
}

export const CANONICAL_ACTIVITY_EVENT_TYPES: ExecutionEventType[] = [
  'thinking.started',
  'thinking.delta',
  'thinking.updated',
  'thinking.completed',
  'tool.started',
  'tool.updated',
  'tool.completed',
  'verification.started',
  'verification.updated',
  'verification.completed',
  'database.started',
  'database.updated',
  'database.completed',
  'progress',
];

export interface CanonicalProgressInfo {
  label: string;
  status: 'in-progress' | 'complete';
  message: string;
  kind?: CanonicalActivityKind;
  filePath?: string;
  addedLines?: number;
  removedLines?: number;
  diffPreview?: string;
  detail?: string;
}

/**
 * Converts a canonical execution event into the transport progress shape used by
 * the Codex adapters, so every engine reports identical progress metadata.
 */
export function canonicalEventToProgressInfo(
  event: Pick<ExecutionEvent, 'type' | 'payload'>,
): CanonicalProgressInfo | null {
  const item = canonicalEventToActivityItem(event, 0);

  if (!item) {
    return null;
  }

  return {
    label: item.id,
    status: item.status,
    message: item.title,
    kind: item.kind,
    filePath: item.filePath,
    addedLines: item.addedLines,
    removedLines: item.removedLines,
    diffPreview: item.diffPreview,
    detail: item.detail,
  };
}
