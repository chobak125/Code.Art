import { beforeEach, describe, expect, it } from 'vitest';
import {
  activityTimelineStore,
  finishActivityTimelineTurn,
  formatElapsedDurationFa,
  hasTimelineForMessage,
  openTimelineForMessage,
  recordFileEditActivity,
  saveTimelineForMessage,
  startActivityTimelineTurn,
  upsertActivityEntry,
} from './activityTimeline';

describe('activityTimeline store', () => {
  beforeEach(() => {
    startActivityTimelineTurn();
  });

  it('starts a clean turn and records thought, edit, and screenshot entries', () => {
    const startState = activityTimelineStore.get();
    expect(startState.turnStartedAt).toBeTypeOf('number');
    expect(startState.turnFinishedAt).toBeNull();
    expect(startState.entries).toHaveLength(0);

    upsertActivityEntry({
      id: 'thought-1',
      kind: 'thought',
      status: 'in-progress',
      title: 'تحلیل معماری صفحه رزرو',
      startedAt: Date.now() - 4000,
    });

    upsertActivityEntry({
      id: 'thought-1',
      kind: 'thought',
      status: 'complete',
      title: 'تحلیل معماری صفحه رزرو',
    });

    upsertActivityEntry({
      id: 'edit-1',
      kind: 'edit',
      status: 'complete',
      title: 'ویرایش src/App.tsx',
      filePath: 'src/App.tsx',
      addedLines: 24,
      removedLines: 5,
    });

    upsertActivityEntry({
      id: 'screenshot-desktop',
      kind: 'screenshot',
      status: 'complete',
      title: 'بررسی بصری پیش‌نمایش دسکتاپ',
      screenshotDataUrl: 'data:image/jpeg;base64,ZmFrZQ==',
      viewport: 'desktop',
    });

    const state = activityTimelineStore.get();
    expect(state.entries).toHaveLength(3);
    expect(state.entries[0].durationSec).toBeGreaterThanOrEqual(4);
    expect(state.entries[1].addedLines).toBe(24);
    expect(state.entries[2].viewport).toBe('desktop');
  });

  it('closes any remaining in-progress entries when finishing a turn', () => {
    upsertActivityEntry({
      id: 'cmd-1',
      kind: 'command',
      status: 'in-progress',
      title: 'اجرای تست بیلد',
    });

    finishActivityTimelineTurn();

    const state = activityTimelineStore.get();
    expect(state.turnFinishedAt).toBeTypeOf('number');
    expect(state.entries[0].status).toBe('complete');
    expect(state.entries[0].durationSec).toBeGreaterThanOrEqual(1);
  });

  it('formats elapsed durations in natural Persian', () => {
    expect(formatElapsedDurationFa(4000)).toContain('ثانیه');
    expect(formatElapsedDurationFa(125000)).toContain('دقیقه');
    expect(formatElapsedDurationFa(125000)).toContain('ثانیه');
  });

  it('computes +N / -M line diffs when recording API file edits', () => {
    recordFileEditActivity(
      '/home/project/src/App.tsx',
      'const a = 1;\nconst b = 2;',
      'const a = 1;\nconst b = 3;\nconst c = 4;',
    );

    const state = activityTimelineStore.get();
    const edit = state.entries.find((e) => e.kind === 'edit');
    expect(edit?.filePath).toBe('src/App.tsx');
    expect(edit?.addedLines).toBe(2);
    expect(edit?.removedLines).toBe(1);
    expect(edit?.diffPreview).toContain('- const b = 2;');
    expect(edit?.diffPreview).toContain('+ const c = 4;');
  });

  it('saves and reopens per-message timelines across turns', () => {
    upsertActivityEntry({ id: 'step-m1', kind: 'thought', status: 'complete', title: 'تحلیل پیام اول' });
    saveTimelineForMessage('msg-1');

    startActivityTimelineTurn();
    upsertActivityEntry({ id: 'step-m2', kind: 'thought', status: 'complete', title: 'تحلیل پیام دوم' });
    saveTimelineForMessage('msg-2');

    expect(hasTimelineForMessage('msg-1')).toBe(true);
    expect(openTimelineForMessage('msg-1')).toBe(true);
    expect(activityTimelineStore.get().entries[0].title).toBe('تحلیل پیام اول');
  });
});
