export type RuleSkillKind = 'rule' | 'skill';
export type RuleSkillScope = 'account' | 'project';

export interface RuleSkillItem {
  id: string;
  kind: RuleSkillKind;
  scope: RuleSkillScope;
  projectId: string | null;
  name: string;
  slug: string;
  description: string;
  content: string;
  enabled: boolean;
  alwaysApply: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RuleSkillTemplate {
  key: string;
  kind: RuleSkillKind;
  name: string;
  description: string;
  content: string;
  alwaysApply: boolean;
}

export function toRuleSkillSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return cleaned || 'custom-skill';
}

export function isSkillTriggered(skill: RuleSkillItem, userMessage?: string): boolean {
  if (!skill.enabled) {
    return false;
  }

  if (skill.alwaysApply) {
    return true;
  }

  if (!userMessage) {
    return false;
  }

  const lower = userMessage.toLowerCase();
  const slug = skill.slug.toLowerCase();
  const nameLower = skill.name.trim().toLowerCase();

  return (
    (slug.length >= 2 && (lower.includes(`/${slug}`) || lower.includes(`@${slug}`))) ||
    (nameLower.length >= 3 && (lower.includes(`@${nameLower}`) || lower.includes(`/${nameLower}`)))
  );
}

/**
 * Compiles all active Rules (account + current project) and Skills (alwaysApply or
 * triggered + directory index for on-demand skills) just like Lovable's Project Knowledge.
 */
export function compileRulesAndSkillsPrompt(input: {
  items: RuleSkillItem[];
  projectId?: string;
  userMessage?: string;
}): string {
  const targetProjectId = (input.projectId || 'default').trim() || 'default';

  const applicable = input.items.filter((item) => {
    if (!item.enabled) {
      return false;
    }

    if (item.scope === 'account') {
      return true;
    }

    return (item.projectId || 'default') === targetProjectId;
  });

  if (applicable.length === 0) {
    return '';
  }

  const rules = applicable.filter((item) => item.kind === 'rule');
  const skills = applicable.filter((item) => item.kind === 'skill');

  const sections: string[] = [];

  if (rules.length > 0) {
    const renderedRules = rules
      .map((rule) => {
        const scopeLabel = rule.scope === 'account' ? 'account' : 'project';
        return `<rule scope="${scopeLabel}" name="${rule.name.replace(/"/g, '&quot;')}">\n${rule.content.trim()}\n</rule>`;
      })
      .join('\n\n');

    sections.push(`### Active User & Project Rules (Must Strictly Follow)\n${renderedRules}`);
  }

  if (skills.length > 0) {
    const activeSkills = skills.filter((skill) => isSkillTriggered(skill, input.userMessage));
    const catalogSkills = skills.filter((skill) => !isSkillTriggered(skill, input.userMessage));

    if (activeSkills.length > 0) {
      const renderedActive = activeSkills
        .map((skill) => {
          const scopeLabel = skill.scope === 'account' ? 'account' : 'project';
          return `<skill scope="${scopeLabel}" name="${skill.name.replace(/"/g, '&quot;')}" slug="/${skill.slug}">\n${
            skill.description ? `Description: ${skill.description}\n\n` : ''
          }${skill.content.trim()}\n</skill>`;
        })
        .join('\n\n');

      sections.push(`### Active Specialized Skills\n${renderedActive}`);
    }

    if (catalogSkills.length > 0) {
      const catalogList = catalogSkills
        .map(
          (skill) =>
            `- /${skill.slug} (${skill.name}): ${skill.description || skill.content.slice(0, 140).replace(/\s+/g, ' ')}`,
        )
        .join('\n');

      sections.push(
        `### Available On-Demand Skills (Apply when user request matches or invokes /slug)\n${catalogList}`,
      );
    }
  }

  if (sections.length === 0) {
    return '';
  }

  return `<codeart_rules_and_skills>\n${sections.join('\n\n')}\n</codeart_rules_and_skills>`;
}

export const BUILTIN_RULE_SKILL_TEMPLATES: RuleSkillTemplate[] = [
  {
    key: 'clean-ts-architecture',
    kind: 'rule',
    name: 'معماری تمیز و تایپ‌اسکریپت سخت‌گیرانه',
    description: 'الزام به کدنویسی ماژولار، پرهیز از تکرار منطق و استفاده از تایپ‌های دقیق TypeScript',
    alwaysApply: true,
    content: [
      '- همیشه از TypeScript با تایپ‌های دقیق استفاده کن و از `any` پرهیز کن.',
      '- کامپوننت‌ها را کوچک، تک‌وظیفه‌ای و قابل استفاده مجدد طراحی کن.',
      '- منطق تکراری را در helper یا هوک مشترک استخراج کن.',
      '- برای تمام خطاهای شبکه و حالت‌های خالی (Loading / Empty / Error State) رابط کاربری واضح بساز.',
    ].join('\n'),
  },
  {
    key: 'adaptive-visual-identity-skill',
    kind: 'skill',
    name: 'هویت بصری پویا و ضدکلیشه (تنوع طراحی)',
    description: 'طراحی پالت رنگی، چیدمان و شخصیت بصری منحصربه‌فرد متناسب با موضوع هر پروژه تا طرح‌ها تکراری نشوند',
    alwaysApply: true,
    content: [
      'برای جلوگیری از یکسان و کلیشه‌ای شدن ظاهر پروژه‌ها:',
      '1. قبل از پیاده‌سازی، یک هویت بصری اختصاصی متناسب با دامنه پروژه انتخاب کن (پالت رنگی معنایی، میزان گردی گوشه‌ها، نوع پس‌زمینه و کنتراست، و الگوی چیدمان مثل Bento Grid، Command Terminal، Editorial یا Soft Glass).',
      '2. از ترکیب‌های تکراری و بی‌روح پرهیز کن؛ سلسله‌مراتب تایپوگرافی قوی، فضاهای خالی حساب‌شده، کارت‌های دارای عمق و نورپردازی ظریف (subtle gradients / borders) بساز.',
      '3. رنگ‌ها را از طریق متغیرهای CSS در `src/index.css` تعریف کن تا تغییر تم و ویرایش‌های بعدی کاربر کاملاً ساده و یکپارچه باشد.',
    ].join('\n'),
  },
  {
    key: 'living-motion-ui-skill',
    kind: 'skill',
    name: 'انیمیشن و میکروتعامل‌های زنده (Framer Motion)',
    description: 'افزودن انیمیشن‌های روان، ترنزیشن تب‌ها، ورود نرم کارت‌ها و میکروتعامل‌های مدرن به رابط کاربری',
    alwaysApply: true,
    content: [
      'برای زنده، روان و مدرن شدن رابط کاربری (در سطح Lovable):',
      '1. از `framer-motion` (در `package.json` موجود است) برای ورود نرم بخش‌ها (`initial` / `animate` با `staggerChildren` ملایم)، ترنزیشن تب‌ها (`layoutId`) و باز و بسته شدن روان Drawer/Modal با `AnimatePresence` استفاده کن.',
      '2. میکروتعامل‌های ظریف روی دکمه‌ها، کارت‌ها و ردیف‌های جدول (hover lift، active scale، تغییر نرم وضعیت سوییچ‌ها و هایلایت تغییر اعداد زنده) اضافه کن.',
      '3. انیمیشن‌ها باید سریع (۱۵۰ تا ۳۰۰ میلی‌ثانیه)، حرفه‌ای و بدون شلوغ‌کاری باشند و عملکرد صفحه را کند نکنند.',
    ].join('\n'),
  },
  {
    key: 'smart-discovery-clarify-skill',
    kind: 'skill',
    name: 'تحلیل و شفاف‌سازی هوشمند قبل از ساخت',
    description: 'پرسیدن ۲ تا ۳ سؤال کلیدی و قابل‌کلیک برای پرامپت‌های کوتاه و کلی پیش از شروع کدنویسی',
    alwaysApply: true,
    content: [
      'وقتی درخواست کاربر کوتاه یا کلی است، پیش از شروع ساخت روی هدف اصلی، مخاطب، سبک بصری و امکانات کلیدی شفاف‌سازی انجام می‌شود و سپس بر اساس پاسخ کاربر معماری دقیق پیاده‌سازی می‌گردد.',
    ].join('\n'),
  },
  {
    key: 'persian-rtl-modern-ui',
    kind: 'rule',
    name: 'رابط کاربری فارسی RTL و طراحی مدرن',
    description: 'رعایت چیدمان راست‌به‌چپ، فونت فارسی استاندارد و کنتراست حرفه‌ای',
    alwaysApply: true,
    content: [
      '- تمام متن‌های رابط کاربری، دکمه‌ها و پیام‌ها را به فارسی روان و استاندارد بنویس (مگر کاربر انگلیسی بخواهد).',
      '- از جهت `dir="rtl"` و ویژگی‌های منطقی CSS (`ms-`, `me-`, `ps-`, `pe-`) استفاده کن.',
      '- اعداد کدها، آدرس‌ها و مقادیر فنی/دلاری را با `dir="ltr"` نمایش بده.',
      '- از رنگ‌بندی مدرن، فاصله‌گذاری متعادل و طراحی کاملاً ریسپانسیو برای موبایل و دسکتاپ استفاده کن.',
    ].join('\n'),
  },
  {
    key: 'security-validation-rule',
    kind: 'rule',
    name: 'امنیت و اعتبارسنجی ورودی‌ها',
    description: 'جلوگیری از نشت کلیدها، اعتبارسنجی Zod و محافظت از مسیرهای سرور',
    alwaysApply: true,
    content: [
      '- هرگز کلید API، رمز عبور یا توکن را در کد کلاینت یا پاسخ‌ها قرار نده.',
      '- تمام ورودی‌های API را قبل از اجرا با Zod اعتبارسنجی کن.',
      '- دسترسی‌های حساس را در سمت سرور بررسی و محدود کن.',
    ].join('\n'),
  },
  {
    key: 'crypto-trading-dashboard-skill',
    kind: 'skill',
    name: 'طراح داشبورد ترید و سیگنال مالی',
    description: 'ساخت پنل‌های حرفه‌ای اسپات/فیوچرز، نمودار قیمت، واچ‌لیست، ریسک به ریوارد و جدول سفارش‌ها',
    alwaysApply: false,
    content: [
      'هنگام طراحی یا پیاده‌سازی پنل ترید و سیگنال رمزارز:',
      '1. جداسازی کامل داده‌ها و محاسبات اسپات (Spot) و فیوچرز (Futures) با نمایش اهرم (Leverage)، لیکوییدیشن و مدیریت ریسک.',
      '2. نمایش کارت سیگنال شامل: جفت ارز، تایم‌فریم، جهت (Long/Short یا Buy/Sell)، نقطه ورود، حد سود (TP1/TP2/TP3)، حد ضرر (SL) و نسبت R:R.',
      '3. چیدمان حرفه‌ای مشابه صرافی‌ها با تم تیره خوانا، فیلتر بر اساس نماد/استراتژی و واچ‌لیست زنده.',
      '4. اگر API زنده متصل نیست، معماری داده تمیز + منبع قابل تعویض (مثل Binance Public REST / WebSocket) با وضعیت اتصال واضح بساز.',
    ].join('\n'),
  },
  {
    key: 'ecommerce-store-skill',
    kind: 'skill',
    name: 'ساخت فروشگاه اینترنتی و سبد خرید',
    description: 'طراحی کاتالوگ محصول، فیلتر پیشرفته، سبد خرید ماندگار و فرآیند تسویه حساب',
    alwaysApply: false,
    content: [
      'هنگام ساخت فروشگاه یا پنل فروش آنلاین:',
      '1. صفحه لیست محصولات با فیلتر دسته‌بندی، بازه قیمت، مرتب‌سازی و جستجوی آنی بساز.',
      '2. سبد خرید پایدار با محاسبه تخفیف، مالیات، هزینه ارسال و دکمه‌های افزایش/کاهش تعداد پیاده‌سازی کن.',
      '3. صفحه جزئیات محصول شامل گالری، انتخاب تنوع (رنگ/سایز) و نظرات کاربران طراحی کن.',
    ].join('\n'),
  },
  {
    key: 'landing-seo-conversion-skill',
    kind: 'skill',
    name: 'طراح لندینگ‌پیج پرنرخ تبدیل و سئو',
    description: 'طراحی بخش Hero جذاب، ویژگی‌ها، تعرفه‌ها، سوالات متداول و تگ‌های متای سئو',
    alwaysApply: false,
    content: [
      'هنگام طراحی لندینگ‌پیج معرفی محصول یا سرویس:',
      '1. ساختار استاندارد شامل Hero با CTA شفاف، اثبات اجتماعی (Social Proof)، کارت‌های ویژگی‌ها، جدول پلن‌ها و FAQ بساز.',
      '2. سلسله‌مراتب تایپوگرافی دقیق (H1 تک، کنتراست بالا، انیمیشن‌های نرم و سبک) رعایت شود.',
      '3. متا تگ‌های سئو (`title`, `description`, `og:title`) و لینک‌های معنایی استاندارد اضافه شود.',
    ].join('\n'),
  },
];
