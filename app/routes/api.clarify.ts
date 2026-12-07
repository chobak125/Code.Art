import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { withSecurity } from '~/lib/security';

export interface DiscoveryQuestion {
  id: string;
  question: string;
  options: string[];
  multiSelect?: boolean;
}

export interface DiscoveryPlan {
  needsClarification: boolean;
  understanding: string;
  questions: DiscoveryQuestion[];
}

const clarifySchema = z.object({
  prompt: z.string().trim().min(1).max(20_000),
});

export function buildSmartDiscoveryPlan(prompt: string): DiscoveryPlan {
  const clean = prompt.trim();

  // If the user already wrote a detailed multi-line specification (> 280 chars or bullet list), build immediately
  if (clean.length > 280 || /\n\s*[-*1-9]/.test(clean)) {
    return {
      needsClarification: false,
      understanding: '',
      questions: [],
    };
  }

  const isCrypto = /(?:سیگنال|ترید|رمزارز|صرافی|فیوچرز|اسپات|ارز دیجیتال|crypto|trading|signal)/i.test(clean);
  const isEcommerce = /(?:فروشگاه|سبد خرید|محصول|سفارش|shop|store|ecommerce)/i.test(clean);
  const isDashboard = /(?:پنل|داشبورد|مدیریت|گزارش|crm|admin|dashboard)/i.test(clean);

  if (isCrypto) {
    return {
      needsClarification: true,
      understanding:
        'می‌خواهید یک پنل حرفه‌ای سیگنال معاملاتی رمزارز (اسپات و فیوچرز) با تحلیل تکنیکال، نمودار و مدیریت موقعیت‌ها بسازیم.',
      questions: [
        {
          id: 'visual-style',
          question: 'سبک و حس بصری پنل چطور باشد؟',
          options: [
            'ترمینال حرفه‌ای تیره (مثل TradingView / Binance)',
            'مدرن و زنده با افکت شیشه‌ای و انیمیشن نرم',
            'مینیمال و تمیز (تم روشن و تیره همزمان)',
          ],
        },
        {
          id: 'data-source',
          question: 'منبع قیمت و داده‌های بازار چطور باشد؟',
          options: ['داده زنده از API عمومی صرافی‌ها (با Fallback امن)', 'داده شبیه‌سازی‌شده سریع برای تست استراتژی'],
        },
        {
          id: 'key-features',
          question: 'کدام قابلیت‌های تکمیلی را از همان ابتدا می‌خواهید؟',
          multiSelect: true,
          options: [
            'ماشین‌حساب مدیریت ریسک و حجم پوزیشن',
            'واچ‌لیست و هشدار قیمتی ماندگار',
            'نمودار کندلی/خطی تعاملی با نقاط ورود و حد سود/ضرر',
            'تفکیک اهرم و نرخ فاندینگ در فیوچرز',
          ],
        },
      ],
    };
  }

  if (isEcommerce) {
    return {
      needsClarification: true,
      understanding: 'می‌خواهید یک فروشگاه اینترنتی کامل با تجربه خرید روان، فیلتر محصولات و سبد خرید بسازیم.',
      questions: [
        {
          id: 'visual-style',
          question: 'حال‌وهوای طراحی فروشگاه چطور باشد؟',
          options: [
            'لوکس و مدرن با تایپوگرافی شاخص',
            'مینیمال و سریع با تمرکز روی تصاویر محصول',
            'پرانرژی با کارت‌های Bento و انیمیشن‌های زنده',
          ],
        },
        {
          id: 'key-features',
          question: 'کدام امکانات را در نسخه اول اضافه کنیم؟',
          multiSelect: true,
          options: [
            'فیلتر پیشرفته دسته‌بندی، قیمت و جستجوی آنی',
            'سبد خرید کشویی با کد تخفیف',
            'صفحه جزئیات محصول با انتخاب رنگ/سایز',
            'علاقه‌مندی‌ها و مقایسه محصولات',
          ],
        },
      ],
    };
  }

  if (isDashboard) {
    return {
      needsClarification: true,
      understanding: 'می‌خواهید یک پنل مدیریتی و تحلیلی مدرن با نمودارها، جداول تعاملی و تجربه کاربری روان بسازیم.',
      questions: [
        {
          id: 'visual-style',
          question: 'سبک طراحی داشبورد کدام باشد؟',
          options: [
            'Bento Grid مدرن با انیمیشن‌های نرم',
            'مینیمال حرفه‌ای (شبیه Linear / Stripe)',
            'تیره تحلیلی با کنتراست بالا',
          ],
        },
        {
          id: 'key-features',
          question: 'کدام بخش‌ها در داشبورد اولویت دارند؟',
          multiSelect: true,
          options: [
            'کارت‌های KPI و نمودارهای تعاملی',
            'جدول هوشمند با جستجو، فیلتر و خروجی CSV',
            'دراور جزئیات و افزودن/ویرایش آیتم‌ها',
            'اعلان‌ها و تنظیمات تم تاریک/روشن',
          ],
        },
      ],
    };
  }

  return {
    needsClarification: true,
    understanding: `قصد دارید روی ایده «${clean.slice(0, 80)}» یک وب‌اپلیکیشن کامل، زیبا و کاملاً تعاملی بسازید.`,
    questions: [
      {
        id: 'visual-style',
        question: 'سبک بصری و حس کلی طراحی چطور باشد؟',
        options: [
          'مدرن و زنده با انیمیشن‌های نرم و کارت‌های Bento',
          'مینیمال و تمیز با تمرکز روی خوانایی',
          'تیره و حرفه‌ای با کنتراست بالا',
        ],
      },
      {
        id: 'scope',
        question: 'سطح امکانات نسخه اول چطور باشد؟',
        options: ['محصول کامل با چند بخش، جستجو، فیلتر و ذخیره تنظیمات', 'نسخه سریع و متمرکز (MVP) برای تست ایده'],
      },
    ],
  };
}

export const action = withSecurity(clarifyAction, {
  allowedMethods: ['POST'],
});

async function clarifyAction({ request }: ActionFunctionArgs) {
  try {
    const raw = await readJsonBody(request, { maxBytes: 64 * 1024 });
    const parsed = clarifySchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ needsClarification: false, understanding: '', questions: [] }, { status: 400 });
    }

    const plan = buildSmartDiscoveryPlan(parsed.data.prompt);

    return Response.json(plan);
  } catch {
    return Response.json({ needsClarification: false, understanding: '', questions: [] }, { status: 200 });
  }
}
