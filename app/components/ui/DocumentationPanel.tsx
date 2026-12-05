import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Code2, Cpu, FolderGit2, Terminal, X } from 'lucide-react';

interface DocumentationPanelProps {
  open: boolean;
  onClose: () => void;
}

const GUIDE_SECTIONS = [
  {
    icon: Cpu,
    title: 'انتخاب حالت گفتگو (Agent یا پرسش‌وپاسخ)',
    body: 'در حالت «عامل هوشمند (Agent)»، CodeArt برنامه اجرایی می‌چیند، فایل‌ها را ویرایش می‌کند و دستورات را اجرا و بررسی می‌کند. در حالت «گفتگو (Discuss)» می‌توانید بدون تغییر فایل‌ها درباره معماری و ایده مشورت کنید.',
  },
  {
    icon: Code2,
    title: 'زبان رابط فارسی و زبان سایت خروجی',
    body: 'محیط کاری CodeArt فارسی و راست‌چین است؛ اما زبان پروژه ساخته‌شده به درخواست شما بستگی دارد. اگر بخواهید سایت انگلیسی یا دوزبانه ساخته شود، کافی است در پیام خود بنویسید تا خروجی دقیقاً با همان زبان و چیدمان تولید شود.',
  },
  {
    icon: Terminal,
    title: 'میز کار: کد، تغییرات و پیش‌نمایش زنده',
    body: 'در پنل سمت چپ می‌توانید فایل‌ها را در ویرایشگر کد ببینید، تغییرات خط‌به‌خط را بررسی کنید، پیش‌نمایش زنده اپلیکیشن را ببینید و با ابزار انتخاب المان، بخش‌های صفحه را مستقیم اصلاح کنید.',
  },
  {
    icon: FolderGit2,
    title: 'ورود پروژه، گیت و خروجی ZIP',
    body: 'می‌توانید پروژه جدید بسازید، پوشه یا فایل ZIP وارد کنید، یا مخزن GitHub و GitLab را متصل کرده و کد نهایی را مستقیماً همگام‌سازی یا دریافت کنید.',
  },
];

export function DocumentationPanel({ open, onClose }: DocumentationPanelProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-md transition-opacity data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          dir="rtl"
          className="fixed inset-y-0 start-0 z-[1001] flex w-full flex-col border-e border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary shadow-2xl outline-none sm:inset-y-3 sm:start-3 sm:w-[min(860px,85vw)] sm:rounded-xl sm:border"
        >
          <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-bolt-elements-borderColor px-5 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bolt-elements-background-depth-3 text-bolt-elements-item-contentAccent">
                <BookOpen className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="truncate text-sm font-semibold">راهنمای کار با CodeArt</Dialog.Title>
                <Dialog.Description className="truncate text-xs text-bolt-elements-textSecondary">
                  مستندات داخلی و راهنمای سریع محیط توسعه هوشمند
                </Dialog.Description>
              </div>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="بستن راهنما"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-bolt-elements-textSecondary transition-colors hover:bg-bolt-elements-background-depth-2 hover:text-bolt-elements-textPrimary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              >
                <X className="h-5 w-5" />
              </button>
            </Dialog.Close>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto p-6 sm:p-8">
            <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5">
              <h3 className="text-base font-semibold text-bolt-elements-textPrimary">
                به محیط توسعه CodeArt خوش آمدید
              </h3>
              <p className="mt-2 text-sm leading-7 text-bolt-elements-textSecondary">
                CodeArt دستیار هوشمند ساخت اپلیکیشن‌های وب است. درخواست خود را به فارسی یا انگلیسی بنویسید تا ساختار
                پروژه، کدها، پیش‌نمایش و ابزارهای لازم به‌صورت خودکار آماده شوند.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {GUIDE_SECTIONS.map((section) => {
                const Icon = section.icon;
                return (
                  <div
                    key={section.title}
                    className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5"
                  >
                    <div className="mb-3 flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-bolt-elements-background-depth-3 text-bolt-elements-item-contentAccent">
                        <Icon className="h-4 w-4" />
                      </div>
                      <h4 className="text-sm font-semibold text-bolt-elements-textPrimary">{section.title}</h4>
                    </div>
                    <p className="text-xs leading-6 text-bolt-elements-textSecondary">{section.body}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
