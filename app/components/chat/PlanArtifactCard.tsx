import { useStore } from '@nanostores/react';
import { atom } from 'nanostores';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Markdown } from './Markdown';
import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';
import { approvePlanOnServer, savePlanToServer } from '~/lib/persistence/planPersistence';
import { workbenchStore } from '~/lib/stores/workbench';

export interface ActivePlanState {
  plan: StructuredPlan;
  chatKey?: string;
  onApproveAndBuild: (approvedPlan: StructuredPlan) => void;
}

export const activePlanStore = atom<ActivePlanState | null>(null);

const PLAN_STORAGE_PREFIX = 'codeart_active_plan:';

function readPlanStorage(key: string): string | null {
  try {
    const durable = window.localStorage.getItem(key);

    if (durable) {
      return durable;
    }

    const legacy = window.sessionStorage.getItem(key);

    if (legacy) {
      window.localStorage.setItem(key, legacy);
      window.sessionStorage.removeItem(key);
    }

    return legacy;
  } catch {
    return null;
  }
}

/**
 * Phase 9 — the local cache.
 *
 * The cache exists so the plan is visible before the network answers. It is
 * **not** the source of truth: the server record is what survives a refresh,
 * a logout/login, a device change and a reconnect.
 */
export function persistActivePlan(chatKey: string, plan: StructuredPlan | null): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    const key = `${PLAN_STORAGE_PREFIX}${chatKey || 'default'}`;

    if (!plan) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(plan));
    }
  } catch {
    /* ignore storage quota errors */
  }
}

/**
 * Phase 9 — saves a direct edit as a **new server-side revision**.
 *
 * The local cache is updated optimistically so the editor stays responsive,
 * but the server revision is what the approval is pinned to.
 */
export async function persistActivePlanRevision(chatKey: string, plan: StructuredPlan): Promise<StructuredPlan | null> {
  const result = await savePlanToServer({ workspaceId: chatKey || 'default', plan });

  if (result.ok && result.plan) {
    return result.plan;
  }

  return null;
}

/**
 * Phase 9 — approves exactly the given revision.
 *
 * A stale revision fails closed: the server refuses to approve it and the
 * caller must not start an execution.
 */
export async function approveActivePlanRevision(
  chatKey: string,
  plan: StructuredPlan,
): Promise<{ ok: boolean; code?: string; error?: string }> {
  const result = await approvePlanOnServer({
    workspaceId: chatKey || 'default',
    planId: plan.id,
    revision: plan.version,
  });

  return { ok: result.ok, code: result.code, error: result.error };
}

export function loadPersistedPlan(chatKey: string): StructuredPlan | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = readPlanStorage(`${PLAN_STORAGE_PREFIX}${chatKey || 'default'}`);

    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as StructuredPlan;

    if (parsed && typeof parsed.markdown === 'string' && parsed.markdown.length > 50) {
      return parsed;
    }
  } catch {
    /* ignore corrupt storage */
  }

  return null;
}

/**
 * Compact status bar rendered in the chat column when a CodeArt Plan is open in the main left Workbench pane.
 */
export function ActivePlanHost() {
  const active = useStore(activePlanStore);
  const currentView = useStore(workbenchStore.currentView);

  if (!active) {
    return null;
  }

  return (
    <div
      dir="rtl"
      className="mx-auto mb-2 flex w-full max-w-chat items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-bolt-elements-textPrimary"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="i-ph:clipboard-text-duotone text-base text-emerald-400 shrink-0" />
        <span className="truncate font-medium">
          {active.plan.title} (نسخه {active.plan.version.toLocaleString('fa-IR')})
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {currentView !== 'plan' && (
          <button
            type="button"
            onClick={() => {
              workbenchStore.showWorkbench.set(true);
              workbenchStore.selectWorkbenchView('plan', { userInitiated: true });
            }}
            className="rounded-lg border border-emerald-500/40 bg-bolt-elements-background-depth-1 px-2.5 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/15"
          >
            نمایش پلن
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            /*
             * Phase 9 — the approval is pinned to one exact revision. The
             * server rejects a stale revision, and a rejected approval must
             * not start an execution.
             */
            const chatKey = active.chatKey || 'default';
            const approvedPlan = active.plan;

            void approveActivePlanRevision(chatKey, approvedPlan)
              .then((result) => {
                if (!result.ok) {
                  toast.error(result.error || 'تأیید این نسخهٔ پلن ممکن نیست.');

                  return;
                }

                const cb = active.onApproveAndBuild;
                persistActivePlan(chatKey, null);
                activePlanStore.set(null);
                cb(approvedPlan);
              })
              .catch(() => {
                toast.error('تأیید پلن روی سرور ناموفق بود.');
              });
          }}
          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
        >
          تأیید و ساخت
        </button>
      </div>
    </div>
  );
}

/**
 * Full-width Lovable-style Plan View rendered directly inside the main left Workbench pane (where Live Preview lives),
 * with crisp Markdown typography (no grey background artifacts), direct inline editing, and conversational revision support.
 */
export function PlanWorkbenchView() {
  const active = useStore(activePlanStore);
  const [draftMarkdown, setDraftMarkdown] = useState(active?.plan.markdown ?? '');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);

  useEffect(() => {
    if (active?.plan) {
      setDraftMarkdown(active.plan.markdown);
      setIsEditing(false);
      setApprovalError(null);
    }
  }, [active?.plan.id, active?.plan.version]);

  if (!active) {
    return (
      <div
        dir="rtl"
        className="flex h-full w-full flex-col items-center justify-center bg-bolt-elements-background-depth-1 p-6 text-center text-sm text-bolt-elements-textSecondary"
      >
        <span className="i-ph:clipboard-text-duotone mb-2 text-3xl text-bolt-elements-textTertiary" />
        <p>پلن فعالی باز نیست. در حالت «برنامه‌ریزی» ایده خود را بنویسید.</p>
      </div>
    );
  }

  const currentPlan: StructuredPlan = {
    ...active.plan,
    markdown: draftMarkdown,
  };

  return (
    <div
      dir="rtl"
      className="flex h-full w-full flex-col bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary"
    >
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/70 px-5 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="i-ph:clipboard-text-duotone text-xl text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                پلن اجرایی CodeArt
              </span>
              <span className="text-[11px] text-bolt-elements-textTertiary">
                نسخه {active.plan.version.toLocaleString('fa-IR')}
              </span>
            </div>
            <h2 className="mt-0.5 truncate text-sm font-bold text-bolt-elements-textPrimary">{active.plan.title}</h2>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => {
              if (!isEditing) {
                setIsEditing(true);

                return;
              }

              /*
               * Phase 9 — a direct edit becomes a new server-side revision.
               * The approval is pinned to that revision, so the version that
               * runs is exactly the version the user approved.
               */
              const chatKey = active.chatKey || 'default';
              const editedPlan: StructuredPlan = { ...currentPlan };

              setIsSaving(true);
              setApprovalError(null);

              void persistActivePlanRevision(chatKey, editedPlan)
                .then((saved) => {
                  if (saved) {
                    activePlanStore.set({ ...active, plan: { ...saved, markdown: draftMarkdown } });
                    persistActivePlan(chatKey, { ...saved, markdown: draftMarkdown });
                    setDraftMarkdown(draftMarkdown);
                  }

                  setIsEditing(false);
                })
                .catch(() => {
                  setApprovalError('ذخیرهٔ نسخهٔ جدید پلن روی سرور ناموفق بود.');
                })
                .finally(() => {
                  setIsSaving(false);
                });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-1.5 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 transition-colors disabled:opacity-60"
          >
            <span className={isEditing ? 'i-ph:check text-xs text-emerald-400' : 'i-ph:pencil-simple text-xs'} />
            <span>{isEditing ? 'ذخیره ویرایش' : 'ویرایش مستقیم'}</span>
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => {
              /*
               * Phase 9 — the approval is pinned to one exact revision. The
               * server rejects a stale revision, and a rejected approval must
               * not start an execution.
               */
              const chatKey = active.chatKey || 'default';
              const approvedPlan: StructuredPlan = { ...currentPlan };

              setIsSaving(true);
              setApprovalError(null);

              void approveActivePlanRevision(chatKey, approvedPlan)
                .then((result) => {
                  if (!result.ok) {
                    setApprovalError(result.error || 'تأیید این نسخهٔ پلن ممکن نیست.');

                    return;
                  }

                  const cb = active.onApproveAndBuild;
                  persistActivePlan(chatKey, null);
                  activePlanStore.set(null);
                  cb(approvedPlan);
                })
                .catch(() => {
                  setApprovalError('تأیید پلن روی سرور ناموفق بود.');
                })
                .finally(() => {
                  setIsSaving(false);
                });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 transition-colors disabled:opacity-60"
          >
            <span className="i-ph:rocket-launch-duotone text-sm" />
            <span>تأیید و شروع ساخت</span>
          </button>
        </div>
      </div>

      {approvalError && (
        <div className="border-b border-red-500/40 bg-red-500/10 px-5 py-2 text-[11px] text-red-300">
          {approvalError}
        </div>
      )}

      {/* Hint bar */}
      <div className="border-b border-bolt-elements-borderColor/50 bg-bolt-elements-background-depth-2/30 px-5 py-1.5 text-[11px] text-bolt-elements-textSecondary">
        می‌توانید متن پلن را همین‌جا مستقیم ویرایش کنید یا در کادر چت سمت راست هر تغییری خواستید بنویسید تا CodeArt پلن
        را بازبینی کند.
      </div>

      {/* Document / Markdown Editor */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-3xl">
          {isEditing ? (
            <textarea
              value={draftMarkdown}
              onChange={(e) => {
                const nextMd = e.target.value;
                setDraftMarkdown(nextMd);

                if (active) {
                  const updatedPlan = { ...active.plan, markdown: nextMd };
                  activePlanStore.set({ ...active, plan: updatedPlan });
                  persistActivePlan(active.chatKey || 'default', updatedPlan);
                }
              }}
              className="min-h-[70vh] w-full resize-none rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/60 p-4 font-sans text-sm leading-7 text-bolt-elements-textPrimary focus:border-emerald-400 focus:outline-none"
            />
          ) : (
            <div className="codeart-plan-doc space-y-3 text-sm leading-7 text-bolt-elements-textPrimary [&_*]:bg-transparent [&_code]:bg-bolt-elements-background-depth-2 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-bolt-elements-borderColor [&_th]:bg-bolt-elements-background-depth-2 [&_th]:p-2 [&_td]:border [&_td]:border-bolt-elements-borderColor [&_td]:p-2">
              <Markdown>{draftMarkdown}</Markdown>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
