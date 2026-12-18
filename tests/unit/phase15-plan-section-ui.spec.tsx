/**
 * Phase 15 / item 4 — the section-comment UI.
 *
 * The server side of this feature is covered by `phase15-plan-section-route.spec.ts`
 * and the merge primitive by `phase15-plan-sections.spec.ts`. This suite covers the
 * part neither of them can: what the user actually clicks.
 *
 * The behaviours that matter here are the ones a plan tool gets wrong:
 * - one affordance per section, so a comment can never be aimed at "the document";
 * - a comment produces a **preview** and stores nothing until it is accepted;
 * - the rest of the plan is promised untouched, in the user's own language, before
 *   they accept;
 * - a stale preview fails closed instead of silently starting an execution;
 * - history is browsable and restoring never deletes the revision it replaces.
 *
 * `Markdown` is stubbed so the suite measures this component's wiring instead of
 * the Shiki/Worker pipeline, and the persistence module is stubbed so the network
 * contracts are asserted as calls with exact arguments.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { atom } from 'nanostores';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mergeSectionRevision, splitPlanSections } from '~/lib/orchestrator/plan-sections';
import type { StructuredPlan } from '~/lib/orchestrator/plan-protocol';

const mocks = vi.hoisted(() => ({
  revisePlanSection: vi.fn(),
  commitPlanSection: vi.fn(),
  restorePlan: vi.fn(),
  savePlanToServer: vi.fn(),
  approvePlanOnServer: vi.fn(),
  listPlanRevisionHistory: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('~/lib/persistence/planPersistence', () => ({
  revisePlanSection: mocks.revisePlanSection,
  commitPlanSection: mocks.commitPlanSection,
  restorePlan: mocks.restorePlan,
  savePlanToServer: mocks.savePlanToServer,
  approvePlanOnServer: mocks.approvePlanOnServer,
  listPlanRevisionHistory: mocks.listPlanRevisionHistory,
}));

vi.mock('react-toastify', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

/* `PlanArtifactCard` imports the workbench store at module scope (used by `ActivePlanHost`). */
vi.mock('~/lib/stores/workbench', () => ({
  workbenchStore: {
    currentView: atom('plan'),
    showWorkbench: atom(false),
    selectWorkbenchView: vi.fn(),
  },
}));

vi.mock('~/components/chat/Markdown', () => ({
  Markdown: ({ children }: { children: React.ReactNode }) => <div data-testid="markdown">{children}</div>,
}));

const { activePlanStore, PlanWorkbenchView } = await import('~/components/chat/PlanArtifactCard');

const PLAN_MARKDOWN = `این سند دامنهٔ نسخهٔ اول سامانهٔ رزرو نوبت کلینیک را مشخص می‌کند و خارج از سرفصل‌ها می‌ماند.

## فاز ۱ — راه‌اندازی
ساختار پروژه، توکن‌های هویت بصری و چیدمان RTL در این فاز شکل می‌گیرد.

## فاز ۲ — رزرو نوبت
تقویم، بازه‌های وقت پزشک و پیامک یادآوری در این فاز ساخته می‌شود.

## فاز ۳ — پنل پذیرش
پنل پذیرش با جستجوی بیمار و ثبت یا لغو نوبت حضوری پیاده‌سازی می‌شود.
`;

const SECTIONS = splitPlanSections(PLAN_MARKDOWN);

function makePlan(version = 1): StructuredPlan {
  return {
    id: 'plan-phase15-ui',
    title: 'سامانهٔ رزرو نوبت کلینیک',
    markdown: PLAN_MARKDOWN,
    originalPrompt: 'یک سامانهٔ رزرو نوبت کلینیک با تقویم و پیامک یادآوری بساز',
    version,
  };
}

function mount(plan = makePlan()) {
  const onApproveAndBuild = vi.fn();
  activePlanStore.set({ plan, chatKey: 'phase15-ui', onApproveAndBuild });
  render(<PlanWorkbenchView />);

  return { plan, onApproveAndBuild };
}

/** Mirrors what the server returns for an accepted one-section rewrite. */
function previewFor(sectionId: string, revisedText: string) {
  const sections = splitPlanSections(PLAN_MARKDOWN);
  const merge = mergeSectionRevision({ markdown: PLAN_MARKDOWN, sections, sectionId, revisedSection: revisedText });

  expect(merge.ok).toBe(true);
  expect(merge.error).toBeUndefined();

  const section = sections.find((item) => item.id === sectionId)!;

  return {
    ok: true as const,
    planId: 'plan-phase15-ui',
    baseRevision: 1,
    section: {
      id: section.id,
      heading: section.heading,
      level: section.level,
      previousText: section.text.trimEnd(),
      revisedText,
    },
    mergedMarkdown: merge.markdown,
    untouchedSectionIds: merge.untouchedSectionIds,
  };
}

/**
 * jsdom's Selection cannot be driven from a range here, so the selection is
 * stubbed: what is under test is the component's scoping decision, i.e. whether
 * the highlighted text is trusted when it lies inside the commented section.
 */
function stubSelection(text: string, anchorNode: Node | null) {
  vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => text, anchorNode } as unknown as Selection);
}

function sectionNode(sectionId: string) {
  return document.querySelector(`[data-plan-section="${CSS.escape(sectionId)}"]`)!;
}

/*
 * The component formats numbers and dates through `Intl` with the `fa-IR` locale,
 * whose digit shaping and calendar depend on the ICU build of the running Node.
 * The expectations go through the same formatter so the assertions pin the
 * behaviour ("the server timestamp is shown") instead of one machine's digits.
 */
const fa = (value: number) => value.toLocaleString('fa-IR');
const faDateTime = (iso: string) => new Date(iso).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' });

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset?.());
  activePlanStore.set(null);
});

describe('phase15 section-comment UI', () => {
  it('shows the empty state instead of a broken editor when no plan is open', () => {
    render(<PlanWorkbenchView />);

    expect(screen.getByText(/پلن فعالی باز نیست/)).toBeInTheDocument();
    expect(screen.queryByText('نظر روی این بخش')).toBeNull();
  });

  it('offers exactly one comment affordance per section, preamble included', () => {
    mount();

    const buttons = screen.getAllByRole('button', { name: 'نظر روی این بخش' });

    expect(buttons).toHaveLength(SECTIONS.length);
    expect(SECTIONS).toHaveLength(4);

    /* Every affordance sits inside the section it targets, so the click can be attributed. */
    for (const section of SECTIONS) {
      const host = sectionNode(section.id);
      expect(within(host as HTMLElement).getByRole('button', { name: 'نظر روی این بخش' })).toBeInTheDocument();
    }
  });

  it('keeps the affordance visible without hover because touch screens have none', () => {
    mount();

    const button = screen.getAllByRole('button', { name: 'نظر روی این بخش' })[0];
    const classes = (button.getAttribute('class') ?? '').split(/\s+/);

    expect(classes).toContain('opacity-100');
    expect(classes).toContain('sm:opacity-0');
    expect(classes).toContain('sm:group-hover:opacity-100');
  });

  it('gives every touch control a real tap target and keeps the hover chip off the text', () => {
    mount();

    const button = screen.getAllByRole('button', { name: 'نظر روی این بخش' })[0];
    const chip = (button.getAttribute('class') ?? '').split(/\s+/);
    const host = (sectionNode(SECTIONS[0].id) as HTMLElement).getAttribute('class')?.split(/\s+/) ?? [];

    /* 44px on touch, a 24px chip inside the band reserved from `sm` up. */
    expect(chip).toContain('min-h-11');
    expect(chip).toContain('sm:h-6');
    expect(host).toContain('sm:pt-7');

    fireEvent.click(button);

    for (const label of [/اعمال روی این بخش/, /انصراف/]) {
      const classes = screen.getByRole('button', { name: label }).getAttribute('class')?.split(/\s+/) ?? [];

      expect(classes).toContain('min-h-11');
    }
  });

  it('scopes the comment to the clicked section and forwards the revision it is based on', async () => {
    const { plan } = mount();
    const target = SECTIONS[2];

    mocks.revisePlanSection.mockResolvedValue(previewFor(target.id, `## ${target.heading}\n\nبازنویسی‌شده.`));

    stubSelection('پیامک یادآوری', sectionNode(target.id).querySelector('[data-testid="markdown"]')!.firstChild);

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'نظر روی این بخش' })[2]);
    });

    const box = await screen.findByPlaceholderText(/این بخش را به سه فاز تقسیم کن/);

    /* The heading chip names the section, so the user can see what will change. */
    expect(screen.getByText(target.heading)).toBeInTheDocument();

    /* The highlight is echoed back as a quote, which is the only place with guillemets. */
    expect(screen.getByText(/«پیامک یادآوری»/)).toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'معیار پذیرش هر فاز را بنویس.' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /اعمال روی این بخش/ }));
    });

    expect(mocks.revisePlanSection).toHaveBeenCalledTimes(1);
    expect(mocks.revisePlanSection).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'phase15-ui',
        planId: plan.id,
        baseRevision: plan.version,
        sectionId: target.id,
        comment: 'معیار پذیرش هر فاز را بنویس.',
        selectedText: 'پیامک یادآوری',
      }),
    );
  });

  it('ignores a selection that belongs to another section', async () => {
    const target = SECTIONS[1];
    mocks.revisePlanSection.mockResolvedValue(previewFor(target.id, `## ${target.heading}\n\nبازنویسی‌شده.`));

    mount();

    /* A live selection outside the clicked section must not leak into the request. */
    stubSelection('متن بیرون از بخش', document.createTextNode('بیرون'));

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'نظر روی این بخش' })[1]);
    });

    fireEvent.change(await screen.findByPlaceholderText(/این بخش را به سه فاز تقسیم کن/), {
      target: { value: 'بازنویسی کن' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /اعمال روی این بخش/ }));
    });

    expect(mocks.revisePlanSection.mock.calls[0][0].selectedText).toBeUndefined();
  });

  it('does not send an empty comment to the model', async () => {
    mount();

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'نظر روی این بخش' })[1]);
    });

    fireEvent.change(await screen.findByPlaceholderText(/این بخش را به سه فاز تقسیم کن/), { target: { value: '   ' } });

    expect(screen.getByRole('button', { name: /اعمال روی این بخش/ })).toBeDisabled();
    expect(mocks.revisePlanSection).not.toHaveBeenCalled();
  });

  it('previews the rewrite without storing it and proves the other sections survive', async () => {
    const target = SECTIONS[2];
    const preview = previewFor(target.id, `## ${target.heading}\n\nجستجوی بیمار و ثبت نوبت در دو مرحله.`);

    mocks.revisePlanSection.mockResolvedValue(preview);

    mount();

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'نظر روی این بخش' })[2]);
    });
    fireEvent.change(await screen.findByPlaceholderText(/این بخش را به سه فاز تقسیم کن/), {
      target: { value: 'دقیق‌تر بنویس' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /اعمال روی این بخش/ }));
    });

    expect(screen.getByText(/پیش‌نمایش بازنویسی بخش/)).toBeInTheDocument();
    expect(screen.getByText('متن فعلی')).toBeInTheDocument();
    expect(screen.getByText('پیشنهاد CodeArt')).toBeInTheDocument();
    expect(screen.getByText(/بخش دیگر بیت‌به‌بیت دست‌نخورده می‌ماند/)).toBeInTheDocument();

    /* The live document already shows the merge, so what is accepted is what is read. */
    const documentNodes = Array.from(document.querySelectorAll('[data-plan-section] [data-testid="markdown"]'));

    expect(documentNodes.map((node) => node.textContent).join('')).toBe(preview.mergedMarkdown);

    /* The two panes above it show exactly the one section that changed. */
    const panelNodes = Array.from(document.querySelectorAll('[data-testid="markdown"]')).filter(
      (node) => !node.closest('[data-plan-section]'),
    );

    expect(panelNodes.map((node) => node.textContent)).toEqual([
      preview.section!.previousText,
      preview.section!.revisedText,
    ]);

    /* Nothing is persisted, and no further comment can stack onto an uncommitted preview. */
    expect(mocks.commitPlanSection).not.toHaveBeenCalled();
    expect(mocks.savePlanToServer).not.toHaveBeenCalled();
    expect(screen.queryAllByRole('button', { name: 'نظر روی این بخش' })).toHaveLength(0);
    expect(document.querySelector('[data-plan-section]')?.getAttribute('class')).not.toContain('sm:pt-7');
    expect(screen.getByRole('button', { name: /تأیید و شروع ساخت/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /ویرایش مستقیم/ })).toBeDisabled();
  });

  it('commits the accepted preview as a new revision and reports its number', async () => {
    const target = SECTIONS[2];
    const preview = previewFor(target.id, `## ${target.heading}\n\nجستجوی بیمار و ثبت نوبت در دو مرحله.`);

    mocks.revisePlanSection.mockResolvedValue(preview);
    mocks.commitPlanSection.mockResolvedValue({
      ok: true,
      plan: { ...makePlan(2), markdown: preview.mergedMarkdown },
    });

    const { plan } = mount();

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'نظر روی این بخش' })[2]);
    });
    fireEvent.change(await screen.findByPlaceholderText(/این بخش را به سه فاز تقسیم کن/), {
      target: { value: 'دقیق‌تر بنویس' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /اعمال روی این بخش/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /تأیید و ثبت نسخهٔ جدید/ }));
    });

    expect(mocks.commitPlanSection).toHaveBeenCalledTimes(1);
    expect(mocks.commitPlanSection.mock.calls[0][0]).toMatchObject({
      workspaceId: 'phase15-ui',
      planId: plan.id,
      baseRevision: preview.baseRevision,
      sectionId: target.id,
      revisedSection: preview.section!.revisedText,
    });

    expect(mocks.toastSuccess).toHaveBeenCalledWith(`بخش «${target.heading}» بازنویسی و نسخه 2 ثبت شد.`);

    /* Back to an editable document carrying the merged text and the new version. */
    expect(screen.queryByText(/پیش‌نمایش بازنویسی بخش/)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'نظر روی این بخش' })).toHaveLength(SECTIONS.length);
    expect(activePlanStore.get()?.plan.version).toBe(2);
    expect(activePlanStore.get()?.plan.markdown).toBe(preview.mergedMarkdown);
  });

  it('discards the preview and leaves the plan untouched', async () => {
    const target = SECTIONS[1];

    mount();

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'نظر روی این بخش' })[1]);
    });
    fireEvent.change(await screen.findByPlaceholderText(/این بخش را به سه فاز تقسیم کن/), {
      target: { value: 'بازنویسی کن' },
    });
    mocks.revisePlanSection.mockResolvedValue(previewFor(target.id, `## ${target.heading}\n\nبازنویسی‌شده.`));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /اعمال روی این بخش/ }));
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'لغو' }));
    });

    expect(screen.queryByText(/پیش‌نمایش بازنویسی بخش/)).toBeNull();
    expect(mocks.commitPlanSection).not.toHaveBeenCalled();
    expect(activePlanStore.get()?.plan.markdown).toBe(PLAN_MARKDOWN);
    expect(
      Array.from(document.querySelectorAll('[data-plan-section] [data-testid="markdown"]')).map(
        (node) => node.textContent,
      ),
    ).toEqual(SECTIONS.map((section) => section.text));
  });

  it('reloads the current revision instead of committing onto a stale preview', async () => {
    const target = SECTIONS[1];

    mocks.revisePlanSection.mockResolvedValue({
      ok: false,
      code: 'plan_revision_stale',
      error: 'نسخهٔ پلن عوض شده است.',
    });
    mocks.restorePlan.mockResolvedValue({ ...makePlan(4), markdown: PLAN_MARKDOWN });

    mount();

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'نظر روی این بخش' })[1]);
    });
    fireEvent.change(await screen.findByPlaceholderText(/این بخش را به سه فاز تقسیم کن/), {
      target: { value: 'بازنویسی کن' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /اعمال روی این بخش/ }));
    });

    expect(mocks.restorePlan).toHaveBeenCalledWith('phase15-ui');
    expect(screen.getByText(`نسخه ${fa(4)}`)).toBeInTheDocument();

    /*
     * The reload re-runs the plan-change effect, and that effect must not swallow
     * the explanation: without it the comment box just vanishes.
     */
    expect(screen.getByText('نسخهٔ پلن عوض شده است.')).toBeInTheDocument();
    expect(screen.queryByText(/پیش‌نمایش بازنویسی بخش/)).toBeNull();
    expect(mocks.commitPlanSection).not.toHaveBeenCalled();
    expect(activePlanStore.get()?.plan.version).toBe(4);
  });

  it('lists stored revisions with their server timestamps', async () => {
    mocks.listPlanRevisionHistory.mockResolvedValue([
      {
        planId: 'plan-phase15-ui',
        revision: 3,
        title: 'سامانهٔ رزرو نوبت کلینیک',
        markdown: 'نسخهٔ ۳',
        originalPrompt: 'پرامپت',
        status: 'approved' as const,
        createdAt: '2026-12-16T08:00:00.000Z',
        updatedAt: '2026-12-16T09:30:00.000Z',
      },
      {
        planId: 'plan-phase15-ui',
        revision: 2,
        title: 'سامانهٔ رزرو نوبت کلینیک',
        markdown: 'نسخهٔ ۲',
        originalPrompt: 'پرامپت',
        status: 'superseded' as const,
        createdAt: '2026-12-15T08:00:00.000Z',
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    ]);

    const { plan } = mount();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /تاریخچهٔ نسخه‌ها/ }));
    });

    expect(mocks.listPlanRevisionHistory).toHaveBeenCalledWith('phase15-ui', plan.id);
    expect(await screen.findByText(`تاریخچهٔ نسخه‌ها (${fa(2)})`)).toBeInTheDocument();
    expect(screen.getByText(/تأییدشده/)).toBeInTheDocument();
    expect(screen.getByText(/جایگزین‌شده/)).toBeInTheDocument();

    /* The stamps come from the server record, not from a client-side guess. */
    expect(document.body.textContent).toContain(faDateTime('2026-12-16T09:30:00.000Z'));
    expect(document.body.textContent).toContain(faDateTime('2026-12-15T10:00:00.000Z'));

    /* Reading an old revision is explicitly read-only until restore is pressed. */
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`نسخه ${fa(3)} ·`) }));
    });

    expect(screen.getByText(new RegExp(`مطالعهٔ فقط‌خواندنی نسخه ${fa(3)}`))).toBeInTheDocument();
    expect(screen.getByText('نسخهٔ ۳')).toBeInTheDocument();
    expect(activePlanStore.get()?.plan.markdown).toBe(PLAN_MARKDOWN);
  });

  it('restores an old revision as a new one instead of rewriting history', async () => {
    mocks.listPlanRevisionHistory.mockResolvedValue([
      {
        planId: 'plan-phase15-ui',
        revision: 2,
        title: 'عنوان قدیمی',
        markdown: 'متن نسخهٔ ۲',
        originalPrompt: 'پرامپت',
        status: 'superseded' as const,
        createdAt: '2026-12-15T08:00:00.000Z',
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    ]);
    mocks.savePlanToServer.mockResolvedValue({ ok: true, plan: { ...makePlan(5), markdown: 'متن نسخهٔ ۲' } });

    mount();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /تاریخچهٔ نسخه‌ها/ }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(`نسخه ${fa(2)} ·`) }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /بازگردانی به این نسخه/ }));
    });

    expect(mocks.savePlanToServer).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'phase15-ui',
        plan: expect.objectContaining({ markdown: 'متن نسخهٔ ۲', version: 1 }),
      }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(`نسخهٔ ${2} بازیابی شد و به‌عنوان نسخهٔ جدید ثبت شد.`);
    expect(activePlanStore.get()?.plan.version).toBe(5);

    /* The strip collapses and the editor now carries the restored text. */
    expect(screen.queryByText(/مطالعهٔ فقط‌خواندنی نسخه/)).toBeNull();
    expect(screen.getByText('متن نسخهٔ ۲')).toBeInTheDocument();
  });

  it('refuses to start an execution when the approval is rejected', async () => {
    mocks.approvePlanOnServer.mockResolvedValue({
      ok: false,
      code: 'plan_revision_stale',
      error: 'این نسخه دیگر جاری نیست.',
    });

    const { onApproveAndBuild } = mount();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /تأیید و شروع ساخت/ }));
    });

    expect(mocks.approvePlanOnServer).toHaveBeenCalledWith({
      workspaceId: 'phase15-ui',
      planId: 'plan-phase15-ui',
      revision: 1,
    });
    expect(screen.getByText('این نسخه دیگر جاری نیست.')).toBeInTheDocument();
    expect(onApproveAndBuild).not.toHaveBeenCalled();
    expect(activePlanStore.get()).not.toBeNull();
  });
});
