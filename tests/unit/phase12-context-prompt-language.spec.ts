import { describe, expect, it } from 'vitest';
import { getCanonicalPromptPolicy, getCurrentYear } from '~/lib/common/prompts/canonical-prompt-policy';
import { getFineTunedPrompt } from '~/lib/common/prompts/new-prompt';
import { buildCodexOrchestratedPrompt } from '~/lib/desktop/codex-protocol';
import {
  buildCanonicalContextEnvelope,
  countCodePoints,
  createVersionedSummary,
  deriveContextEnvelopeFromTurns,
  hasNoLoneSurrogates,
  nextSummaryVersion,
  renderCanonicalContextEnvelope,
  truncateMiddleCodePoints,
  truncateToCodePointBudget,
} from '~/lib/orchestrator/canonical-context-contract';
import {
  formatCanonicalConversationContext,
  serializeCanonicalRequest,
} from '~/lib/orchestrator/canonical-request-contract';

/**
 * Phase 12 — context, prompt quality and language.
 *
 * Covers the unified context policy, the versioned summary, Unicode-safe
 * truncation for Persian/Arabic/emoji, the canonical prompt builder, and the
 * requirement that API and Codex render the same context envelope.
 */

const EMOJI = '😀'; // U+1F600 — a surrogate pair in UTF-16
const ZWJ_FAMILY = '👨‍👩‍👧'; // family ZWJ sequence — multiple code points, one grapheme
const PERSIAN = 'داشبورد کاربران';
const COMBINING = 'e\u0301'; // 'e' + combining acute accent

describe('Phase 12 Unicode-safe truncation', () => {
  it('counts code points, not UTF-16 code units', () => {
    expect(countCodePoints(EMOJI)).toBe(1);
    expect(countCodePoints('ab')).toBe(2);

    // Surrogate pair counts once, while .length would report 2.
    expect(EMOJI.length).toBe(2);
    expect(countCodePoints(EMOJI)).toBeLessThan(EMOJI.length);
  });

  it('never splits a surrogate pair when truncating by code-point budget', () => {
    const text = `${EMOJI}${EMOJI}${EMOJI}${EMOJI}`;
    const result = truncateToCodePointBudget(text, 3);

    expect(countCodePoints(result)).toBeLessThanOrEqual(3);
    expect(hasNoLoneSurrogates(result)).toBe(true);

    // The emoji must survive intact, not as a broken half.
    expect(result).toContain(EMOJI);
  });

  it('keeps a ZWJ emoji sequence intact', () => {
    /*
     * The family sequence is one grapheme but five code points; a budget that
     * fits the whole cluster must keep it whole rather than truncating it away.
     */
    const text = `${ZWJ_FAMILY} tail`;
    const result = truncateToCodePointBudget(text, 6);

    expect(hasNoLoneSurrogates(result)).toBe(true);
    expect(result.startsWith(ZWJ_FAMILY)).toBe(true);
  });

  it('preserves Persian text and combining marks without corruption', () => {
    const text = `${PERSIAN} ${COMBINING} ${EMOJI}`;
    const result = truncateToCodePointBudget(text, 6);

    expect(hasNoLoneSurrogates(result)).toBe(true);
    expect(result).toMatch(/[\u0600-\u06FF]/); // still contains Persian script
  });

  it('returns the input unchanged when it already fits the budget', () => {
    const text = `سلام ${PERSIAN}`;
    expect(truncateToCodePointBudget(text, countCodePoints(text) + 10)).toBe(text);
  });

  it('accounts for the suffix inside the budget', () => {
    const text = 'a'.repeat(100);
    const result = truncateToCodePointBudget(text, 10, { suffix: '...' });

    expect(countCodePoints(result)).toBeLessThanOrEqual(10);
    expect(result.endsWith('...')).toBe(true);
  });

  it('truncateMiddle keeps head and tail and drops the middle safely', () => {
    const text = `${PERSIAN}${EMOJI}${'x'.repeat(50)}${PERSIAN}`;
    const result = truncateMiddleCodePoints(text, 4, 4);

    expect(hasNoLoneSurrogates(result)).toBe(true);
    expect(result).toContain('omitted');
  });
});

describe('Phase 12 canonical conversation context', () => {
  it('truncates a long mixed-script conversation without breaking Unicode', () => {
    const turns = Array.from({ length: 40 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      text: `turn ${index}: ${PERSIAN} ${EMOJI} ${'padding'.repeat(40)}`,
    }));

    const rendered = formatCanonicalConversationContext(turns, 4_000);

    /*
     * Bounded well below the untruncated transcript, Unicode intact, and the
     * earliest specification turn plus the latest turn both survive.
     */
    expect(countCodePoints(rendered)).toBeLessThan(40 * 300);
    expect(hasNoLoneSurrogates(rendered)).toBe(true);
    expect(rendered).toContain('turn 0');
    expect(rendered).toContain('turn 39');
  });

  it('preserves the first user turn and the latest user turn in a 20-turn chat', () => {
    const firstRequirement = 'یک داشبورد با جدول کاربران و احراز هویت بساز';
    const followUp = 'حالا یک فیلتر جستجو به جدول اضافه کن';

    const turns = [{ role: 'user', text: firstRequirement }];

    for (let index = 1; index < 20; index++) {
      turns.push({ role: 'assistant', text: `پاسخ ${index} ${EMOJI}` });
      turns.push({ role: 'user', text: `درخواست میانی ${index}` });
    }

    turns.push({ role: 'user', text: followUp });

    const envelope = deriveContextEnvelopeFromTurns(turns);

    expect(envelope.pinnedRequirements).toContain(firstRequirement);
    expect(envelope.latestUserTurn).toBe(followUp);

    const rendered = renderCanonicalContextEnvelope(envelope);

    expect(hasNoLoneSurrogates(rendered)).toBe(true);

    // The original requirement must never be lost on a follow-up / small edit.
    expect(rendered).toContain(firstRequirement);
    expect(rendered).toContain(followUp);
  });
});

describe('Phase 12 unified context envelope', () => {
  it('renders all six context dimensions', () => {
    const envelope = buildCanonicalContextEnvelope({
      pinnedRequirements: ['requirement A', 'requirement A'], // duplicate removed
      latestUserTurn: 'latest request',
      acceptedDecisions: ['use PostgreSQL'],
      rejectedScope: ['no dark mode'],
      relevantFiles: ['src/app.tsx'],
      verificationEvidence: [{ criterionId: 'c1', kind: 'functional', status: 'passed', summary: 'login works' }],
      summary: 'chat summary text',
    });

    expect(envelope.pinnedRequirements).toEqual(['requirement A']);

    const rendered = renderCanonicalContextEnvelope(envelope);

    expect(rendered).toContain('pinned_requirements');
    expect(rendered).toContain('requirement A');
    expect(rendered).toContain('latest_user_turn');
    expect(rendered).toContain('latest request');
    expect(rendered).toContain('accepted_decisions');
    expect(rendered).toContain('use PostgreSQL');
    expect(rendered).toContain('rejected_scope');
    expect(rendered).toContain('no dark mode');
    expect(rendered).toContain('relevant_files');
    expect(rendered).toContain('src/app.tsx');
    expect(rendered).toContain('verification_evidence');
    expect(rendered).toContain('login works');
    expect(rendered).toContain('conversation_summary');
  });

  it('flags stale verification evidence produced before the last edit', () => {
    const envelope = buildCanonicalContextEnvelope({
      verificationEvidence: [
        {
          criterionId: 'c1',
          kind: 'run',
          status: 'passed',
          summary: 'build ok',
          occurredAfterLastEdit: false,
        },
      ],
    });

    expect(renderCanonicalContextEnvelope(envelope)).toContain('stale');
  });

  it('bounds a huge envelope by code points without splitting glyphs', () => {
    const envelope = buildCanonicalContextEnvelope({
      pinnedRequirements: [`${PERSIAN} ${EMOJI}`.repeat(2_000)],
      latestUserTurn: 'x'.repeat(2_000),
    });

    const rendered = renderCanonicalContextEnvelope(envelope, 500);

    expect(countCodePoints(rendered)).toBeLessThanOrEqual(500);
    expect(hasNoLoneSurrogates(rendered)).toBe(true);
  });
});

describe('Phase 12 versioned summary', () => {
  it('increments the version and keeps deduped source message IDs', () => {
    const previous = { version: 3, summary: 'old', sourceMessageIds: ['m1', 'm2'] };

    const next = createVersionedSummary({
      summary: 'new summary',
      sourceMessageIds: ['m2', 'm3', 'm3', ''],
      previous,
    });

    expect(next.version).toBe(4);
    expect(next.summary).toBe('new summary');
    expect(next.sourceMessageIds).toEqual(['m2', 'm3']);
    expect(nextSummaryVersion(undefined)).toBe(1);
  });

  it('carries the versioned summary into the rendered envelope', () => {
    const summary = createVersionedSummary({ summary: 's', sourceMessageIds: ['m1', 'm9'] });
    const envelope = buildCanonicalContextEnvelope({ latestUserTurn: 'q', summary });
    const rendered = renderCanonicalContextEnvelope(envelope);

    expect(rendered).toContain('v1');
    expect(rendered).toContain('m1, m9');
  });
});

describe('Phase 12 canonical prompt policy', () => {
  it('derives the year from the runtime clock instead of a hard-coded value', () => {
    expect(getCurrentYear()).toBe(new Date().getFullYear());
    expect(getCanonicalPromptPolicy({ year: 1999 }).yearLine).toBe('The year is 1999.');
    expect(getCanonicalPromptPolicy().yearLine).toBe(`The year is ${getCurrentYear()}.`);
  });

  it('exposes language, database and platform policy from one builder', () => {
    const policy = getCanonicalPromptPolicy({
      isPersian: true,
      projectDatabase: { isProvisioned: true, hasProject: true },
      platform: 'docker',
    });

    expect(policy.languagePolicy).toContain('language_policy');
    expect(policy.databasePolicy).toContain('Internal Project Database');
    expect(policy.platformPolicy).toContain('platform_policy');
    expect(policy.isPersian).toBe(true);
  });

  it('threads conversation language into the prompt instead of forcing Persian', () => {
    const persianPrompt = getFineTunedPrompt('/home/project', undefined, undefined, true);
    const englishPrompt = getFineTunedPrompt('/home/project', undefined, undefined, false);

    expect(persianPrompt).toContain('Vazirmatn');
    expect(englishPrompt).not.toContain('Vazirmatn');
    expect(englishPrompt).toContain('semantic theme tokens');
    expect(persianPrompt).toContain(`The year is ${getCurrentYear()}.`);
  });
});

describe('Phase 12 API and Codex share one context envelope', () => {
  const conversation = [
    { role: 'user', text: 'یک داشبورد با جدول کاربران بساز' },
    { role: 'assistant', text: 'ساخته شد' },
    { role: 'user', text: 'یک فیلتر اضافه کن' },
  ];

  it('renders the canonical context block through the shared serializer', () => {
    const envelope = deriveContextEnvelopeFromTurns(conversation, { relevantFiles: ['src/app.tsx'] });

    const prompt = serializeCanonicalRequest({
      request: { version: 1, prompt: 'یک فیلتر اضافه کن', mode: 'build', conversation },
      context: { contextEnvelope: envelope },
    });

    expect(prompt).toContain('<canonical_context>');
    expect(prompt).toContain('pinned_requirements');
    expect(prompt).toContain('یک داشبورد با جدول کاربران بساز');
    expect(prompt).toContain('<current_user_request>');
  });

  it('produces the same pinned requirement for the Codex transport', () => {
    const codex = buildCodexOrchestratedPrompt({
      chatMode: 'build',
      userPrompt: 'یک فیلتر اضافه کن',
      conversationTurns: conversation,
    });

    expect(codex).toContain('<canonical_context>');
    expect(codex).toContain('یک داشبورد با جدول کاربران بساز');
    expect(codex).not.toMatch(/\[Model:/);
    expect(codex).not.toMatch(/\[Provider:/);
    expect(hasNoLoneSurrogates(codex)).toBe(true);
  });

  it('renders platform policy from the canonical builder in the Codex prompt', () => {
    const codex = buildCodexOrchestratedPrompt({
      chatMode: 'build',
      userPrompt: 'ساختن اپ',
      conversationTurns: conversation,
    });

    expect(codex).toContain('platform_policy');
  });
});
