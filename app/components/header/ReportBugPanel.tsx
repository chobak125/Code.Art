import * as Dialog from '@radix-ui/react-dialog';
import { Bug, Download, Send, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'react-toastify';

interface ReportBugPanelProps {
  open: boolean;
  onClose: () => void;
}

export function ReportBugPanel({ open, onClose }: ReportBugPanelProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!title.trim() || !description.trim()) {
      toast.error('لطفاً عنوان و شرح مشکل را وارد کنید.');
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch('/api/bug-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          includeEnvironmentInfo: true,
          environmentInfo: {
            browser: navigator.userAgent,
            screenResolution: `${window.screen.width}x${window.screen.height}`,
          },
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'ارسال گزارش با خطا مواجه شد.');
      }

      toast.success('گزارش شما با موفقیت ثبت شد.');
      setTitle('');
      setDescription('');
      onClose();
    } catch (error) {
      toast.info(
        error instanceof Error
          ? `${error.message} می‌توانید فایل لاگ عیب‌یابی را دریافت کنید.`
          : 'می‌توانید فایل لاگ عیب‌یابی را دریافت کنید.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadDebugLog = async () => {
    try {
      const { downloadDebugLog } = await import('~/utils/debugLogger');
      await downloadDebugLog();
      toast.success('فایل گزارش عیب‌یابی آماده شد.');
    } catch {
      toast.error('دریافت فایل عیب‌یابی ناموفق بود.');
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-md transition-opacity data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          dir="rtl"
          className="fixed inset-y-0 start-0 z-[1001] flex w-full flex-col border-e border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary shadow-2xl outline-none sm:inset-y-3 sm:start-3 sm:w-[min(640px,80vw)] sm:rounded-xl sm:border"
        >
          <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-bolt-elements-borderColor px-5 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bolt-elements-background-depth-3 text-bolt-elements-item-contentAccent">
                <Bug className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="truncate text-sm font-semibold">گزارش خطا</Dialog.Title>
                <Dialog.Description className="truncate text-xs text-bolt-elements-textSecondary">
                  به بهبود کیفیت CodeArt کمک کنید
                </Dialog.Description>
              </div>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="بستن پنجره گزارش خطا"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-bolt-elements-textSecondary transition-colors hover:bg-bolt-elements-background-depth-2 hover:text-bolt-elements-textPrimary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              >
                <X className="h-5 w-5" />
              </button>
            </Dialog.Close>
          </header>

          <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto p-6 sm:p-8">
            <div>
              <label htmlFor="bug-title" className="mb-1.5 block text-sm font-medium">
                عنوان مشکل
              </label>
              <input
                id="bug-title"
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="خلاصه کوتاهی از خطای مشاهده‌شده بنویسید"
                className="w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3.5 py-2.5 text-sm text-bolt-elements-textPrimary outline-none focus:border-bolt-elements-borderColorActive"
              />
            </div>

            <div className="flex flex-1 flex-col">
              <label htmlFor="bug-desc" className="mb-1.5 block text-sm font-medium">
                شرح دقیق و مراحل بروز خطا
              </label>
              <textarea
                id="bug-desc"
                rows={6}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="چه کاری انجام دادید و چه خطایی رخ داد؟"
                className="w-full flex-1 resize-none rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3.5 py-2.5 text-sm text-bolt-elements-textPrimary outline-none focus:border-bolt-elements-borderColorActive"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handleDownloadDebugLog}
                className="inline-flex items-center gap-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-4 py-2 text-xs font-medium text-bolt-elements-textSecondary transition-colors hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary"
              >
                <Download className="h-4 w-4" />
                دریافت فایل لاگ عیب‌یابی
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-accent-500 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-600 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {submitting ? 'در حال ارسال...' : 'ثبت گزارش'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
