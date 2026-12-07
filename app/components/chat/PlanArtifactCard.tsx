import { useStore } from '@nanostores/react';
import { motion } from 'framer-motion';
import { atom } from 'nanostores';
import { useState } from 'react';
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
  const [draft, setDraft] = useState<StructuredPlan>(plan);
  const [isEditing, setIsEditing] = useState(false);

  const updateSectionContent = (sectionId: string, nextContent: string) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, content: nextContent } : s)),
    }));
  };

  return (
    <motion.div
      dir="rtl"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="mx-auto mb-3 w-full max-w-chat rounded-2xl border border-emerald-500/35 bg-bolt-elements-background-depth-2 p-4 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-bolt-elements-borderColor/70 pb-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="i-ph:clipboard-text-duotone mt-0.5 text-xl text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                پلن اجرایی (Plan View)
              </span>
              <span className="text-[11px] text-bolt-elements-textTertiary">قابل ویرایش پیش از شروع ساخت</span>
            </div>
            {isEditing ? (
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                className="mt-1.5 w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2.5 py-1 text-sm font-semibold text-bolt-elements-textPrimary focus:border-emerald-400 focus:outline-none"
              />
            ) : (
              <h3 className="mt-1 text-sm font-bold text-bolt-elements-textPrimary">{draft.title}</h3>
            )}
            {draft.summary && (
              <p className="mt-1 text-xs leading-relaxed text-bolt-elements-textSecondary">{draft.summary}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن پلن"
          className="rounded-lg p-1 text-bolt-elements-textTertiary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary shrink-0"
        >
          <span className="i-ph:x text-sm" />
        </button>
      </div>

      {/* Structured Sections */}
      <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto pe-1">
        {draft.sections.map((section) => (
          <div
            key={section.id}
            className="rounded-xl border border-bolt-elements-borderColor/70 bg-bolt-elements-background-depth-1/80 p-3"
          >
            <div className="text-xs font-semibold text-bolt-elements-textPrimary">{section.title}</div>
            {isEditing ? (
              <textarea
                rows={4}
                value={section.content}
                onChange={(e) => updateSectionContent(section.id, e.target.value)}
                className="mt-2 w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-2 text-xs leading-relaxed text-bolt-elements-textPrimary focus:border-emerald-400 focus:outline-none"
              />
            ) : (
              <div className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-bolt-elements-textSecondary">
                {section.content}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-bolt-elements-borderColor/70 pt-3">
        <button
          type="button"
          onClick={() => setIsEditing((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-1.5 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 transition-colors"
        >
          <span className={isEditing ? 'i-ph:check text-xs text-emerald-400' : 'i-ph:pencil-simple text-xs'} />
          <span>{isEditing ? 'ذخیره ویرایش‌ها' : 'ویرایش بخش‌های پلن'}</span>
        </button>

        <button
          type="button"
          onClick={() => onApproveAndBuild(draft)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-md hover:bg-emerald-500 transition-colors"
        >
          <span className="i-ph:rocket-launch-duotone text-sm" />
          <span>تأیید و شروع ساخت بر اساس این پلن</span>
        </button>
      </div>
    </motion.div>
  );
}
