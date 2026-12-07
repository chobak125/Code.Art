import { AnimatePresence, motion } from 'framer-motion';
import React, { useState } from 'react';
import { workbenchStore } from '~/lib/stores/workbench';
import type { ProgressAnnotation } from '~/types/context';
import { classNames } from '~/utils/classNames';
import { cubicEasingFn } from '~/utils/easings';

export default function ProgressCompilation({ data }: { data?: ProgressAnnotation[] }) {
  const [progressList, setProgressList] = React.useState<ProgressAnnotation[]>([]);
  const [expanded, setExpanded] = useState(true);

  React.useEffect(() => {
    if (!data || data.length === 0) {
      setProgressList([]);
      return;
    }

    const progressMap = new Map<string, ProgressAnnotation>();
    data.forEach((x) => {
      const existingProgress = progressMap.get(x.label);

      if (existingProgress && existingProgress.status === 'complete' && x.status !== 'complete') {
        return;
      }

      progressMap.set(x.label, { ...existingProgress, ...x });
    });

    const newData = Array.from(progressMap.values());
    newData.sort((a, b) => a.order - b.order);
    setProgressList(newData);
  }, [data]);

  if (progressList.length === 0) {
    return <></>;
  }

  const inProgressCount = progressList.filter((item) => item.status === 'in-progress').length;

  const activeSummary =
    inProgressCount > 0
      ? progressList.filter((item) => item.status === 'in-progress').slice(-1)[0]?.message || 'در حال انجام کار...'
      : `مسیر انجام کار (${progressList.length} مرحله تکمیل شد)`;

  return (
    <AnimatePresence>
      <div
        dir="rtl"
        className={classNames(
          'bg-bolt-elements-background-depth-2/95',
          'border border-bolt-elements-borderColor',
          'shadow-md rounded-xl relative w-full max-w-chat mx-auto z-prompt mb-2 overflow-hidden',
        )}
      >
        <div className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3/60 transition-colors">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex flex-1 items-center gap-2 min-w-0 text-start"
          >
            {inProgressCount > 0 ? (
              <span className="i-svg-spinners:90-ring-with-bg text-sm text-bolt-elements-item-contentAccent shrink-0" />
            ) : (
              <span className="i-ph:check-circle-fill text-sm text-emerald-500 shrink-0" />
            )}
            <span className="truncate">{activeSummary}</span>
          </button>
          <div className="flex items-center gap-2 text-[11px] text-bolt-elements-textSecondary shrink-0">
            <button
              type="button"
              onClick={() => {
                workbenchStore.showWorkbench.set(true);
                workbenchStore.selectWorkbenchView('details', { userInitiated: true });
              }}
              className="rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2 py-0.5 text-[11px] font-medium text-bolt-elements-item-contentAccent hover:bg-bolt-elements-item-backgroundAccent transition-colors"
            >
              جزئیات کامل
            </button>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'بستن جزئیات' : 'مشاهده جزئیات'}
              className="p-0.5"
            >
              <span className={expanded ? 'i-ph:caret-up-bold' : 'i-ph:caret-down-bold'} />
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: cubicEasingFn }}
              className="border-t border-bolt-elements-borderColor/70 max-h-64 overflow-y-auto px-2.5 py-1.5 space-y-1"
            >
              {progressList.map((item) => (
                <ProgressItem key={item.label} progress={item} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AnimatePresence>
  );
}

const KIND_ICON: Record<NonNullable<ProgressAnnotation['kind']>, string> = {
  thinking: 'i-ph:sparkle-duotone text-indigo-400',
  read: 'i-ph:eye-duotone text-sky-400',
  edit: 'i-ph:file-code-duotone text-emerald-400',
  audit: 'i-ph:shield-check-duotone text-amber-400',
  info: 'i-ph:globe-duotone text-cyan-400',
  command: 'i-ph:terminal-window text-bolt-elements-textSecondary',
};

const ProgressItem = ({ progress }: { progress: ProgressAnnotation }) => {
  const [diffOpen, setDiffOpen] = useState(false);
  const hasExpandableDiff = Boolean(progress.diffPreview || progress.detail);

  const hasLineStats =
    (typeof progress.addedLines === 'number' && progress.addedLines > 0) ||
    (typeof progress.removedLines === 'number' && progress.removedLines > 0);

  return (
    <div className="rounded-lg border border-transparent hover:border-bolt-elements-borderColor/50 hover:bg-bolt-elements-background-depth-3/40 transition-colors">
      <div
        role={hasExpandableDiff ? 'button' : undefined}
        tabIndex={hasExpandableDiff ? 0 : undefined}
        onClick={() => hasExpandableDiff && setDiffOpen((v) => !v)}
        onKeyDown={(e) => {
          if (hasExpandableDiff && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setDiffOpen((v) => !v);
          }
        }}
        className={classNames(
          'flex items-center justify-between gap-2 px-2 py-1 text-xs',
          hasExpandableDiff ? 'cursor-pointer' : '',
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          {progress.status === 'in-progress' ? (
            <span className="i-svg-spinners:90-ring-with-bg text-xs text-bolt-elements-item-contentAccent shrink-0" />
          ) : progress.kind ? (
            <span className={classNames(KIND_ICON[progress.kind], 'text-sm shrink-0')} />
          ) : (
            <span className="i-ph:check text-xs text-emerald-400 shrink-0" />
          )}
          <span className="truncate text-bolt-elements-textPrimary">{progress.message}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasLineStats && (
            <span dir="ltr" className="inline-flex items-center gap-1 font-mono text-[11px]">
              {typeof progress.addedLines === 'number' && progress.addedLines > 0 && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">+{progress.addedLines}</span>
              )}
              {typeof progress.removedLines === 'number' && progress.removedLines > 0 && (
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-400">-{progress.removedLines}</span>
              )}
            </span>
          )}
          {hasExpandableDiff && (
            <span
              className={classNames(
                'text-[10px] text-bolt-elements-textTertiary',
                diffOpen ? 'i-ph:caret-up-bold' : 'i-ph:caret-down-bold',
              )}
            />
          )}
        </div>
      </div>

      {diffOpen && hasExpandableDiff && (
        <div className="mx-2 mb-2 rounded-md border border-bolt-elements-borderColor/70 bg-bolt-elements-background-depth-1 p-2 text-[11px]">
          {progress.detail && !progress.diffPreview && (
            <p className="whitespace-pre-wrap text-bolt-elements-textSecondary leading-relaxed">{progress.detail}</p>
          )}
          {progress.diffPreview && (
            <pre dir="ltr" className="max-h-48 overflow-auto font-mono text-[11px] leading-5">
              {progress.diffPreview.split('\n').map((line, idx) => (
                <div
                  key={idx}
                  className={classNames(
                    'px-1.5 rounded-sm',
                    line.startsWith('+')
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : line.startsWith('-')
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'text-bolt-elements-textSecondary',
                  )}
                >
                  {line}
                </div>
              ))}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
