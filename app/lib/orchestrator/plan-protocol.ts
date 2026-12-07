export interface PlanSection {
  id: string;
  title: string;
  content: string;
}

export interface StructuredPlan {
  id: string;
  title: string;
  summary: string;
  sections: PlanSection[];
  originalPrompt: string;
}

export function buildPlanGenerationPrompt(input: {
  userPrompt: string;
  conversationSummary?: string;
  webResearchContext?: string;
}): string {
  return [
    'You are CodeArt Senior Principal Product Architect operating in Lovable-style PLAN MODE.',
    'Do NOT write application code yet. Instead, produce a deep, concrete, senior-grade implementation plan tailored specifically to the user request.',
    'INFRASTRUCTURE RULE: CodeArt runs every project on **سرور ابری CodeArt (CodeArt Cloud)** with an isolated Linux container (Node.js/TypeScript backend) and built-in **دیتابیس داخلی PostgreSQL سرور ابری CodeArt**. NEVER propose external `supabase.com` cloud or Firebase as the default.',
    'Return ONLY a valid JSON object matching this exact schema (all human text in natural, crisp Persian unless the user wrote in English):',
    '{',
    '  "title": "عنوان دقیق و حرفه‌ای پروژه",',
    '  "summary": "خلاصه اجرایی ۲ تا ۳ جمله‌ای از هدف، مخاطب و مرز نسخه اول",',
    '  "sections": [',
    '    { "id": "scope", "title": "دامنه نسخه اول و جریان‌های کاربری", "content": "شرح دقیق نقش‌ها، سناریوها و مرز MVP" },',
    '    { "id": "data", "title": "معماری داده و سرور ابری CodeArt (PostgreSQL + Backend)", "content": "جدول‌ها، روابط، اندپوینت‌ها و جلوگیری از خطا/تداخل" },',
    '    { "id": "security", "title": "امنیت، احراز هویت و سطوح دسترسی", "content": "نقش‌ها، اعتبارسنجی ورودی و جداسازی داده‌ها" },',
    '    { "id": "ui", "title": "هویت بصری، صفحات کلیدی و تجربه کاربری (UI/Motion)", "content": "پالت رنگی، چیدمان، صفحات اصلی و میکروتعامل‌ها" },',
    '    { "id": "steps", "title": "مراحل گام‌به‌گام پیاده‌سازی", "content": "ترتیب دقیق اجرا از هسته داده تا رابط کاربری و تست نهایی" }',
    '  ]',
    '}',
    input.webResearchContext ? `\n<web_research>\n${input.webResearchContext}\n</web_research>` : '',
    input.conversationSummary ? `\n<prior_context>\n${input.conversationSummary}\n</prior_context>` : '',
    `\n<user_request>\n${input.userPrompt.trim()}\n</user_request>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseStructuredPlanJson(raw: string, originalPrompt: string): StructuredPlan | null {
  const match = raw.match(/\{[\s\S]*\}/);

  if (!match) {
    return null;
  }

  try {
    const parsed = JSON.parse(match[0]) as Partial<StructuredPlan>;

    if (typeof parsed.title !== 'string' || !Array.isArray(parsed.sections) || parsed.sections.length === 0) {
      return null;
    }

    const sections: PlanSection[] = parsed.sections
      .filter((s) => s && typeof s.title === 'string' && typeof s.content === 'string')
      .slice(0, 8)
      .map((s, idx) => ({
        id: String(s.id || `sec-${idx + 1}`),
        title: s.title.trim().slice(0, 140),
        content: s.content.trim().slice(0, 2_500),
      }))
      .filter((s) => s.title && s.content);

    if (sections.length === 0) {
      return null;
    }

    return {
      id: `plan-${Date.now()}`,
      title: parsed.title.trim().slice(0, 140),
      summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 600) : '',
      sections,
      originalPrompt,
    };
  } catch {
    return null;
  }
}

export function serializeApprovedPlanToBuildPrompt(plan: StructuredPlan): string {
  const sectionsText = plan.sections.map((s, idx) => `### ${idx + 1}. ${s.title}\n${s.content}`).join('\n\n');

  return [
    `[APPROVED IMPLEMENTATION PLAN — EXECUTE END-TO-END]`,
    `عنوان پروژه: ${plan.title}`,
    plan.summary ? `خلاصه: ${plan.summary}` : '',
    '',
    'درخواست اصلی کاربر:',
    plan.originalPrompt.trim(),
    '',
    'پلن تأییدشده توسط کاربر (دقیقاً مطابق همین مشخصات و گام‌ها پیاده‌سازی کن):',
    sectionsText,
    '',
    'اکنون بدون پرسیدن سؤال اضافه، تمام بخش‌های این پلن تأییدشده را به‌صورت کامل، ماژولار، زیبا و بدون خطا پیاده‌سازی کن.',
  ]
    .filter(Boolean)
    .join('\n');
}
