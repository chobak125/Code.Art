import { getCodeArtShadcnStarterFiles, type StarterTemplateFile } from './codeart-shadcn-starter';

/**
 * Domain-aware starter library.
 *
 * The detected semantic domain decides **what the model is told to build** (see
 * `./domain-blueprints`), never **what files get written into the workspace**.
 * Seeding an invented catalog or fake records made every project start from the
 * same boilerplate and kept that fiction as its data layer, so the starter is
 * deliberately infrastructure-only for every domain.
 */

export type ProjectDomain =
  | 'saas_dashboard'
  | 'ecommerce'
  | 'landing_page'
  | 'portfolio'
  | 'internal_tool'
  | 'booking_app'
  | 'content_platform'
  | 'general';

export interface DomainMeta {
  id: ProjectDomain;
  labelFa: string;
  labelEn: string;
}

export const DOMAIN_META: Record<ProjectDomain, DomainMeta> = {
  saas_dashboard: {
    id: 'saas_dashboard',
    labelFa: 'داشبورد و پنل SaaS',
    labelEn: 'SaaS Dashboard',
  },
  ecommerce: {
    id: 'ecommerce',
    labelFa: 'فروشگاه آنلاین',
    labelEn: 'E-commerce Store',
  },
  landing_page: {
    id: 'landing_page',
    labelFa: 'صففر فرود و معرفی محصول',
    labelEn: 'Landing / Marketing Page',
  },
  portfolio: {
    id: 'portfolio',
    labelFa: 'نمونه‌کار و شخصی',
    labelEn: 'Portfolio / Personal Site',
  },
  internal_tool: {
    id: 'internal_tool',
    labelFa: 'ابزار داخلی و تیمی',
    labelEn: 'Internal Tool / CRM',
  },
  booking_app: {
    id: 'booking_app',
    labelFa: 'رزرو و نوبت‌دهی',
    labelEn: 'Booking / Scheduling',
  },
  content_platform: {
    id: 'content_platform',
    labelFa: 'محتوا و مقالات',
    labelEn: 'Content / Blog Platform',
  },
  general: {
    id: 'general',
    labelFa: 'عمومی',
    labelEn: 'General',
  },
};

interface DomainSignal {
  pattern: RegExp;
  weight: number;
}

/*
 * Weighted bilingual signals. Strong words (exact domain nouns) score 3,
 * supporting words score 1-2. A domain wins only with a score of >= 3 so
 * ambiguous prompts safely fall back to the general starter.
 */
const DOMAIN_SIGNALS: Array<{ domain: Exclude<ProjectDomain, 'general'>; signals: DomainSignal[] }> = [
  {
    domain: 'ecommerce',
    signals: [
      { pattern: /(?:فروشگاه|سبد خرید|checkout|ecommerce|\bstore\b)/i, weight: 3 },
      { pattern: /(?:محصول|خرید|فروش|پرداخت|سفارش|تسویه|\bproduct\b|\bcart\b|\bpricing plan sell\b)/i, weight: 2 },
      { pattern: /(?:\bshop\b|\bbuy\b|\border\b|\bseller\b|\bmerchant\b|کالای|کالا|قطعه|کاتالوگ)/i, weight: 1 },
    ],
  },
  {
    domain: 'booking_app',
    signals: [
      { pattern: /(?:رزرو|نوبت|وقت ملاقات|booking|reserve|appointment|\bschedule\b)/i, weight: 3 },
      { pattern: /(?:نوبت‌دهی|ساعت کاری|تقویم|slot|calend|\bdate\s*pick)/i, weight: 2 },
      { pattern: /(?:مراجعه|ویزیت|جلسه|rsvp|\benroll\b)/i, weight: 1 },
    ],
  },
  {
    domain: 'saas_dashboard',
    signals: [
      { pattern: /(?:داشبورد|پنل مدیریت|پنل کاربری|dashboard|\bsaas\b|مدیریت سازمانی)/i, weight: 3 },
      { pattern: /(?:گزارش[\u200c\s]?گیری|تحلیل|kpi|آمار|نمودار|مدیریت کاربر|analytics|metrics)/i, weight: 2 },
      { pattern: /(?:\badmin\b|پنل|مشتریان|crm|subscription|اشتراک)/i, weight: 1 },
    ],
  },
  {
    domain: 'internal_tool',
    signals: [
      { pattern: /(?:ابزار داخلی|تیکت|پیگیری کار|work ?order|ticket|\bcrm\b|\berp\b|internal tool)/i, weight: 3 },
      { pattern: /(?:kanban|کانبان|مدیریت تسک|task manag|todo|لیست کار|approval|تایید کار)/i, weight: 2 },
      { pattern: /(?:\bworkflow\b|فرآیند سازمانی|work ?flow|\binventory\b|انبار)/i, weight: 1 },
    ],
  },
  {
    domain: 'content_platform',
    signals: [
      { pattern: /(?:وبلاگ|مجله|پلتفرم محتوا|خبرنامه|\bblog\b|magazine|newsletter|article platform)/i, weight: 3 },
      { pattern: /(?:مقاله|\bpost\b|\bcontent\b|cms|publish|انتشار\s*مطلب|\bposts\b)/i, weight: 2 },
      { pattern: /(?:نویسنده|دسته‌بندی موضوع|\bwriter\b|\bleditor\b)/i, weight: 1 },
    ],
  },
  {
    domain: 'portfolio',
    signals: [
      { pattern: /(?:نمونه[\u200c\s]?کار|پورتفولیو|portfolio|\bcv\b|رزومه)/i, weight: 3 },
      { pattern: /(?:\bpersonal\s*site\b|معرفی\s*خود|freelance|فریلنس|\bbio\b|\babout\s*me\b)/i, weight: 2 },
      { pattern: /(?:گرافیست|عکاس|\bphotographer\b|designer\s*site)/i, weight: 1 },
    ],
  },
  {
    domain: 'landing_page',
    signals: [
      { pattern: /(?:لندینگ|صفحه فرود|landing page|\bhero section\b|صفحه معرفی محصول)/i, weight: 3 },
      { pattern: /(?:کمپین|معرفی محصول|\bmarketing\b|تبلیغات|promotional|\bcampaign\b|پیش\u200cثبت)/i, weight: 2 },
      { pattern: /(?:\bwaitlist\b|\bcta\b|price ?section|تعرفه|قیمت\u200cگذاری)/i, weight: 1 },
    ],
  },
];

/** Ties resolve in this order — more literal/specific domains first. */
const DOMAIN_TIE_ORDER: ProjectDomain[] = [
  'ecommerce',
  'booking_app',
  'content_platform',
  'portfolio',
  'internal_tool',
  'saas_dashboard',
  'landing_page',
];

const DOMAIN_THRESHOLD = 3;

/**
 * Normalizes the text the signals run against: Persian/Arabic letter variants
 * and the ZWNJ that splits most compound Persian words (`می‌شود`, `نوبت‌دهی`).
 * Without this, perfectly on-domain prompts score zero.
 */
function normalizeDomainText(prompt: string): string {
  return prompt
    .replace(/[\u200c\u200f\u200e\u0640]/g, '')
    .replace(/[\u064a\u0643]/g, (ch) => (ch === '\u064a' ? '\u06cc' : '\u06a9'))
    .replace(/[\u0622\u0623\u0625]/g, '\u0627');
}

export function detectProjectDomain(prompt: string): ProjectDomain {
  const clean = normalizeDomainText(prompt.trim());

  if (!clean) {
    return 'general';
  }

  const scores = new Map<ProjectDomain, number>();

  for (const { domain, signals } of DOMAIN_SIGNALS) {
    let score = 0;

    for (const signal of signals) {
      if (signal.pattern.test(clean)) {
        score += signal.weight;
      }
    }

    if (score > 0) {
      scores.set(domain, score);
    }
  }

  let bestDomain: ProjectDomain = 'general';
  let bestScore = DOMAIN_THRESHOLD - 1;

  for (const domain of DOMAIN_TIE_ORDER) {
    const score = scores.get(domain) ?? 0;

    if (score > bestScore) {
      bestScore = score;
      bestDomain = domain;
    }
  }

  return bestDomain;
}

export interface InfraStarterOptions {
  rtl?: boolean;
  title?: string;
}

/**
 * The starter file set: shared infrastructure only — build config, token layer,
 * design-system primitives, theme provider and one neutral application shell.
 *
 * No domain entities, no invented records, no pre-written screens. Everything
 * domain-specific reaches the model as a prompt blueprint through the locked
 * design direction block, so the first real turn designs the product instead of
 * decorating a fixture.
 *
 * There is intentionally **one** starter implementation: this is the
 * domain-library-facing name for the shadcn starter factory, not a copy of it.
 * The signature carries no `domain` on purpose — the domain must not be able to
 * change the seeded files.
 */
export function getInfraStarterFiles(options: InfraStarterOptions = {}): StarterTemplateFile[] {
  return getCodeArtShadcnStarterFiles(options);
}
