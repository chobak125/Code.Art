import type { UIMessage } from 'ai';
import { DEFAULT_PROVIDER_NAME } from '~/lib/modules/llm/provider-metadata';
import { DEFAULT_MODEL } from '~/utils/constants';

export const CANONICAL_REQUEST_VERSION = 1 as const;

export type CanonicalRequestMode = 'build' | 'discuss';

export interface CanonicalRequestCapabilities {
  webSearch?: boolean;
  browserUseCloud?: boolean;
  terminal?: boolean;
  images?: boolean;
  database?: boolean;
}

export interface CanonicalRequest {
  version: typeof CANONICAL_REQUEST_VERSION;
  conversation: UIMessage[];
  prompt: string;
  model: string;
  provider: string;
  mode: CanonicalRequestMode;
  projectId: string;
  workspaceId: string;
  files: Record<string, unknown>;
  lockedFiles: string[];
  rulesSkills: unknown[];
  images: unknown[];
  terminalAttachments: unknown[];
  capabilities: CanonicalRequestCapabilities;
}

export interface CanonicalRequestInput {
  messages?: unknown[];
  prompt?: unknown;
  model?: unknown;
  provider?: unknown;
  chatMode?: unknown;
  mode?: unknown;
  projectId?: unknown;
  workspaceId?: unknown;
  files?: unknown;
  lockedFiles?: unknown;
  rulesSkills?: unknown;
  images?: unknown;
  terminalAttachments?: unknown;
  capabilities?: unknown;
  canonicalRequest?: (Partial<Omit<CanonicalRequest, 'conversation'>> & { conversation?: unknown[] }) | null;
}

const LEGACY_MARKER_PREFIX = /^\[Model:\s*([^\]]+)\]\s*\n\s*\n\s*\[Provider:\s*([^\]]+)\]\s*\n\s*\n/;

function textFromMessage(message: Record<string, any>): string {
  if (typeof message.content === 'string') {
    return message.content;
  }

  if (Array.isArray(message.parts)) {
    return message.parts
      .filter((part) => part?.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('');
  }

  return '';
}

function stripLegacyMarker(message: unknown): { message: unknown; model?: string; provider?: string } {
  if (!message || typeof message !== 'object') {
    return { message };
  }

  const source = message as Record<string, any>;
  const firstText = textFromMessage(source);
  const marker = firstText.match(LEGACY_MARKER_PREFIX);

  if (!marker) {
    return { message };
  }

  const strip = (text: string) => text.replace(LEGACY_MARKER_PREFIX, '');
  const next = { ...source };

  if (typeof source.content === 'string') {
    next.content = strip(source.content);
  }

  if (Array.isArray(source.parts)) {
    next.parts = source.parts.map((part: any) =>
      part?.type === 'text' && typeof part.text === 'string' ? { ...part, text: strip(part.text) } : part,
    );
  }

  return { message: next, model: marker[1].trim(), provider: marker[2].trim() };
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function normalizeCanonicalRequest(input: CanonicalRequestInput): CanonicalRequest {
  const supplied = input.canonicalRequest ?? {};
  const sourceMessages = Array.isArray(input.messages) ? input.messages : [];

  let legacyModel: string | undefined;
  let legacyProvider: string | undefined;

  const conversation = sourceMessages.map((message) => {
    const migrated = stripLegacyMarker(message);
    legacyModel ??= migrated.model;
    legacyProvider ??= migrated.provider;

    return migrated.message;
  }) as UIMessage[];

  const lastUser = [...conversation].reverse().find((message) => message?.role === 'user');
  const prompt = stringValue(input.prompt, lastUser ? textFromMessage(lastUser as any) : '');
  const mode = stringValue(supplied.mode ?? input.mode ?? input.chatMode, 'build') === 'discuss' ? 'discuss' : 'build';
  const workspaceId = stringValue(supplied.workspaceId ?? input.workspaceId, 'default');

  return {
    version: CANONICAL_REQUEST_VERSION,
    conversation,
    prompt,
    model: stringValue(supplied.model ?? input.model, legacyModel ?? DEFAULT_MODEL),
    provider: stringValue(supplied.provider ?? input.provider, legacyProvider ?? DEFAULT_PROVIDER_NAME),
    mode,
    projectId: stringValue(supplied.projectId ?? input.projectId, workspaceId),
    workspaceId,
    files: objectValue(supplied.files ?? input.files),
    lockedFiles: arrayValue(supplied.lockedFiles ?? input.lockedFiles).filter(
      (value): value is string => typeof value === 'string',
    ),
    rulesSkills: arrayValue(supplied.rulesSkills ?? input.rulesSkills),
    images: arrayValue(supplied.images ?? input.images),
    terminalAttachments: arrayValue(supplied.terminalAttachments ?? input.terminalAttachments),
    capabilities: objectValue(supplied.capabilities ?? input.capabilities) as CanonicalRequestCapabilities,
  };
}

export function isCanonicalRequest(value: unknown): value is CanonicalRequest {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const request = value as Partial<CanonicalRequest>;

  return (
    request.version === CANONICAL_REQUEST_VERSION &&
    Array.isArray(request.conversation) &&
    typeof request.prompt === 'string' &&
    typeof request.model === 'string' &&
    typeof request.provider === 'string' &&
    (request.mode === 'build' || request.mode === 'discuss') &&
    typeof request.projectId === 'string' &&
    typeof request.workspaceId === 'string' &&
    request.files !== null &&
    typeof request.files === 'object' &&
    Array.isArray(request.lockedFiles) &&
    Array.isArray(request.rulesSkills) &&
    Array.isArray(request.images) &&
    Array.isArray(request.terminalAttachments)
  );
}
