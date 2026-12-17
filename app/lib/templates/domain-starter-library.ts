import { buildGeneralAppFile, getCodeArtStarterBaseFiles, type StarterTemplateFile } from './codeart-shadcn-starter';
import {
  buildBookingFiles,
  buildContentPlatformFiles,
  buildEcommerceFiles,
  buildInternalToolFiles,
  buildLandingPageFiles,
  buildPortfolioFiles,
  buildSaasDashboardFiles,
} from './domain-app-templates';

/**
 * Domain-aware starter library.
 *
 * Lovable-grade product behavior: the workspace skeleton is chosen from the
 * semantic domain of the user's prompt, so an online shop never starts from a
 * dashboard shell. Detection is deterministic, offline and bilingual; when no
 * domain reaches the confidence threshold the general starter is used.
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

  /** Injected into build prompts so every engine (API and CLI) shapes the same skeleton. */
  structureDirective: string;
}

export const DOMAIN_META: Record<ProjectDomain, DomainMeta> = {
  saas_dashboard: {
    id: 'saas_dashboard',
    labelFa: 'داشبورد و پنل SaaS',
    labelEn: 'SaaS Dashboard',
    structureDirective:
      'Project domain: dashboard/admin product. Structure: persistent sidebar navigation, KPI summary cards computed from real state, one live data table with search + filters, one chart panel, working dark/light theme toggle.',
  },
  ecommerce: {
    id: 'ecommerce',
    labelFa: 'فروشگاه آنلاین',
    labelEn: 'E-commerce Store',
    structureDirective:
      'Project domain: online store. Structure: product catalog with category filters and search, product cards with price/availability states, a working cart (add/increase/decrease/remove with totals), checkout confirmation flow, currency formatting for the user locale.',
  },
  landing_page: {
    id: 'landing_page',
    labelFa: 'صففر فرود و معرفی محصول',
    labelEn: 'Landing / Marketing Page',
    structureDirective:
      'Project domain: marketing landing page. Structure: strong hero with one primary CTA wired to a real action, feature grid, pricing section with a working monthly/yearly toggle, FAQ accordion, footer. Visual identity must be distinctive, not a generic centered hero trio.',
  },
  portfolio: {
    id: 'portfolio',
    labelFa: 'نمونه‌کار و شخصی',
    labelEn: 'Portfolio / Personal Site',
    structureDirective:
      'Project domain: portfolio site. Structure: intro, filterable project grid (tag filters wired to state), project cards with external links, validated contact form with success feedback.',
  },
  internal_tool: {
    id: 'internal_tool',
    labelFa: 'ابزار داخلی و تیمی',
    labelEn: 'Internal Tool / CRM',
    structureDirective:
      'Project domain: internal team tool. Structure: master list + detail pane, working search and status filters, create-record dialog with validation, status changes persisted in app state and reflected everywhere.',
  },
  booking_app: {
    id: 'booking_app',
    labelFa: 'رزرو و نوبت‌دهی',
    labelEn: 'Booking / Scheduling',
    structureDirective:
      'Project domain: booking flow. Structure: a visible step sequence (service → day → time slot → details → confirm), selectable days generated from the real calendar, slot availability states, confirm dialog summarizing the selection, honest disabled states.',
  },
  content_platform: {
    id: 'content_platform',
    labelFa: 'محتوا و مقالات',
    labelEn: 'Content / Blog Platform',
    structureDirective:
      'Project domain: content site. Structure: article feed with search and tag filters, readable article detail (author, date, computed reading time), empty state for no results.',
  },
  general: {
    id: 'general',
    labelFa: 'عمومی',
    labelEn: 'General',
    structureDirective:
      'Project domain: general application. Derive the structure directly from the user request; do not force dashboard/store conventions that were not asked for.',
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
      { pattern: /(?:محصول|خرید|پرداخت|سفارش|تسویه|\bproduct\b|\bcart\b|\bpricing plan sell\b)/i, weight: 2 },
      { pattern: /(?:\bshop\b|\bbuy\b|\border\b|\bseller\b|\bmerchant\b|کالای|کالا)/i, weight: 1 },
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

export function detectProjectDomain(prompt: string): ProjectDomain {
  const clean = prompt.trim();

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

export interface DomainStarterOptions {
  domain: ProjectDomain;
  rtl?: boolean;
  title?: string;
}

const DOMAIN_BUILDERS: Record<
  Exclude<ProjectDomain, 'general'>,
  (o: { rtl: boolean; title: string }) => StarterTemplateFile[]
> = {
  saas_dashboard: buildSaasDashboardFiles,
  ecommerce: buildEcommerceFiles,
  landing_page: buildLandingPageFiles,
  portfolio: buildPortfolioFiles,
  internal_tool: buildInternalToolFiles,
  booking_app: buildBookingFiles,
  content_platform: buildContentPlatformFiles,
};

/**
 * Returns the full file set for a domain: shared infrastructure from the
 * CodeArt starter base + a domain-shaped application shell. `general` keeps
 * the plain starter App so existing behavior is preserved exactly.
 */
export function getDomainStarterFiles(options: DomainStarterOptions): StarterTemplateFile[] {
  const rtl = options.rtl ?? true;
  const title = (options.title || (rtl ? 'اپلیکیشن CodeArt' : 'CodeArt App')).replace(/[<>]/g, '').slice(0, 80);
  const base = getCodeArtStarterBaseFiles({ rtl, title });
  const builder = DOMAIN_BUILDERS[options.domain as Exclude<ProjectDomain, 'general'>];

  if (!builder) {
    return [...base, buildGeneralAppFile({ rtl, title })];
  }

  return [...base, ...builder({ rtl, title })];
}
