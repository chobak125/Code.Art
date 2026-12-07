import { useStore } from '@nanostores/react';
import { motion } from 'framer-motion';
import { atom } from 'nanostores';
import { useState } from 'react';
import type { DiscoveryPlan } from '~/lib/orchestrator/smart-discovery';

export interface PendingDiscoveryState {
  originalPrompt: string;
  plan: DiscoveryPlan;
  onProceed: (finalPrompt: string) => void;
}

export const pendingDiscoveryStore = atom<PendingDiscoveryState | null>(null);

export function PendingDiscoveryHost() {
  const pending = useStore(pendingDiscoveryStore);

  if (!pending) {
    return null;
  }

  return (
    <DiscoveryCard
      originalPrompt={pending.originalPrompt}
      plan={pending.plan}
      onConfirm={(enrichedPrompt) => {
        const cb = pending.onProceed;
        pendingDiscoveryStore.set(null);
        cb(enrichedPrompt);
      }}
      onSkipAndBuild={() => {
        const cb = pending.onProceed;
        const raw = pending.originalPrompt;
        pendingDiscoveryStore.set(null);
        cb(raw);
      }}
      onCancel={() => pendingDiscoveryStore.set(null)}
    />
  );
}

interface DiscoveryCardProps {
  originalPrompt: string;
  plan: DiscoveryPlan;
  onConfirm: (enrichedPrompt: string) => void;
  onSkipAndBuild: () => void;
  onCancel: () => void;
}

export function DiscoveryCard({ originalPrompt, plan, onConfirm, onSkipAndBuild, onCancel }: DiscoveryCardProps) {
  const [selections, setSelections] = useState<Record<string, string[]>>(() => {
    const defaults: Record<string, string[]> = {};

    for (const q of plan.questions) {
      if (q.options[0]) {
        defaults[q.id] = [q.options[0]];
      }
    }

    return defaults;
  });

  const [extraNote, setExtraNote] = useState('');

  const toggleOption = (qId: string, option: string, multiSelect?: boolean) => {
    setSelections((prev) => {
      const current = prev[qId] ?? [];

      if (multiSelect) {
        const next = current.includes(option) ? current.filter((x) => x !== option) : [...current, option];

        return { ...prev, [qId]: next };
      }

      return { ...prev, [qId]: [option] };
    });
  };

  const handleConfirm = () => {
    const answers = plan.questions
      .map((q) => {
        const chosen = selections[q.id] ?? [];

        if (chosen.length === 0) {
          return '';
        }

        return `- ${q.question} ← ${chosen.join('، ')}`;
      })
      .filter(Boolean);

    const enriched = [
      originalPrompt.trim(),
      '',
      'جزئیات و ترجیحات تاییدشده توسط کاربر:',
      ...answers,
      extraNote.trim() ? `- توضیحات تکمیلی کاربر: ${extraNote.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    onConfirm(enriched);
  };

  return (
    <motion.div
      dir="rtl"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto mb-3 w-full max-w-chat rounded-2xl border border-bolt-elements-item-contentAccent/40 bg-bolt-elements-background-depth-2 p-4 shadow-xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="i-ph:sparkle-duotone mt-0.5 text-lg text-bolt-elements-item-contentAccent shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-bolt-elements-textPrimary">
              تحلیل اولیه و شفاف‌سازی قبل از ساخت
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-bolt-elements-textSecondary">{plan.understanding}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="بستن"
          className="rounded-lg p-1 text-bolt-elements-textTertiary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary"
        >
          <span className="i-ph:x text-sm" />
        </button>
      </div>

      <div className="mt-4 space-y-3.5">
        {plan.questions.map((q) => {
          const chosen = selections[q.id] ?? [];

          return (
            <div key={q.id} className="space-y-1.5">
              <div className="text-xs font-medium text-bolt-elements-textPrimary">
                {q.question}
                {q.multiSelect && (
                  <span className="ms-1.5 text-[11px] font-normal text-bolt-elements-textTertiary">
                    (امکان چند انتخاب)
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {q.options.map((opt) => {
                  const active = chosen.includes(opt);

                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => toggleOption(q.id, opt, q.multiSelect)}
                      className={
                        active
                          ? 'rounded-full border border-bolt-elements-item-contentAccent bg-bolt-elements-item-backgroundAccent px-3 py-1 text-xs font-medium text-bolt-elements-item-contentAccent transition-all'
                          : 'rounded-full border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-1 text-xs text-bolt-elements-textSecondary hover:border-bolt-elements-item-contentAccent/60 hover:text-bolt-elements-textPrimary transition-all'
                      }
                    >
                      {active && <span className="me-1">✓</span>}
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        <input
          type="text"
          value={extraNote}
          onChange={(e) => setExtraNote(e.target.value)}
          placeholder="نکته یا قابلیت اضافه دیگری مد نظرتان هست؟ (اختیاری)"
          className="w-full rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-xs text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-item-contentAccent focus:outline-none"
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onSkipAndBuild}
          className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3.5 py-2 text-xs font-medium text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary transition-colors"
        >
          مستقیم با پیشنهاد هوشمند خودت بساز
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          className="inline-flex items-center gap-1.5 rounded-xl bg-bolt-elements-item-contentAccent px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-90 transition-opacity"
        >
          <span className="i-ph:rocket-launch-duotone text-sm" />
          <span>شروع ساخت با انتخاب‌های من</span>
        </button>
      </div>
    </motion.div>
  );
}
