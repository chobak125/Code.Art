import { useStore } from '@nanostores/react';
import { buildStageStore } from '~/lib/orchestrator/unified-build-pipeline';

export function BuildStageIndicator() {
  const stage = useStore(buildStageStore);

  if (stage.phase === 'idle' || !stage.labelFa) {
    return null;
  }

  const isDone = stage.phase === 'ready';
  const isHealing = stage.phase === 'auto-healing';

  return (
    <div
      dir="rtl"
      className="mx-auto mb-2 flex w-full max-w-chat items-center justify-between gap-3 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/90 px-3.5 py-2 text-xs text-bolt-elements-textPrimary shadow-sm backdrop-blur"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {isDone ? (
          <span className="i-ph:check-circle-fill text-base text-emerald-500 shrink-0" />
        ) : isHealing ? (
          <span className="i-ph:wrench-duotone animate-pulse text-base text-amber-500 shrink-0" />
        ) : (
          <span className="i-svg-spinners:90-ring-with-bg text-base text-bolt-elements-item-contentAccent shrink-0" />
        )}
        <div className="truncate">
          <span className="font-medium">{stage.labelFa}</span>
          {stage.detailFa && <span className="ms-2 text-bolt-elements-textSecondary">{stage.detailFa}</span>}
        </div>
      </div>
      {stage.attempt && stage.maxAttempts && (
        <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-400">
          اصلاح خودکار {stage.attempt}/{stage.maxAttempts}
        </span>
      )}
    </div>
  );
}
