import { useStore } from '@nanostores/react';
import { useEffect, useState } from 'react';
import {
  activityTimelineStore,
  formatElapsedDurationFa,
  type ActivityTimelineEntry,
} from '~/lib/stores/activityTimeline';
import { workbenchStore } from '~/lib/stores/workbench';
import { classNames } from '~/utils/classNames';

export function ActivityDetailsPanel() {
  const state = useStore(activityTimelineStore);
  const [activeTab, setActiveTab] = useState<'timeline' | 'changes'>('timeline');
  const [zoomedScreenshot, setZoomedScreenshot] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!state.turnStartedAt || state.turnFinishedAt) {
      return undefined;
    }

    const id = setInterval(() => setNowMs(Date.now()), 1000);

    return () => clearInterval(id);
  }, [state.turnStartedAt, state.turnFinishedAt]);

  const editEntries = state.entries.filter((e) => e.kind === 'edit');
  const elapsedMs = state.turnStartedAt ? (state.turnFinishedAt ?? nowMs) - state.turnStartedAt : 0;

  return (
    <div
      dir="rtl"
      className="flex h-full w-full flex-col bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary"
    >
      {/* Lovable-style Details Top Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/70 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => workbenchStore.selectWorkbenchView('preview', { userInitiated: true })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2.5 py-1 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 transition-colors"
          >
            <span className="i-ph:arrow-right text-xs" />
            <span>بازگشت به پیش‌نمایش</span>
          </button>
          {elapsedMs > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-bolt-elements-textSecondary">
              <span className="i-ph:clock text-sm" />
              <span>{formatElapsedDurationFa(elapsedMs)}</span>
            </span>
          )}
        </div>

        <div className="text-xs font-semibold text-bolt-elements-textPrimary">جزئیات مسیر اجرا</div>

        <div className="inline-flex items-center rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('timeline')}
            className={classNames(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors',
              activeTab === 'timeline'
                ? 'bg-bolt-elements-item-backgroundAccent text-bolt-elements-item-contentAccent'
                : 'text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary',
            )}
          >
            <span className="i-ph:list-bullets text-xs" />
            <span>تایم‌لاین</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('changes')}
            className={classNames(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors',
              activeTab === 'changes'
                ? 'bg-bolt-elements-item-backgroundAccent text-bolt-elements-item-contentAccent'
                : 'text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary',
            )}
          >
            <span className="i-ph:file-diff text-xs" />
            <span>تغییرات ({editEntries.length.toLocaleString('fa-IR')})</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {state.entries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-sm text-bolt-elements-textSecondary">
            <span className="i-ph:sparkle-duotone mb-2 text-3xl text-bolt-elements-textTertiary" />
            <p>هنوز مرحله‌ای در این نوبت ثبت نشده است.</p>
          </div>
        ) : activeTab === 'timeline' ? (
          <div className="mx-auto max-w-3xl space-y-3 border-s border-bolt-elements-borderColor/70 ps-5">
            {state.entries.map((entry) => (
              <TimelineRow key={entry.id} entry={entry} onZoomScreenshot={setZoomedScreenshot} />
            ))}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-3">
            {editEntries.length === 0 ? (
              <p className="text-center text-xs text-bolt-elements-textSecondary">
                هیچ فایلی در این نوبت تغییر نکرده است.
              </p>
            ) : (
              editEntries.map((entry) => <ChangeDiffCard key={entry.id} entry={entry} />)
            )}
          </div>
        )}
      </div>

      {/* Fullscreen Screenshot Lightbox */}
      {zoomedScreenshot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
          onClick={() => setZoomedScreenshot(null)}
        >
          <img
            src={zoomedScreenshot}
            alt="اسکرین‌شات پیش‌نمایش"
            className="max-h-[90vh] max-w-[90vw] rounded-xl border border-white/15 shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}

function TimelineRow({
  entry,
  onZoomScreenshot,
}: {
  entry: ActivityTimelineEntry;
  onZoomScreenshot: (url: string) => void;
}) {
  const [open, setOpen] = useState(entry.kind === 'screenshot');

  if (entry.kind === 'thought') {
    return (
      <div className="relative">
        <span className="absolute -start-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-bolt-elements-background-depth-1 bg-indigo-400" />
        <button
          type="button"
          onClick={() => entry.detail && setOpen((v) => !v)}
          className="flex items-center gap-2 text-xs text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
        >
          {entry.status === 'in-progress' ? (
            <span className="i-svg-spinners:90-ring-with-bg text-indigo-400" />
          ) : (
            <span className="i-ph:sparkle-duotone text-indigo-400" />
          )}
          <span>
            {entry.status === 'in-progress'
              ? 'در حال تفکر و تحلیل...'
              : `فکر کرد (${(entry.durationSec ?? 1).toLocaleString('fa-IR')} ثانیه)`}
          </span>
        </button>
        {open && entry.detail && (
          <p className="mt-1.5 rounded-xl border border-bolt-elements-borderColor/60 bg-bolt-elements-background-depth-2/60 p-3 text-xs leading-relaxed text-bolt-elements-textSecondary">
            {entry.detail}
          </p>
        )}
      </div>
    );
  }

  if (entry.kind === 'narration') {
    return (
      <div className="relative">
        <span className="absolute -start-[25px] top-3 h-2.5 w-2.5 rounded-full border-2 border-bolt-elements-background-depth-1 bg-bolt-elements-item-contentAccent" />
        <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/90 px-3.5 py-2.5 text-xs leading-relaxed text-bolt-elements-textPrimary shadow-xs">
          {entry.title}
        </div>
      </div>
    );
  }

  if (entry.kind === 'read') {
    return (
      <div className="relative flex items-center gap-2 text-xs text-bolt-elements-textSecondary">
        <span className="absolute -start-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-bolt-elements-background-depth-1 bg-sky-400" />
        <span className="i-ph:file-text text-sm text-sky-400" />
        <span>خواندن</span>
        {entry.filePath ? (
          <code
            dir="ltr"
            className="rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-0.5 font-mono text-[11px] text-bolt-elements-textPrimary"
          >
            {entry.filePath}
          </code>
        ) : (
          <span className="text-bolt-elements-textPrimary">{entry.title}</span>
        )}
      </div>
    );
  }

  if (entry.kind === 'screenshot' && entry.screenshotDataUrl) {
    return (
      <div className="relative">
        <span className="absolute -start-[25px] top-2.5 h-2.5 w-2.5 rounded-full border-2 border-bolt-elements-background-depth-1 bg-emerald-400" />
        <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/80 p-3">
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-bolt-elements-textPrimary">
            <span className="i-ph:camera-duotone text-sm text-emerald-400" />
            <span>{entry.title}</span>
            {entry.screenshotLabel && (
              <code
                dir="ltr"
                className="rounded bg-bolt-elements-background-depth-1 px-1.5 py-0.5 font-mono text-[10px] text-bolt-elements-textSecondary"
              >
                {entry.screenshotLabel}
              </code>
            )}
          </div>
          <button
            type="button"
            onClick={() => onZoomScreenshot(entry.screenshotDataUrl!)}
            className="group overflow-hidden rounded-lg border border-bolt-elements-borderColor transition-transform hover:scale-[1.01]"
          >
            <img
              src={entry.screenshotDataUrl}
              alt={entry.title}
              className={entry.viewport === 'mobile' ? 'h-56 w-auto object-cover' : 'max-h-56 w-auto object-cover'}
            />
          </button>
        </div>
      </div>
    );
  }

  if (entry.kind === 'edit') {
    return (
      <div className="relative">
        <span className="absolute -start-[25px] top-3 h-2.5 w-2.5 rounded-full border-2 border-bolt-elements-background-depth-1 bg-emerald-500" />
        <ChangeDiffCard entry={entry} />
      </div>
    );
  }

  // Command / Audit collapsible card
  return (
    <div className="relative">
      <span className="absolute -start-[25px] top-2.5 h-2.5 w-2.5 rounded-full border-2 border-bolt-elements-background-depth-1 bg-amber-400" />
      <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/70">
        <button
          type="button"
          onClick={() => (entry.command || entry.detail) && setOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs text-bolt-elements-textPrimary"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={
                entry.kind === 'audit'
                  ? 'i-ph:shield-check-duotone text-amber-400'
                  : 'i-ph:terminal-window text-bolt-elements-textSecondary'
              }
            />
            <span className="truncate font-medium">{entry.title}</span>
          </div>
          {(entry.command || entry.detail) && (
            <span className={open ? 'i-ph:caret-up-bold text-[10px]' : 'i-ph:caret-down-bold text-[10px]'} />
          )}
        </button>
        {open && (entry.command || entry.detail) && (
          <pre
            dir="ltr"
            className="border-t border-bolt-elements-borderColor/60 bg-bolt-elements-background-depth-1/80 p-2.5 font-mono text-[11px] text-bolt-elements-textSecondary overflow-x-auto whitespace-pre-wrap"
          >
            {entry.command || entry.detail}
          </pre>
        )}
      </div>
    </div>
  );
}

function ChangeDiffCard({ entry }: { entry: ActivityTimelineEntry }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/80 overflow-hidden">
      <button
        type="button"
        onClick={() => entry.diffPreview && setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-bolt-elements-background-depth-3/50 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="i-ph:file-code-duotone text-sm text-emerald-400 shrink-0" />
          <span className="truncate font-medium text-bolt-elements-textPrimary">{entry.title}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span dir="ltr" className="inline-flex items-center gap-1 font-mono text-[11px]">
            {typeof entry.addedLines === 'number' && entry.addedLines > 0 && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">+{entry.addedLines}</span>
            )}
            {typeof entry.removedLines === 'number' && entry.removedLines > 0 && (
              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-400">-{entry.removedLines}</span>
            )}
          </span>
          {entry.diffPreview && (
            <span className={expanded ? 'i-ph:caret-up-bold text-[10px]' : 'i-ph:caret-down-bold text-[10px]'} />
          )}
        </div>
      </button>
      {expanded && entry.diffPreview && (
        <pre
          dir="ltr"
          className="max-h-64 overflow-auto border-t border-bolt-elements-borderColor/70 bg-bolt-elements-background-depth-1 p-2.5 font-mono text-[11px] leading-5"
        >
          {entry.diffPreview.split('\n').map((line, i) => (
            <div
              key={i}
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
  );
}
