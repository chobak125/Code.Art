import { useStore } from '@nanostores/react';
import { motion } from 'framer-motion';
import { atom } from 'nanostores';
import { useEffect, useState } from 'react';
import { Markdown } from './Markdown';
import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';

export interface ActivePlanState {
  plan: StructuredPlan;
  onApproveAndBuild: (approvedPlan: StructuredPlan) => void;
}

export const activePlanStore = atom<ActivePlanState | null>(null);

export function ActivePlanHost() {
  const active = useStore(activePlanStore);

  if (!active) {
    return null;
  }

  return (
    <PlanArtifactCard
      plan={active.plan}
      onApproveAndBuild={(finalPlan) => {
        const cb = active.onApproveAndBuild;
        activePlanStore.set(null);
        cb(finalPlan);
      }}
      onClose={() => activePlanStore.set(null)}
    />
  );
}

interface PlanArtifactCardProps {
  plan: StructuredPlan;
  onApproveAndBuild: (approvedPlan: StructuredPlan) => void;
  onClose: () => void;
}

export function PlanArtifactCard({ plan, onApproveAndBuild, onClose }: PlanArtifactCardProps) {
  const [draftMarkdown, setDraftMarkdown] = useState(plan.markdown);
  const [isEditing, setIsEditing] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  // Sync whenever CodeArt revises the plan via conversational feedback in chat
  useEffect(() => {
    setDraftMarkdown(plan.markdown);
    setIsEditing(false);
  }, [plan.id, plan.markdown, plan.version]);

  const currentPlan: StructuredPlan = {
    ...plan,
    markdown: draftMarkdown,
  };

  return (
    <motion.div
      dir="rtl"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={
        isExpanded
          ? 'fixed inset-4 z-50 flex flex-col rounded-2xl border border-emerald-500/40 bg-bolt-elements-background-depth-1 p-5 shadow-2xl'
          : 'mx-auto mb-3 w-full max-w-chat rounded-2xl border border-emerald-500/35 bg-bolt-elements-background-depth-2 p-4 shadow-2xl'
      }
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-bolt-elements-borderColor/70 pb-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="i-ph:clipboard-text-duotone mt-0.5 text-xl text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                پلن اجرایی CodeArt
              </span>
              <span className="text-[11px] text-bolt-elements-textTertiary">
                نسخه {plan.version.toLocaleString('fa-IR')}
              </span>
            </div>
            <h3 className="mt-1 text-sm font-bold text-bolt-elements-textPrimary">{plan.title}</h3>
            <p className="mt-0.5 text-[11px] text-bolt-elements-textSecondary">
              می‌توانید متن پلن را مستقیم ویرایش کنید یا در کادر چت پایین هر تغییری خواستید بنویسید تا CodeArt پلن را
              بازبینی کند.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            title={isExpanded ? 'کوچک‌نمایی' : 'نمایش تمام‌صفحه پلن'}
            className="rounded-lg p-1.5 text-bolt-elements-textTertiary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary"
          >
            <span className={isExpanded ? 'i-ph:arrows-in-simple text-sm' : 'i-ph:arrows-out-simple text-sm'} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پلن"
            className="rounded-lg p-1.5 text-bolt-elements-textTertiary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary"
          >
            <span className="i-ph:x text-sm" />
          </button>
        </div>
      </div>

      {/* Plan Document Body / Editor */}
      <div
        className={
          isExpanded
            ? 'mt-3 flex-1 overflow-y-auto rounded-xl border border-bolt-elements-borderColor/70 bg-bolt-elements-background-depth-2/60 p-4'
            : 'mt-3 max-h-[420px] overflow-y-auto rounded-xl border border-bolt-elements-borderColor/70 bg-bolt-elements-background-depth-1/80 p-4'
        }
      >
        {isEditing ? (
          <textarea
            value={draftMarkdown}
            onChange={(e) => setDraftMarkdown(e.target.value)}
            className={
              isExpanded
                ? 'h-full min-h-[400px] w-full resize-none bg-transparent font-sans text-xs leading-7 text-bolt-elements-textPrimary focus:outline-none'
                : 'min-h-[340px] w-full resize-y bg-transparent font-sans text-xs leading-7 text-bolt-elements-textPrimary focus:outline-none'
            }
          />
        ) : (
          <div className="prose prose-sm prose-invert max-w-none text-xs leading-7 text-bolt-elements-textPrimary">
            <Markdown>{draftMarkdown}</Markdown>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-bolt-elements-borderColor/70 pt-3">
        <button
          type="button"
          onClick={() => {
            if (isEditing) {
              // Persist manual edits into activePlanStore so conversational revisions see them too
              const active = activePlanStore.get();

              if (active) {
                activePlanStore.set({ ...active, plan: currentPlan });
              }
            }

            setIsEditing((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-1.5 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 transition-colors"
        >
          <span className={isEditing ? 'i-ph:check text-xs text-emerald-400' : 'i-ph:pencil-simple text-xs'} />
          <span>{isEditing ? 'ذخیره ویرایش مستقیم' : 'ویرایش مستقیم پلن'}</span>
        </button>

        <button
          type="button"
          onClick={() => onApproveAndBuild(currentPlan)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-md hover:bg-emerald-500 transition-colors"
        >
          <span className="i-ph:rocket-launch-duotone text-sm" />
          <span>تأیید و شروع ساخت بر اساس این پلن</span>
        </button>
      </div>
    </motion.div>
  );
}
