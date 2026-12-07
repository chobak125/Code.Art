export interface StructuredPlan {
  id: string;
  title: string;
  markdown: string;
  originalPrompt: string;
  version: number;
}

export function buildPlanGenerationPrompt(input: {
  userPrompt: string;
  conversationSummary?: string;
  webResearchContext?: string;
}): string {
  return [
    'You are CodeArt Principal Product & Software Architect operating in **Plan Mode** (Lovable / Cursor Plan Mode standard).',
    'Do NOT write or modify application files yet. Your ONLY job right now is to produce a **deep, thorough, senior-level implementation blueprint in rich Markdown** that the user can review, edit, or refine before approving.',
    '',
    'MANDATORY RULES:',
    '- Speak naturally as **CodeArt** in crisp Persian (unless the user wrote in English). Never refer to yourself as "هوش مصنوعی" in headings.',
    '- INFRASTRUCTURE IDENTITY: Every project runs on **سرور ابری CodeArt (CodeArt Cloud)** with an isolated Linux container (Node.js/TypeScript backend) and built-in **دیتابیس داخلی PostgreSQL سرور ابری CodeArt**. NEVER propose external `supabase.com` cloud or Firebase as the default.',
    '- Be deeply concrete, domain-specific, and actionable — NEVER write generic filler.',
    '- Structure the plan cleanly with Markdown headings (`#`, `##`), tables, and checklists covering ALL of the following:',
    '  1. `# <عنوان دقیق و حرفه‌ای پروژه>` + خلاصه اجرایی (هدف، مخاطب، مرز نسخه اول MVP و آنچه فعلاً بیرون از نسخه اول می‌ماند)',
    '  2. `## تحلیل بنچ‌مارک‌ها و منطق محصول` (اگر درخواست نیازمند بنچ‌مارک یا الگوهای جهانی است، جدول مقایسه دقیق و درس‌های اجرایی برای همین پروژه)',
    '  3. `## جریان‌های کاربری و نقش‌ها` (گام‌به‌گام تجربه هر نقش از ورود تا تکمیل سناریوهای اصلی و حالت‌های خطا/لغو)',
    '  4. `## معماری داده و سرور ابری CodeArt (PostgreSQL + Backend API)` (نام جداول کلیدی، فیلدهای اصلی، روابط، تراکنش‌های جلوگیری از تداخل و اندپوینت‌های REST)',
    '  5. `## امنیت، احراز هویت و مقیاس‌پذیری` (کنترل دسترسی، جداسازی داده کسب‌وکارها/کاربران و اعتبارسنجی)',
    '  6. `## هویت بصری، صفحات کلیدی و تجربه کاربری (UI/UX & Motion)` (پالت رنگی پیشنهادی، چیدمان دسکتاپ/موبایل، لیست صفحات و کامپوننت‌ها و میکروتعامل‌های Framer Motion)',
    '  7. `## نقشه گام‌به‌گام پیاده‌سازی و معیارهای پذیرش` (ترتیب دقیق اجرا از لایه داده تا UI و سناریوهای تست کیفیت)',
    '- Output ONLY the final Markdown plan document (no meta-commentary like "در حال بررسی هستم...").',
    input.webResearchContext ? `\n<verified_web_research>\n${input.webResearchContext}\n</verified_web_research>` : '',
    input.conversationSummary ? `\n<prior_conversation>\n${input.conversationSummary}\n</prior_conversation>` : '',
    `\n<user_request>\n${input.userPrompt.trim()}\n</user_request>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildPlanRevisionPrompt(input: { currentPlan: StructuredPlan; revisionFeedback: string }): string {
  return [
    'You are CodeArt Principal Product & Software Architect revising an existing implementation plan based on user feedback.',
    'Update and refine the Markdown plan below to incorporate EVERY change, addition, or removal requested by the user while keeping all unaffected sections complete and consistent.',
    'Keep speaking as **CodeArt** in crisp Persian (unless English is requested) and keep **سرور ابری CodeArt (PostgreSQL + Node.js/TypeScript)** as the default infrastructure.',
    'Output ONLY the complete updated Markdown plan document (no meta-commentary).',
    '',
    '<current_plan>',
    input.currentPlan.markdown,
    '</current_plan>',
    '',
    '<user_revision_feedback>',
    input.revisionFeedback.trim(),
    '</user_revision_feedback>',
  ].join('\n');
}

export function parseMarkdownPlanResponse(
  rawText: string,
  originalPrompt: string,
  previousVersion = 0,
): StructuredPlan | null {
  const cleaned = rawText
    .replace(/^```(?:markdown|md)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Guard against short intermediate commentary stubs ("در حال بررسی بنچ‌مارک‌ها هستم...")
  const hasStructure = /^#{1,3}\s+/m.test(cleaned) || /^\s*[-*1-9][.)]?\s+/m.test(cleaned);

  if (cleaned.length < 220 || !hasStructure) {
    return null;
  }

  const headingMatch = cleaned.match(/^#\s+(.+)$/m);

  const title = headingMatch ? headingMatch[1].replace(/[*_`]/g, '').trim().slice(0, 120) : `پلن اجرایی CodeArt`;

  return {
    id: `plan-${Date.now()}`,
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
    '',
    'درخواست اصلی کاربر:',
    plan.originalPrompt.trim(),
    '',
    'پلن نهایی تأییدشده توسط کاربر (دقیقاً مطابق همین معماری، جداول، صفحات و گام‌ها پیاده‌سازی کن):',
    plan.markdown,
    '',
    'اکنون بدون پرسیدن سؤال اضافه، تمام بخش‌های این پلن تأییدشده را به‌صورت کامل، ماژولار، زیبا، با انیمیشن‌های روان و بدون خطا پیاده‌سازی کن.',
  ].join('\n');
}
