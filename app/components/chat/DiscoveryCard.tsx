import { useStore } from '@nanostores/react';
import { AnimatePresence, motion } from 'framer-motion';
import { atom } from 'nanostores';
import { useEffect, useRef, useState } from 'react';
import { normalizeDiscoveryOption, type DiscoveryPlan } from '~/lib/orchestrator/smart-discovery';

export interface PendingDiscoveryState {
  originalPrompt: string;
  targetMode: 'build' | 'plan';

  /** 1-based clarification round; round 2 is the final, answers-driven pass. */
  round?: number;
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
      targetMode={pending.targetMode}
      round={pending.round ?? 1}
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
  targetMode: 'build' | 'plan';
  round?: number;
  plan: DiscoveryPlan;
  onConfirm: (enrichedPrompt: string) => void;
  onSkipAndBuild: () => void;
  onCancel: () => void;
}

const CATEGORY_BADGE: Record<string, { label: string; icon: string }> = {
  audience: { label: 'مخاطب و بازار', icon: 'i-ph:users-duotone text-sky-400' },
  product: { label: 'قابلیت‌ها و جریان کار', icon: 'i-ph:kanban-duotone text-indigo-400' },
  design: { label: 'هویت بصری و طراحی', icon: 'i-ph:palette-duotone text-emerald-400' },
  architecture: { label: 'ساختار فنی و داده', icon: 'i-ph:database-duotone text-amber-400' },
};

export function DiscoveryCard({
  originalPrompt,
  targetMode,
  round = 1,
  plan,
  onConfirm,
  onSkipAndBuild,
  onCancel,
}: DiscoveryCardProps) {
  const totalSteps = plan.questions.length;
  const [stepIndex, setStepIndex] = useState(0);
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const submittedRef = useRef(false);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) {
        clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  const currentQuestion = plan.questions[stepIndex];

  if (!currentQuestion) {
    return null;
  }

  const chosen = selections[currentQuestion.id] ?? [];
  const customText = customAnswers[currentQuestion.id] ?? '';
  const isLastStep = stepIndex === totalSteps - 1;
  const progressPercent = Math.round(((stepIndex + 1) / Math.max(1, totalSteps)) * 100);
  const badge = currentQuestion.category ? CATEGORY_BADGE[currentQuestion.category] : undefined;

  const finishWithAnswers = (nextSelections = selections, nextCustom = customAnswers) => {
    if (submittedRef.current) {
      return;
    }

    submittedRef.current = true;

    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }

    const answers = plan.questions
      .map((q) => {
        const picked = nextSelections[q.id] ?? [];
        const typed = (nextCustom[q.id] ?? '').trim();
        const combined = [...picked, ...(typed ? [typed] : [])];

        if (combined.length === 0) {
          return '';
        }

        return `- ${q.question} ← ${combined.join('، ')}`;
      })
      .filter(Boolean);

    const enriched = [originalPrompt.trim(), '', 'پاسخ‌های کاربر به سؤالات شفاف‌سازی:', ...answers]
      .filter(Boolean)
      .join('\n');

    onConfirm(enriched);
  };

  const handleOptionClick = (opt: string) => {
    if (currentQuestion.multiSelect) {
      setSelections((prev) => {
        const cur = prev[currentQuestion.id] ?? [];
        const next = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt];

        return { ...prev, [currentQuestion.id]: next };
      });

      return;
    }

    const updated = { ...selections, [currentQuestion.id]: [opt] };
    setSelections(updated);

    // Smooth auto-advance on single-choice click (unless user is typing custom text)
    if (!customText.trim() && !submittedRef.current) {
      if (advanceTimerRef.current) {
        clearTimeout(advanceTimerRef.current);
      }

      advanceTimerRef.current = setTimeout(() => {
        advanceTimerRef.current = null;

        if (!isLastStep) {
          setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
        } else {
          finishWithAnswers(updated, customAnswers);
        }
      }, 180);
    }
  };

  return (
    <motion.div
      dir="rtl"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto mb-3 w-full max-w-chat rounded-2xl border border-bolt-elements-item-contentAccent/40 bg-bolt-elements-background-depth-2 p-4 shadow-xl"
    >
      {/* Header + Progress */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="i-ph:sparkle-duotone mt-0.5 text-lg text-bolt-elements-item-contentAccent shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-bolt-elements-textPrimary">
                سؤال {(stepIndex + 1).toLocaleString('fa-IR')} از {totalSteps.toLocaleString('fa-IR')}
              </h3>
              {round >= 2 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[11px] text-amber-300">
                  <span className="i-ph:seal-check-duotone" />
                  <span>دور نهایی شفاف‌سازی</span>
                </span>
              )}
              {badge && (
                <span className="inline-flex items-center gap-1 rounded-full bg-bolt-elements-background-depth-3 px-2 py-0.5 text-[11px] text-bolt-elements-textSecondary">
                  <span className={badge.icon} />
                  <span>{badge.label}</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-bolt-elements-textSecondary">{plan.understanding}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="بستن"
          className="rounded-lg p-1 text-bolt-elements-textTertiary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary shrink-0"
        >
          <span className="i-ph:x text-sm" />
        </button>
      </div>

      {/* Progress Bar */}
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-bolt-elements-background-depth-3">
        <div
          className="h-full rounded-full bg-bolt-elements-item-contentAccent transition-all duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Step Body */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentQuestion.id}
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 10 }}
          transition={{ duration: 0.16 }}
          className="mt-4 space-y-3"
        >
          <div className="text-sm font-medium text-bolt-elements-textPrimary">
            {currentQuestion.question}
            {currentQuestion.multiSelect && (
              <span className="ms-1.5 text-[11px] font-normal text-bolt-elements-textTertiary">
                (امکان انتخاب چند گزینه)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            {currentQuestion.options.map((rawOpt) => {
              const opt = normalizeDiscoveryOption(rawOpt);
              const active = chosen.includes(opt.label);

              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => handleOptionClick(opt.label)}
                  className={
                    active
                      ? 'flex items-center justify-between gap-3 rounded-xl border border-bolt-elements-item-contentAccent bg-bolt-elements-item-backgroundAccent px-3.5 py-2.5 text-start text-xs font-medium text-bolt-elements-item-contentAccent transition-all'
                      : 'flex items-center justify-between gap-3 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3.5 py-2.5 text-start text-xs text-bolt-elements-textPrimary hover:border-bolt-elements-item-contentAccent/60 hover:bg-bolt-elements-background-depth-3/50 transition-all'
                  }
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{opt.label}</div>
                    {opt.description && (
                      <div className="mt-0.5 text-[11px] font-normal text-bolt-elements-textSecondary">
                        {opt.description}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {opt.swatches && opt.swatches.length > 0 && (
                      <div className="flex items-center -space-x-1 rtl:space-x-reverse" title="پالت رنگی پیشنهادی">
                        {opt.swatches.map((hex, sIdx) => (
                          <span
                            key={`${hex}-${sIdx}`}
                            className="h-4 w-4 rounded-full border border-white/25 shadow-sm"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    )}
                    <span
                      className={
                        active
                          ? 'i-ph:check-circle-fill text-base text-bolt-elements-item-contentAccent shrink-0'
                          : 'i-ph:circle text-base text-bolt-elements-textTertiary/60 shrink-0'
                      }
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Free-text custom answer on EVERY question */}
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && customText.trim()) {
                e.preventDefault();

                if (!isLastStep) {
                  setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
                } else {
                  finishWithAnswers(selections, customAnswers);
                }
              }
            }}
            placeholder="گزینه مد نظرتان اینجا نیست؟ پاسخ دلخواه خودتان را بنویسید..."
            className="w-full rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-xs text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-item-contentAccent focus:outline-none"
          />
        </motion.div>
      </AnimatePresence>

      {/* Footer Navigation */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-bolt-elements-borderColor/60 pt-3">
        <div className="flex items-center gap-2">
          {stepIndex > 0 && (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-bolt-elements-borderColor px-2.5 py-1.5 text-xs text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary"
            >
              <span className="i-ph:arrow-right text-xs" />
              <span>قبلی</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSkipAndBuild}
            className="text-xs text-bolt-elements-textTertiary hover:text-bolt-elements-textPrimary transition-colors"
          >
            {targetMode === 'plan' ? 'رد کردن و ساخت مستقیم پلن' : 'رد کردن و شروع مستقیم ساخت'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!isLastStep) {
              setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
            } else {
              finishWithAnswers(selections, customAnswers);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-bolt-elements-item-contentAccent px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-90 transition-opacity"
        >
          <span>
            {!isLastStep ? 'سؤال بعدی' : targetMode === 'plan' ? 'تولید پلن دقیق اجرایی' : 'شروع ساخت با انتخاب‌های من'}
          </span>
          <span className={!isLastStep ? 'i-ph:arrow-left text-xs' : 'i-ph:rocket-launch-duotone text-sm'} />
        </button>
      </div>
    </motion.div>
  );
}
