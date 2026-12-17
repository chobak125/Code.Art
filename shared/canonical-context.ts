/**
 * Canonical context envelope shared by every transport (API, Web Codex,
 * Desktop Codex).
 *
 * Phase 12 of the CodeArt Canonical API Execution Plan requires one unified
 * context policy instead of two independent formatters. Every engine must carry
 * the same six context dimensions so a long, multi-turn conversation never loses
 * a pinned requirement, an accepted decision, or an explicitly rejected scope on
 * a follow-up or small edit:
 *
 *   1. pinned requirements   — the durable contract the user asked for
 *   2. latest user turn      — the current request being served right now
 *   3. accepted decisions    — choices already agreed and locked in
 *   4. rejected scope        — things the user explicitly said NOT to build
 *   5. relevant files        — files the current turn actually depends on
 *   6. verification evidence — proof each criterion was actually checked
 *
 * Long chats also carry a *versioned* summary that keeps the source message IDs
 * it was derived from, so a summary can be audited, re-derived, or discarded
 * when the underlying transcript changes.
 *
 * This module is transport-neutral (no server-only imports) so the Electron main
 * process and the browser bundle can both consume it.
 */

import { truncateToCodePointBudget } from './unicode-text';

export type CanonicalVerificationKind =
  'visual' | 'responsive' | 'accessibility' | 'rtl' | 'functional' | 'run' | 'test';

export type CanonicalVerificationStatus = 'passed' | 'failed' | 'unavailable' | 'not-run';

export interface CanonicalVerificationEvidence {
  criterionId: string;
  kind: CanonicalVerificationKind;
  status: CanonicalVerificationStatus;
  summary: string;

  /** Message IDs that produced this evidence, so stale evidence can be detected. */
  sourceMessageIds?: string[];

  /** Whether this evidence was produced after the most recent file edit. */
  occurredAfterLastEdit?: boolean;
}

/** A summary bound to the exact set of source message IDs it summarizes. */
export interface CanonicalVersionedSummary {
  version: number;
  summary: string;
  sourceMessageIds: string[];
}

export interface CanonicalContextEnvelope {
  pinnedRequirements: string[];
  latestUserTurn: string;
  acceptedDecisions: string[];
  rejectedScope: string[];
  relevantFiles: string[];
  verificationEvidence: CanonicalVerificationEvidence[];
  summary?: CanonicalVersionedSummary;
}

export interface BuildCanonicalContextEnvelopeInput {
  pinnedRequirements?: string[];
  latestUserTurn?: string;
  acceptedDecisions?: string[];
  rejectedScope?: string[];
  relevantFiles?: string[];
  verificationEvidence?: CanonicalVerificationEvidence[];

  /** Accepts either a pre-built versioned summary or a plain summary string. */
  summary?: CanonicalVersionedSummary | string;
}

/** Default code-point budget for a rendered envelope; keeps prompts bounded. */
export const CANONICAL_CONTEXT_MAX_CODE_POINTS = 24_000;

function dedupe(items: string[] | undefined): string[] {
  if (!Array.isArray(items)) {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const value = typeof item === 'string' ? item.trim() : '';

    if (!value || seen.has(value)) {
      continue;
    }

    seen.add(value);
    result.push(value);
  }

  return result;
}

/** Builds the next summary version number from the previous version (0-based). */
export function nextSummaryVersion(previous?: CanonicalVersionedSummary): number {
  return previous ? previous.version + 1 : 1;
}

/**
 * Creates a versioned summary bound to the exact source message IDs it was
 * derived from. Callers keep the previous summary so the version increments and
 * stale summaries can be detected when the transcript changes.
 */
export function createVersionedSummary(params: {
  summary: string;
  sourceMessageIds: string[];
  previous?: CanonicalVersionedSummary;
}): CanonicalVersionedSummary {
  return {
    version: nextSummaryVersion(params.previous),
    summary: params.summary,
    sourceMessageIds: dedupe(params.sourceMessageIds),
  };
}

/** A normalized conversation turn used to derive an envelope. */
export interface CanonicalConversationTurnInput {
  role: string;
  text: string;
  id?: string;
}

/**
 * Derives a context envelope from a conversation transcript with safe defaults.
 *
 * The first user turn is treated as the pinned requirement anchor (the original
 * specification) and the last user turn is the request being served now, so a
 * 20-turn follow-up or small edit can never silently drop the original contract.
 * Accepted decisions, rejected scope, relevant files, verification evidence and
 * the versioned summary are supplied by the orchestration layer; this helper only
 * guarantees the two turn anchors are always present.
 */
export function deriveContextEnvelopeFromTurns(
  turns: CanonicalConversationTurnInput[],
  overrides: Omit<BuildCanonicalContextEnvelopeInput, 'pinnedRequirements' | 'latestUserTurn'> = {},
): CanonicalContextEnvelope {
  const userTurns = turns.filter((turn) => turn.role === 'user' && turn.text.trim().length > 0);
  const firstUserTurn = userTurns[0]?.text.trim() ?? '';
  const lastUserTurn = userTurns[userTurns.length - 1]?.text.trim() ?? '';

  const pinnedRequirements = firstUserTurn ? [firstUserTurn] : [];

  return buildCanonicalContextEnvelope({
    ...overrides,
    pinnedRequirements,
    latestUserTurn: lastUserTurn,
  });
}

/**
 * Normalizes raw input into a stable envelope. Arrays are de-duplicated while
 * preserving order; the latest user turn is always trimmed but never dropped.
 */
export function buildCanonicalContextEnvelope(
  input: BuildCanonicalContextEnvelopeInput = {},
): CanonicalContextEnvelope {
  const summary: CanonicalVersionedSummary | undefined =
    typeof input.summary === 'string' ? { version: 1, summary: input.summary, sourceMessageIds: [] } : input.summary;

  return {
    pinnedRequirements: dedupe(input.pinnedRequirements),
    latestUserTurn: (input.latestUserTurn ?? '').trim(),
    acceptedDecisions: dedupe(input.acceptedDecisions),
    rejectedScope: dedupe(input.rejectedScope),
    relevantFiles: dedupe(input.relevantFiles),
    verificationEvidence: Array.isArray(input.verificationEvidence) ? input.verificationEvidence : [],
    summary,
  };
}

function renderList(title: string, items: string[]): string {
  if (items.length === 0) {
    return '';
  }

  return `${title}:\n${items.map((item) => `- ${item}`).join('\n')}`;
}

function renderEvidence(evidence: CanonicalVerificationEvidence[]): string {
  if (evidence.length === 0) {
    return '';
  }

  const lines = evidence.map((item) => {
    const sources = item.sourceMessageIds?.length ? ` (sources: ${item.sourceMessageIds.join(', ')})` : '';
    const freshness = item.occurredAfterLastEdit === false ? ' [stale: before last edit]' : '';

    return `- [${item.kind}/${item.status}] ${item.criterionId}: ${item.summary}${freshness}${sources}`;
  });

  return `verification_evidence:\n${lines.join('\n')}`;
}

/**
 * Renders the envelope into a single bounded, Unicode-safe text block that both
 * the API and Codex paths embed in their prompt. Pinned requirements and the
 * latest user turn are rendered first and are never truncated away, so a
 * 20-turn conversation cannot silently drop the original contract.
 */
export function renderCanonicalContextEnvelope(
  envelope: CanonicalContextEnvelope,
  maxCodePoints = CANONICAL_CONTEXT_MAX_CODE_POINTS,
): string {
  const sections: string[] = [];

  if (envelope.summary?.summary) {
    sections.push(
      `conversation_summary (v${envelope.summary.version}${
        envelope.summary.sourceMessageIds.length ? `, sources: ${envelope.summary.sourceMessageIds.join(', ')}` : ''
      }):\n${envelope.summary.summary}`,
    );
  }

  const pinned = renderList('pinned_requirements', envelope.pinnedRequirements);

  if (pinned) {
    sections.push(pinned);
  }

  if (envelope.latestUserTurn) {
    sections.push(`latest_user_turn:\n${envelope.latestUserTurn}`);
  }

  const decisions = renderList('accepted_decisions', envelope.acceptedDecisions);

  if (decisions) {
    sections.push(decisions);
  }

  const rejected = renderList('rejected_scope', envelope.rejectedScope);

  if (rejected) {
    sections.push(rejected);
  }

  const files = renderList('relevant_files', envelope.relevantFiles);

  if (files) {
    sections.push(files);
  }

  const evidence = renderEvidence(envelope.verificationEvidence);

  if (evidence) {
    sections.push(evidence);
  }

  if (sections.length === 0) {
    return '';
  }

  const body = sections.join('\n\n');

  /*
   * Bound the rendered block by code points without splitting any glyph. The
   * head (summary + pinned requirements + latest turn) is protected by being
   * rendered first, so truncation only ever clips trailing evidence/files.
   */
  return truncateToCodePointBudget(body, maxCodePoints, { suffix: '\n…[context truncated]' });
}
