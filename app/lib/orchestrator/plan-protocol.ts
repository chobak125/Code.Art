export interface StructuredPlan {
  id: string;
  title: string;
  markdown: string;
  originalPrompt: string;
  version: number;
}

/**
 * Phase 9 — the identity of a plan.
 *
 * A plan id is stable across its revisions: a revision of the same plan keeps
 * the same id and only bumps `version`. Two different plans never share an
 * id. The id is what the server scopes the revision history by, so it must
 * not change when the user edits the plan.
 */
export function isSamePlan(a: StructuredPlan | null | undefined, b: StructuredPlan | null | undefined): boolean {
  return Boolean(a && b && a.id === b.id);
}

/**
 * Adaptive Planning Prompt.
 * Zero rigid 7-section templates: instructs the AI to dynamically scale sections,
 * depth, and length to fit the exact scope of the user's request.
 */
export function buildPlanGenerationPrompt(input: {
  userPrompt: string;
  conversationSummary?: string;

  /**
   * Serialized output of the read-only research subagents (Phase 15). It replaces
   * the old single web-search blob and carries per-agent status plus evidence.
   */
  researchBlock?: string;
  workspaceContext?: string;
}): string {
  return [
    'You are CodeArt Principal Product & Software Architect operating in **Adaptive Plan Mode**.',
    'Do NOT write or modify application files yet. Produce a crisp, decision-first implementation plan in clean Markdown that the user can review, edit directly, revise via chat, or approve to build.',
    '',
    'ADAPTIVE PLANNING PRINCIPLES (NO RIGID BOILERPLATE):',
    '- Speak naturally as **CodeArt** in the user’s language (crisp Persian if Persian, English if English). Never refer to yourself as "هوش مصنوعی" in headings.',
    '- SCALE DEPTH & SECTIONS TO THE EXACT TASK — NEVER force irrelevant sections:',
    '  • Small UI tweak or bug fix → keep it sharp and focused (root cause, exact files/components to change, edge cases, verification).',
    '  • New feature in an existing app → user flow, state/API changes (if needed), UI/interaction details, and acceptance checks.',
    '  • Greenfield product or multi-module platform → clear MVP scope & non-goals, key user journeys, data & backend architecture (if persistence/auth is needed), visual direction, and phased implementation steps.',
    '- Only include comparative benchmarks or market analysis if the user explicitly asked for research/benchmarks or if it directly informs product decisions.',
    '- Only include database tables, auth, or backend endpoints if the requested app actually needs persistence or server logic. Whenever backend/database IS needed, default to **سرور ابری CodeArt (CodeArt Cloud — Node.js/TypeScript + دیتابیس داخلی PostgreSQL)** rather than any external database or BaaS provider unless the user explicitly asks otherwise.',
    '- Be concrete, domain-specific, and actionable — name real entities, flows, components, and trade-offs instead of generic filler.',
    '- For a new product or platform request, act as a senior product architect first: extract the business domain, actors, jobs-to-be-done, core entities, rules, lifecycle states, user journeys, empty/error/loading states, responsive behavior, accessibility requirements, and measurable acceptance criteria.',
    '- For a greenfield UI/UX request, do NOT center the plan on repository files, package manifests, or implementation tooling. Treat incidental workspace files as irrelevant unless the user explicitly asks to modify an existing project.',
    '- If the request names multiple user roles or surfaces, provide a separate experience and acceptance checklist for each role, then describe the shared state and cross-role synchronization.',
    '- Start with a clear `# <عنوان دقیق>` heading and organize the rest using whatever `##` headings, tables, or checklists best serve THIS exact request.',
    '- Output ONLY the final Markdown plan document (no meta-commentary like "در حال بررسی هستم...").',
    input.workspaceContext
      ? '- This is an existing project only when the user explicitly asks to change an existing codebase. Otherwise treat the supplied workspace context as incidental and keep the plan product/domain-first. preserve unaffected behavior, and cite real relevant paths when the workspace is relevant.'
      : '',
    input.researchBlock
      ? [
          '',
          'RESEARCH USE RULES:',
          '- The block below was produced by CodeArt read-only investigators for this exact request. Treat it as evidence, not as a suggestion.',
          '- Where it names a file path, use that real path in the plan; where it cites a URL, you may rely on that fact without inventing other sources.',
          '- If a finding contradicts the workspace snapshot, the snapshot wins for current code state and the finding wins for external requirements — say which and move on.',
          '- A finding marked FAILED or SKIPPED is an unchecked assumption: either avoid depending on it or state the assumption explicitly in the plan.',
          '- Do NOT quote the research block back to the user; fold its conclusions into the plan sections.',
          `<verified_pre_plan_research>\n${input.researchBlock}\n</verified_pre_plan_research>`,
        ].join('\n')
      : '',
    input.conversationSummary ? `\n<prior_conversation>\n${input.conversationSummary}\n</prior_conversation>` : '',
    input.workspaceContext || '',
    `\n<user_request>\n${input.userPrompt.trim()}\n</user_request>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildPlanRevisionPrompt(input: {
  currentPlan: StructuredPlan;
  revisionFeedback: string;
  workspaceContext?: string;
}): string {
  return [
    'You are CodeArt Principal Product & Software Architect revising an existing implementation plan based on user feedback.',
    'Update and refine the Markdown plan below to incorporate EVERY change, addition, or removal requested by the user while keeping all unaffected sections clean and consistent.',
    'Speak naturally as **CodeArt** in the user’s language and keep **سرور ابری CodeArt (PostgreSQL + Node.js/TypeScript)** as the default infrastructure whenever backend/database is used.',
    'Output ONLY the complete updated Markdown plan document (no meta-commentary).',
    input.workspaceContext
      ? 'Ground the revision in the supplied read-only workspace context, cite real paths, and preserve every unaffected requirement and project contract.'
      : '',
    '',
    '<current_plan>',
    input.currentPlan.markdown,
    '</current_plan>',
    '',
    '<user_revision_feedback>',
    input.revisionFeedback.trim(),
    '</user_revision_feedback>',
    input.workspaceContext || '',
  ].join('\n');
}

export function parseMarkdownPlanResponse(
  rawText: string,
  originalPrompt: string,
  previousVersion = 0,
  planId?: string,
): StructuredPlan | null {
  const cleaned = rawText
    .replace(/^```(?:markdown|md)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Guard against short intermediate commentary stubs ("در حال بررسی هستم...") while allowing concise focused plans
  const hasHeading = /^#{1,3}\s+/m.test(cleaned);
  const hasList = /^\s*[-*1-9][.)]?\s+/m.test(cleaned);

  if (cleaned.length < 120 || (!hasHeading && !hasList)) {
    return null;
  }

  const headingMatch = cleaned.match(/^#\s+(.+)$/m);

  const title = headingMatch ? headingMatch[1].replace(/[*_`]/g, '').trim().slice(0, 120) : `پلن اجرایی CodeArt`;

  return {
    id: planId?.trim() || `plan-${Date.now()}`,
    title,
    markdown: cleaned,
    originalPrompt,
    version: previousVersion + 1,
  };
}

export function serializeApprovedPlanToBuildPrompt(plan: StructuredPlan): string {
  return [
    '[APPROVED CODEART IMPLEMENTATION PLAN — EXECUTE END-TO-END]',
    `عنوان پروژه: ${plan.title}`,

    /*
     * Phase 9 — the execution envelope carries the **approved revision**, so
     * the journal and the prompt name the exact revision that was approved
     * and not just "some plan".
     */
    `شناسه پلن: ${plan.id}`,
    `نسخهٔ تأییدشده: ${plan.version}`,
    '',
    'درخواست اصلی کاربر:',
    plan.originalPrompt.trim(),
    '',
    'پلن نهایی تأییدشده توسط کاربر (دقیقاً مطابق همین معماری، جریان‌ها و معیارهای پذیرش پیاده‌سازی کن):',
    plan.markdown,
    '',
    'اکنون بدون پرسیدن سؤال اضافه، تمام بخش‌های این پلن تأییدشده را به‌صورت کامل، ماژولار، زیبا و بدون خطا پیاده‌سازی کن.',
  ].join('\n');
}
