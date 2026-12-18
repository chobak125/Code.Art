import { useStore } from '@nanostores/react';
import Cookies from 'js-cookie';
import { atom } from 'nanostores';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Markdown } from './Markdown';
import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';
import { splitPlanSections, type PlanSection } from '~/lib/orchestrator/plan-sections';
import {
  approvePlanOnServer,
  commitPlanSection,
  listPlanRevisionHistory,
  restorePlan,
  revisePlanSection,
  savePlanToServer,
  type PlanRevisionPayload,
  type PlanSectionReviseResult,
} from '~/lib/persistence/planPersistence';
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

const REVISION_STATUS_LABEL: Record<PlanRevisionPayload['status'], string> = {
  draft: 'جاری',
  approved: 'تأییدشده',
  superseded: 'جایگزین‌شده',
};

/**
 * Full-width Plan View rendered directly inside the main left Workbench pane (where Live Preview lives),
 * with crisp Markdown typography, direct inline editing, **per-section comments with a previewed,
 * deterministic merge**, and a browsable server-side revision history.
 */
export function PlanWorkbenchView() {
  const active = useStore(activePlanStore);
  const [draftMarkdown, setDraftMarkdown] = useState(active?.plan.markdown ?? '');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);

  const [commentTarget, setCommentTarget] = useState<{
    id: string;
    heading: string;
    selectedText?: string;
  } | null>(null);

  const [commentDraft, setCommentDraft] = useState('');
  const [isRevising, setIsRevising] = useState(false);
  const [preview, setPreview] = useState<PlanSectionReviseResult | null>(null);
  const [revisionError, setRevisionError] = useState<string | null>(null);

  const [history, setHistory] = useState<PlanRevisionPayload[] | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [viewing, setViewing] = useState<PlanRevisionPayload | null>(null);

  /* The document the user is looking at: an accepted-but-uncommitted preview replaces the live text. */
  const renderedMarkdown = preview?.mergedMarkdown ?? draftMarkdown;
  const sections = useMemo(() => splitPlanSections(renderedMarkdown), [renderedMarkdown]);

  useEffect(() => {
    if (active?.plan) {
      setDraftMarkdown(active.plan.markdown);
      setIsEditing(false);
      setApprovalError(null);
    }

    setCommentTarget(null);
    setPreview(null);
    setViewing(null);
    setHistory(null);
    setHistoryOpen(false);

    /*
     * `revisionError` is deliberately **not** reset here. A rejected section
     * revision reloads the current plan, which re-runs this effect and would
     * erase the very message explaining why the user's comment was dropped. The
     * error is cleared when a new interaction starts instead.
     */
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

  const workspaceId = active.chatKey || 'default';
  const modelSelection = { provider: Cookies.get('selectedProvider'), model: Cookies.get('selectedModel') };
  const isBusy = isSaving || isRevising;

  const currentPlan: StructuredPlan = {
    ...active.plan,
    markdown: draftMarkdown,
  };

  const applyPlan = (plan: StructuredPlan) => {
    activePlanStore.set({ ...active, plan });
    persistActivePlan(workspaceId, plan);
  };

  /* A comment is scoped to exactly one section; a text selection inside it sharpens the focus. */
  const startComment = (event: React.MouseEvent, section: PlanSection) => {
    const container = (event.currentTarget as HTMLElement).closest('[data-plan-section]');
    const selection = window.getSelection();
    const selectedText = selection?.toString().trim() ?? '';

    const isInsideSection = Boolean(
      selectedText && container && selection?.anchorNode && container.contains(selection.anchorNode),
    );

    setRevisionError(null);
    setCommentDraft('');
    setCommentTarget({
      id: section.id,
      heading: section.heading,
      selectedText: isInsideSection ? selectedText.slice(0, 1500) : undefined,
    });
  };

  const submitComment = async () => {
    if (!commentTarget || !commentDraft.trim()) {
      return;
    }

    setIsRevising(true);
    setRevisionError(null);

    try {
      const result = await revisePlanSection({
        workspaceId,
        planId: active.plan.id,
        baseRevision: active.plan.version,
        sectionId: commentTarget.id,
        comment: commentDraft.trim(),
        selectedText: commentTarget.selectedText,
        ...modelSelection,
      });

      if (!result.ok || !result.section || !result.mergedMarkdown) {
        /*
         * A stale base revision means the document moved while the user was
         * typing. Reload the current revision instead of commenting on text
         * that no longer exists.
         */
        if (result.code === 'plan_revision_stale') {
          const fresh = await restorePlan(workspaceId);

          if (fresh) {
            applyPlan(fresh);
            setDraftMarkdown(fresh.markdown);
          }
        }

        setRevisionError(result.error || 'بازنویسی این بخش ناموفق بود.');

        return;
      }

      setPreview(result);
      setCommentTarget(null);
      setCommentDraft('');
    } finally {
      setIsRevising(false);
    }
  };

  const acceptPreview = async () => {
    if (!preview?.section) {
      return;
    }

    setIsRevising(true);
    setRevisionError(null);

    try {
      const result = await commitPlanSection({
        workspaceId,
        planId: active.plan.id,
        baseRevision: preview.baseRevision ?? active.plan.version,
        sectionId: preview.section.id,
        revisedSection: preview.section.revisedText,
        ...modelSelection,
      });

      if (!result.ok || !result.plan) {
        setRevisionError(result.error || 'ثبت نسخهٔ جدید ناموفق بود.');

        return;
      }

      setDraftMarkdown(result.plan.markdown);
      applyPlan(result.plan);
      setPreview(null);
      toast.success(`بخش «${preview.section.heading}» بازنویسی و نسخه ${result.plan.version} ثبت شد.`);
    } finally {
      setIsRevising(false);
    }
  };

  const toggleHistory = async () => {
    if (historyOpen) {
      setHistoryOpen(false);
      setViewing(null);

      return;
    }

    setHistoryOpen(true);

    if (!history) {
      setHistory(await listPlanRevisionHistory(workspaceId, active.plan.id));
    }
  };

  const restoreRevision = async (revision: PlanRevisionPayload) => {
    setIsRevising(true);
    setRevisionError(null);

    try {
      const result = await savePlanToServer({
        workspaceId,
        plan: {
          id: active.plan.id,
          title: revision.title || active.plan.title,
          markdown: revision.markdown,
          originalPrompt: active.plan.originalPrompt,
          version: active.plan.version,
        },
      });

      if (!result.ok || !result.plan) {
        setRevisionError(result.error || 'بازگردانی این نسخه ناموفق بود.');

        return;
      }

      /* Restoring never deletes history: the old text comes back as a new revision. */
      setDraftMarkdown(result.plan.markdown);
      applyPlan(result.plan);
      setHistory(null);
      setHistoryOpen(false);
      setViewing(null);
      toast.success(`نسخهٔ ${revision.revision} بازیابی شد و به‌عنوان نسخهٔ جدید ثبت شد.`);
    } finally {
      setIsRevising(false);
    }
  };

  const renderSectionBlocks = (blocks: PlanSection[], interactive: boolean) =>
    blocks.map((section) => {
      const showChip = interactive && !isEditing && !preview;

      /*
       * `sm:pt-7` reserves a band above the section for the hover chip. Without it the
       * absolutely positioned chip sits on top of the first line, and in an RTL document
       * a long paragraph reaches both edges, so the affordance would hide the very text
       * it belongs to.
       */
      return (
        <div
          key={section.id}
          data-plan-section={section.id}
          className={`group relative flex flex-col${showChip ? ' sm:pt-7' : ''}`}
        >
          <div className="space-y-3 text-sm leading-7 text-bolt-elements-textPrimary [&_*]:bg-transparent [&_code]:rounded [&_code]:bg-bolt-elements-background-depth-2 [&_code]:px-1.5 [&_code]:py-0.5 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-bolt-elements-borderColor [&_th]:bg-bolt-elements-background-depth-2 [&_th]:p-2 [&_td]:border [&_td]:border-bolt-elements-borderColor [&_td]:p-2">
            <Markdown>{section.text}</Markdown>
          </div>

          {showChip && (
            <>
              {/*
               * Touch screens have no hover, so the affordance is always visible on
               * small screens: in flow (never on top of the section text) and at a
               * 44px tap target. From `sm` up it collapses into the reserved band at the
               * inline start of the section and only fades in when the pointer is over it.
               */}
              <button
                type="button"
                disabled={isBusy}
                onClick={(event) => startComment(event, section)}
                className="order-first mb-2 inline-flex min-h-11 w-max items-center gap-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/90 px-3 py-2 text-[11px] font-medium text-bolt-elements-textSecondary opacity-100 transition-opacity hover:border-emerald-400/60 hover:text-emerald-400 sm:absolute sm:right-0 sm:top-0 sm:order-none sm:mb-0 sm:h-6 sm:min-h-0 sm:px-2 sm:py-0 sm:text-[10px] sm:opacity-0 sm:group-hover:opacity-100"
              >
                <span className="i-ph:chat-circle-text text-xs" />
                <span>نظر روی این بخش</span>
              </button>

              {commentTarget?.id === section.id && (
                <div className="mt-2 rounded-xl border border-emerald-500/40 bg-bolt-elements-background-depth-2/60 p-3">
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-semibold text-emerald-400">{section.heading}</span>
                    <button
                      type="button"
                      onClick={() => setCommentTarget(null)}
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-bolt-elements-textTertiary hover:text-bolt-elements-textPrimary sm:min-h-0 sm:min-w-0"
                    >
                      <span className="i-ph:x text-xs" />
                    </button>
                  </div>

                  {commentTarget.selectedText && (
                    <div className="mb-2 line-clamp-2 border-r-2 border-emerald-500/50 pr-2 text-[11px] text-bolt-elements-textSecondary">
                      «{commentTarget.selectedText}»
                    </div>
                  )}

                  <textarea
                    autoFocus
                    value={commentDraft}
                    onChange={(event) => setCommentDraft(event.target.value)}
                    rows={3}
                    placeholder="مثلاً: این بخش را به سه فاز تقسیم کن و معیار پذیرش هر فاز را بنویس."
                    className="w-full resize-y rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-2.5 text-xs leading-6 text-bolt-elements-textPrimary focus:border-emerald-400 focus:outline-none"
                  />

                  <div className="mt-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCommentTarget(null)}
                      className="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-[11px] text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-3 sm:min-h-0 sm:px-2.5 sm:py-1"
                    >
                      انصراف
                    </button>
                    <button
                      type="button"
                      disabled={isRevising || !commentDraft.trim()}
                      onClick={() => void submitComment()}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 sm:min-h-0 sm:px-3 sm:py-1"
                    >
                      <span
                        className={isRevising ? 'i-ph:circle-notch animate-spin text-xs' : 'i-ph:sparkle text-xs'}
                      />
                      <span>{isRevising ? 'در حال بازنویسی همین بخش' : 'اعمال روی این بخش'}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      );
    });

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

        <div className="flex w-full flex-wrap items-center gap-2 shrink-0 sm:w-auto">
          <button
            type="button"
            onClick={() => void toggleHistory()}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-1.5 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 transition-colors sm:min-h-0 sm:flex-none"
          >
            <span className="i-ph:clock-counter-clockwise text-xs" />
            <span>تاریخچهٔ نسخه‌ها</span>
          </button>

          <button
            type="button"
            disabled={isBusy || Boolean(preview)}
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
              const editedPlan: StructuredPlan = { ...currentPlan };

              setIsSaving(true);
              setApprovalError(null);

              void persistActivePlanRevision(workspaceId, editedPlan)
                .then((saved) => {
                  if (saved) {
                    applyPlan({ ...saved, markdown: draftMarkdown });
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
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-1.5 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 transition-colors disabled:opacity-60 sm:min-h-0 sm:flex-none"
          >
            <span className={isEditing ? 'i-ph:check text-xs text-emerald-400' : 'i-ph:pencil-simple text-xs'} />
            <span>{isEditing ? 'ذخیره ویرایش' : 'ویرایش مستقیم'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy || Boolean(preview)}
            onClick={() => {
              /*
               * Phase 9 — the approval is pinned to one exact revision. The
               * server rejects a stale revision, and a rejected approval must
               * not start an execution.
               */
              const approvedPlan: StructuredPlan = { ...currentPlan };

              setIsSaving(true);
              setApprovalError(null);

              void approveActivePlanRevision(workspaceId, approvedPlan)
                .then((result) => {
                  if (!result.ok) {
                    setApprovalError(result.error || 'تأیید این نسخهٔ پلن ممکن نیست.');

                    return;
                  }

                  const cb = active.onApproveAndBuild;
                  persistActivePlan(workspaceId, null);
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
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 transition-colors disabled:opacity-60 sm:min-h-0 sm:flex-none"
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

      {revisionError && (
        <div className="border-b border-red-500/40 bg-red-500/10 px-5 py-2 text-[11px] text-red-300">
          {revisionError}
        </div>
      )}

      {preview?.section && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-500/10 px-5 py-2 text-[11px] text-amber-300">
          <span>
            پیش‌نمایش بازنویسی بخش «{preview.section.heading}» — هنوز ذخیره نشده
            {typeof preview.untouchedSectionIds?.length === 'number' && preview.untouchedSectionIds.length > 0
              ? ` · ${preview.untouchedSectionIds.length.toLocaleString('fa-IR')} بخش دیگر بیت‌به‌بیت دست‌نخورده می‌ماند`
              : ''}
            .
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isRevising}
              onClick={() => void acceptPreview()}
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 sm:min-h-0 sm:px-2.5 sm:py-1"
            >
              <span className={isRevising ? 'i-ph:circle-notch animate-spin text-xs' : 'i-ph:check text-xs'} />
              <span>تأیید و ثبت نسخهٔ جدید</span>
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-bolt-elements-borderColor px-3.5 text-[11px] text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-3 sm:min-h-0 sm:px-2.5 sm:py-1"
            >
              لغو
            </button>
          </div>
        </div>
      )}

      {historyOpen && (
        <div className="border-b border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/50 px-5 py-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-semibold text-bolt-elements-textSecondary">
              تاریخچهٔ نسخه‌ها ({(history?.length ?? 0).toLocaleString('fa-IR')})
            </span>
            {(history ?? []).map((revision) => (
              <button
                key={revision.revision}
                type="button"
                onClick={() => setViewing(viewing?.revision === revision.revision ? null : revision)}
                className={`inline-flex min-h-9 items-center justify-center rounded-lg border px-2.5 transition-colors ${
                  viewing?.revision === revision.revision
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-400'
                    : 'border-bolt-elements-borderColor text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-3'
                }`}
              >
                نسخه {revision.revision.toLocaleString('fa-IR')} · {REVISION_STATUS_LABEL[revision.status]} ·{' '}
                {new Date(revision.updatedAt).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' })}
              </button>
            ))}
            {history === null && <span className="text-bolt-elements-textTertiary">در حال بارگذاری…</span>}
            {history?.length === 0 && <span className="text-bolt-elements-textTertiary">سابقه‌ای ثبت نشده است.</span>}
          </div>

          {viewing && (
            <div className="mt-2 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-bolt-elements-textSecondary">
                  مطالعهٔ فقط‌خواندنی نسخه {viewing.revision.toLocaleString('fa-IR')}
                </span>
                <button
                  type="button"
                  disabled={isRevising}
                  onClick={() => void restoreRevision(viewing)}
                  className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-emerald-500/50 px-3 text-emerald-400 hover:bg-emerald-500/15 disabled:opacity-60 sm:min-h-0 sm:px-2 sm:py-0.5"
                >
                  <span className="i-ph:arrow-counter-clockwise text-xs" />
                  <span>بازگردانی به این نسخه</span>
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto text-xs leading-6 text-bolt-elements-textSecondary">
                <Markdown>{viewing.markdown}</Markdown>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Hint bar */}
      <div className="border-b border-bolt-elements-borderColor/50 bg-bolt-elements-background-depth-2/30 px-5 py-1.5 text-[11px] leading-6 text-bolt-elements-textSecondary">
        روی دکمهٔ «نظر روی این بخش» هر سرفصل بزنید تا{' '}
        <strong className="font-semibold text-bolt-elements-textPrimary">فقط همان بخش</strong> بازنویسی شود؛ متن
        پیشنهادی را می‌بینید و بعد از تأیید، به‌عنوان نسخهٔ جدید ثبت می‌شود. بقیهٔ پلن دست‌نخورده می‌ماند.
      </div>

      {/* Document / Markdown Editor */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl space-y-5">
          {isEditing ? (
            <textarea
              value={draftMarkdown}
              onChange={(e) => {
                const nextMd = e.target.value;
                setDraftMarkdown(nextMd);
                activePlanStore.set({ ...active, plan: { ...active.plan, markdown: nextMd } });
                persistActivePlan(workspaceId, { ...active.plan, markdown: nextMd });
              }}
              className="min-h-[70vh] w-full resize-none rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/60 p-4 font-sans text-sm leading-7 text-bolt-elements-textPrimary focus:border-emerald-400 focus:outline-none"
            />
          ) : (
            <>
              {preview?.section && (
                <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/40 p-3">
                  <div className="mb-2 grid grid-cols-1 gap-3 xl:grid-cols-2">
                    <div>
                      <div className="mb-1 text-[10px] font-semibold uppercase text-bolt-elements-textTertiary">
                        متن فعلی
                      </div>
                      <div className="max-h-80 overflow-y-auto rounded-lg border border-bolt-elements-borderColor/60 p-2.5 text-xs leading-6 text-bolt-elements-textSecondary">
                        <Markdown>{preview.section.previousText}</Markdown>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-[10px] font-semibold uppercase text-emerald-400">پیشنهاد CodeArt</div>
                      <div className="max-h-80 overflow-y-auto rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-2.5 text-xs leading-6 text-bolt-elements-textPrimary">
                        <Markdown>{preview.section.revisedText}</Markdown>
                      </div>
                    </div>
                  </div>
                  <div className="text-[10px] text-bolt-elements-textTertiary">
                    کل پلن پایین، همان چیزی است که ذخیره می‌شود.
                  </div>
                </div>
              )}

              {renderSectionBlocks(sections, !preview)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
