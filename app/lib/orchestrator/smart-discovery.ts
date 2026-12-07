export interface DiscoveryQuestion {
  id: string;
  question: string;
  category?: 'product' | 'audience' | 'design' | 'architecture';
  options: string[];
  multiSelect?: boolean;
  allowCustomText?: boolean;
}

export interface DiscoveryPlan {
  needsClarification: boolean;
  understanding: string;
  questions: DiscoveryQuestion[];
}

/**
 * Pure isomorphic check & domain-agnostic fallback for Smart Discovery.
 * No hardcoded assumptions about any specific industry — real domain questions
 * are generated dynamically by the active AI engine in `/api/clarify`.
 */
export function shouldAskDiscoveryQuestions(prompt: string, mode: 'build' | 'plan' | 'discuss'): boolean {
  if (mode === 'discuss') {
    return false;
  }

  const clean = prompt.trim();

  if (clean.length < 6) {
    return false;
  }

  // Already an approved plan or silent auto-heal or detailed bullet spec
  if (
    clean.startsWith('[APPROVED IMPLEMENTATION PLAN') ||
    clean.startsWith('[CODEART SILENT AUTO-HEAL') ||
    clean.length > 420 ||
    /\n\s*[-*1-9]/.test(clean)
  ) {
    return false;
  }

  return true;
}

export function buildSmartDiscoveryPlan(prompt: string): DiscoveryPlan {
  const clean = prompt.trim();

  if (!shouldAskDiscoveryQuestions(clean, 'build')) {
    return {
      needsClarification: false,
      understanding: '',
      questions: [],
    };
  }

  return {
    needsClarification: true,
    understanding: `برای اینکه دقیقاً مطابق نیاز شما طراحی و پیاده‌سازی شود، چند سؤال کوتاه درباره جزئیات «${clean.slice(0, 75)}${clean.length > 75 ? '...' : ''}» می‌پرسم.`,
    questions: [
      {
        id: 'audience-market',
        category: 'audience',
        question: 'مخاطب اصلی و بازار هدف این محصول کدام است؟',
        options: [
          'بازار ایران (فارسی، تقویم شمسی، تومان)',
          'بازار بین‌المللی (انگلیسی، تقویم میلادی، دلار)',
          'دوزبانه (فارسی و انگلیسی)',
        ],
        allowCustomText: true,
      },
      {
        id: 'design-vibe',
        category: 'design',
        question: 'چه هویت بصری و حس طراحی را ترجیح می‌دهید؟',
        options: [
          'مدرن، روشن و مینیمال با فضای تنفس بالا',
          'حرفه‌ای و تیره با کنتراست بالا و حس ابزار تخصصی',
          'زنده و پویا با کارت‌های Bento و انیمیشن‌های نرم',
        ],
        allowCustomText: true,
      },
      {
        id: 'architecture-scope',
        category: 'architecture',
        question: 'ساختار فنی و سطح امکانات نسخه اول چطور باشد؟',
        multiSelect: true,
        options: [
          'ذخیره‌سازی دائمی روی سرور ابری CodeArt (PostgreSQL)',
          'ورود کاربران و سطوح دسترسی مجزا',
          'پنل مدیریت با گزارش‌ها و نمودار تعاملی',
          'نسخه سریع و متمرکز (MVP) برای تست اولیه',
        ],
        allowCustomText: true,
      },
    ],
  };
}
