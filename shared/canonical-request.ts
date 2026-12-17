/**
 * Canonical request payload shared by every transport (API, Web Codex, Desktop Codex).
 * It lives outside the server folder so the Electron main process and the browser
 * bundle can both consume it without pulling server-only dependencies.
 */

import type { CanonicalContextEnvelope } from './canonical-context';
import { renderCanonicalContextEnvelope } from './canonical-context';
import { countCodePoints, truncateToCodePointBudget } from './unicode-text';

export const CANONICAL_REQUEST_VERSION = 1 as const;

export type CanonicalRequestMode = 'build' | 'discuss';

export interface CanonicalRequestCapabilities {
  webSearch?: boolean;
  browserUseCloud?: boolean;
  terminal?: boolean;
  images?: boolean;
  database?: boolean;
}

export interface CanonicalConversationTurn {
  role: string;
  text: string;
}

export interface CanonicalRequestPayload {
  version: typeof CANONICAL_REQUEST_VERSION;
  prompt: string;
  model?: string;
  provider?: string;
  mode?: CanonicalRequestMode;
  projectId?: string;
  workspaceId?: string;
  conversation?: CanonicalConversationTurn[];
  files?: Record<string, unknown>;
  lockedFiles?: string[];
  rulesSkills?: unknown[];
  images?: unknown[];
  terminalAttachments?: unknown[];
  capabilities?: CanonicalRequestCapabilities;
}

const MAX_CONVERSATION_CHARS = 36_000;
const MAX_FILE_LIST = 60;

/** Removes the retired metadata markers that older clients may still send. */
export function cleanMessageMarkerPrefix(text: string): string {
  return text
    .replace(/^\[Model:[^\]]*\]\s*/i, '')
    .replace(/^\[Provider:[^\]]*\]\s*/i, '')
    .trim();
}

/**
 * Formats prior user/assistant turns into a bounded conversation block.
 * The earliest specification turn is always preserved so requirements are not lost.
 */
export function formatCanonicalConversationContext(
  turns: CanonicalConversationTurn[],
  maxChars = MAX_CONVERSATION_CHARS,
): string {
  const cleaned = turns
    .map((turn) => ({
      role: turn.role === 'assistant' ? 'Assistant' : turn.role === 'user' ? 'User' : '',
      text: cleanMessageMarkerPrefix(turn.text || ''),
    }))
    .filter((turn) => turn.role && turn.text && !turn.text.startsWith('خطا در اجرای Codex CLI:'));

  if (cleaned.length === 0) {
    return '';
  }

  const renderTurn = (turn: { role: string; text: string }) => `[${turn.role}]:\n${turn.text}`;
  const full = cleaned.map(renderTurn).join('\n\n---\n\n');

  if (full.length <= maxChars) {
    return full;
  }

  const head = renderTurn(cleaned[0]);
  const tailParts: string[] = [];

  let budget = maxChars - countCodePoints(head) - 120;

  for (let index = cleaned.length - 1; index >= 1; index--) {
    const rendered = renderTurn(cleaned[index]);

    if (countCodePoints(rendered) > budget && tailParts.length > 0) {
      break;
    }

    /*
     * Unicode-safe truncation: never split a surrogate pair, ZWJ emoji sequence
     * or RTL combining mark. Budget is expressed in code points.
     */
    tailParts.unshift(truncateToCodePointBudget(rendered, Math.max(400, budget)));
    budget -= countCodePoints(rendered) + 12;
  }

  const omittedCount = Math.max(0, cleaned.length - 1 - tailParts.length);

  const middleNote = omittedCount > 0 ? `\n\n[... ${omittedCount} پیام میانی خلاصه شدند ...]\n\n` : '\n\n---\n\n';

  return `${head}${middleNote}${tailParts.join('\n\n---\n\n')}`;
}

export interface CanonicalPromptContext {
  modeDirective?: string;
  executionContract?: string;
  architectMandate?: string;

  /**
   * Locked per-project visual identity block (`<design_direction locked="true">`)
   * rendered by the shared design-direction module. Injected through this single
   * serializer so API, Web Codex and Desktop Codex obey the exact same identity.
   */
  designDirection?: string;
  rulesAndSkillsPrompt?: string;
  webResearchContext?: string;
  existingFilePaths?: string[];

  /** Runtime platform policy from the canonical prompt builder. */
  platformPolicy?: string;

  /**
   * Unified context envelope (pinned requirements, latest user turn, accepted
   * decisions, rejected scope, relevant files, verification evidence). Both the
   * API and Codex paths render this through the same shared builder.
   */
  contextEnvelope?: CanonicalContextEnvelope;
}

export interface SerializeCanonicalRequestInput {
  request: CanonicalRequestPayload;
  context?: CanonicalPromptContext;
}

/**
 * The single serializer that turns a canonical request into the prompt text.
 * API, Web Codex and Desktop Codex all render through this function so the
 * engine only differs by transport, never by prompt policy.
 */
export function serializeCanonicalRequest(input: SerializeCanonicalRequestInput): string {
  const { request } = input;
  const context = input.context ?? {};

  const historyText = request.conversation?.length ? formatCanonicalConversationContext(request.conversation) : '';

  const files = context.existingFilePaths ?? [];

  const modeDirective =
    context.modeDirective ??
    (request.mode === 'discuss'
      ? [
          '[ROLE & MODE: CODEART ARCHITECT — DISCUSS ONLY]',
          '- Answer thoughtfully and concretely in the user’s language.',
          '- Do NOT modify workspace files.',
          '- Reference the prior conversation context below seamlessly.',
        ].join('\n')
      : [
          '[ROLE & MODE: CODEART FULLSTACK BUILDER — AGENT / BUILD]',
          '- You have FULL read/write & shell execution access inside this workspace directory.',
          '- ALWAYS prioritize `<current_user_request>` as the primary task to analyze, architect, and implement right now.',
          files.length === 0
            ? '- The workspace currently has 0 project files. Scaffold a complete, production-quality, runnable app tailored to the user’s request.'
            : `- Existing workspace files (${files.length}): ${files.slice(0, MAX_FILE_LIST).join(', ')}${files.length > MAX_FILE_LIST ? ' ...' : ''}`,
          '- NEVER launch persistent dev/watch servers inside shell calls; only run bounded checks that terminate cleanly.',
        ].join('\n'));

  const envelopeText = context.contextEnvelope ? renderCanonicalContextEnvelope(context.contextEnvelope) : '';

  return [
    modeDirective,
    context.platformPolicy ?? '',
    context.executionContract ?? '',
    context.architectMandate ?? '',
    context.designDirection ?? '',
    context.rulesAndSkillsPrompt ?? '',
    context.webResearchContext ?? '',
    envelopeText ? `<canonical_context>\n${envelopeText}\n</canonical_context>` : '',
    historyText ? `<conversation_history>\n${historyText}\n</conversation_history>` : '',
    `<current_user_request>\n${request.prompt.trim()}\n</current_user_request>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
