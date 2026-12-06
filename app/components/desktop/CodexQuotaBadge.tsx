import { RefreshCw } from 'lucide-react';
import React from 'react';
import { formatResetDurationFa } from '~/lib/billing/cost-format';
import type { CodexQuotaInfo, CodexQuotaWindow } from '~/lib/desktop/codex-client';

interface CodexQuotaBadgeProps {
  quota?: CodexQuotaInfo | null;
  compact?: boolean;
  loading?: boolean;
  onRefresh?: () => void;
  className?: string;
}

function getWindowTitle(win: CodexQuotaWindow, fallback: string): string {
  if (win.windowSeconds > 0 && win.windowSeconds <= 25_200) {
    return '۵ ساعته';
  }

  if (win.windowSeconds >= 432_000) {
    return 'هفتگی';
  }

  return fallback;
}

function getBarColorClass(remainingPercent: number): string {
  if (remainingPercent <= 15) {
    return 'bg-red-500';
  }

  if (remainingPercent <= 40) {
    return 'bg-amber-500';
  }

  return 'bg-emerald-500';
}

function getTextColorClass(remainingPercent: number): string {
  if (remainingPercent <= 15) {
    return 'text-red-400';
  }

  if (remainingPercent <= 40) {
    return 'text-amber-400';
  }

  return 'text-emerald-400';
}

function formatPlanLabel(planType?: string): string | null {
  if (!planType) {
    return null;
  }

  const normalized = planType.trim().toLowerCase();

  if (normalized === 'plus') {
    return 'ChatGPT Plus';
  }

  if (normalized === 'pro') {
    return 'ChatGPT Pro';
  }

  if (normalized === 'team' || normalized === 'business') {
    return 'ChatGPT Team';
  }

  if (normalized === 'enterprise') {
    return 'ChatGPT Enterprise';
  }

  return planType;
}

export const CodexQuotaBadge: React.FC<CodexQuotaBadgeProps> = ({
  quota,
  compact = false,
  loading = false,
  onRefresh,
  className = '',
}) => {
  if (!quota || (!quota.primaryWindow && !quota.secondaryWindow)) {
    return null;
  }

  const windows: Array<{ key: string; label: string; data: CodexQuotaWindow }> = [];

  if (quota.primaryWindow) {
    windows.push({
      key: 'primary',
      label: getWindowTitle(quota.primaryWindow, '۵ ساعته'),
      data: quota.primaryWindow,
    });
  }

  if (quota.secondaryWindow) {
    windows.push({
      key: 'secondary',
      label: getWindowTitle(quota.secondaryWindow, 'هفتگی'),
      data: quota.secondaryWindow,
    });
  }

  const planLabel = formatPlanLabel(quota.planType);

  if (compact) {
    return (
      <div className={`inline-flex flex-wrap items-center gap-1.5 text-[11px] ${className}`}>
        {planLabel && (
          <span className="px-1.5 py-0.5 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 font-medium">
            {planLabel}
          </span>
        )}
        {windows.map((win) => {
          const remaining = Math.round(win.data.remainingPercent);
          const resetLabel = formatResetDurationFa(win.data.resetAfterSeconds, win.data.resetAt);

          return (
            <span
              key={win.key}
              title={`سهمیه ${win.label}: ${remaining}٪ مانده • ریست: ${resetLabel}`}
              className="px-2 py-0.5 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 inline-flex items-center gap-1"
            >
              <span className="text-bolt-elements-textSecondary">{win.label}:</span>
              <span className={`font-semibold ${getTextColorClass(remaining)}`}>{remaining}٪</span>
              <span className="text-bolt-elements-textTertiary text-[10px]">({resetLabel})</span>
            </span>
          );
        })}
        {onRefresh && (
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            title="به‌روزرسانی سهمیه Codex"
            className="p-1 rounded hover:bg-bolt-elements-background-depth-3 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary disabled:opacity-40"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`p-3 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 space-y-2.5 text-xs ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-bolt-elements-textPrimary">سهمیه مصرف اکانت ChatGPT</span>
          {planLabel && (
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-purple-500/15 border border-purple-500/30 text-purple-300 font-medium">
              {planLabel}
            </span>
          )}
        </div>
        {onRefresh && (
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-1 text-[11px] text-purple-400 hover:underline disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>به‌روزرسانی</span>
          </button>
        )}
      </div>

      {(quota.limitReached || !quota.allowed) && (
        <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-[11px]">
          سقف محدودیت فعلی اکانت تکمیل شده است؛ تا زمان ریست صبر کنید یا مدل سبک‌تری انتخاب کنید.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {windows.map((win) => {
          const remaining = Math.max(0, Math.min(100, Math.round(win.data.remainingPercent)));
          const resetLabel = formatResetDurationFa(win.data.resetAfterSeconds, win.data.resetAt);

          return (
            <div key={win.key} className="p-2.5 rounded-lg bg-bolt-elements-background-depth-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-bolt-elements-textSecondary">محدودیت {win.label}</span>
                <span className={`font-semibold ${getTextColorClass(remaining)}`}>{remaining}٪ مانده</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-bolt-elements-background-depth-1 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${getBarColorClass(remaining)}`}
                  style={{ width: `${remaining}%` }}
                />
              </div>
              <div className="text-[11px] text-bolt-elements-textTertiary">زمان ریست: {resetLabel}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
