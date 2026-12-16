import { describe, expect, it } from 'vitest';
import {
  buildBranchAction,
  buildContinueAction,
  buildEditAction,
  buildRegenerateAction,
  buildRetryAction,
  nextRevisionFor,
} from '~/lib/orchestrator/conversation-actions';
import { getMessageRunInfo, withMessageRunInfo, type AnyMessage } from '~/lib/persistence/messageMigration';

/**
 * Phase 10 — the pure behaviour of the conversation actions.
 *
 * The actions must never overwrite the history: they return a **new** transcript
 * and they carry the revision of the new run. These tests assert that contract
 * without a browser, a server or a model.
 */

function userMessage(id: string, text: string, run?: { runId: string; rootRunId: string; revision: number }) {
  const message: AnyMessage = {
    id,
    role: 'user',
    content: text,
    parts: [{ type: 'text', text }],
  };

  return run ? withMessageRunInfo(message, run) : message;
}

function assistantMessage(id: string, text: string) {
  return {
    id,
    role: 'assistant',
    content: text,
    parts: [{ type: 'text', text }],
  } satisfies AnyMessage;
}

describe('Phase 10: conversation actions', () => {
  it('edits a user message without overwriting the previous history', () => {
    const messages = [
      userMessage('u1', 'اولین درخواست'),
      assistantMessage('a1', 'پاسخ اول'),
      userMessage('u2', 'درخواست دوم'),
      assistantMessage('a2', 'پاسخ دوم'),
    ];

    const result = buildEditAction(messages, 'u2', 'درخواست دوم ویرایش‌شده');

    expect(result.prompt).toBe('درخواست دوم ویرایش‌شده');
    expect(result.sourceMessageId).toBe('u2');
    expect(result.messages).toHaveLength(3);
    expect(result.messages.at(-1)?.id).toBe('u2');

    const edited = result.messages.at(-1)!;
    const parts = edited.parts as Array<{ type: string; text?: string }>;

    expect(parts[0]?.text).toBe('درخواست دوم ویرایش‌شده');

    /*
     * The original array is untouched: the action returns a new transcript
     * instead of mutating the history that is already on screen.
     */
    expect(messages[2].content).toBe('درخواست دوم');
  });

  it('rejects an empty edit', () => {
    const messages = [userMessage('u1', 'متن')];

    expect(() => buildEditAction(messages, 'u1', '   ')).toThrow(/خالی/);
  });

  it('rejects an edit of a message that does not exist', () => {
    expect(() => buildEditAction([userMessage('u1', 'متن')], 'missing', 'متن جدید')).toThrow(/یافت نشد/);
  });

  it('regenerates the answer of a message with the same prompt and context', () => {
    const messages = [
      userMessage('u1', 'یک برنامه بساز'),
      assistantMessage('a1', 'پاسخ اول'),
      userMessage('u2', 'یک برنامه بساز'),
      assistantMessage('a2', 'پاسخ دوم'),
    ];

    const result = buildRegenerateAction(messages, 'a2');

    expect(result.prompt).toBe('یک برنامه بساز');
    expect(result.sourceMessageId).toBe('u2');

    /*
     * The transcript keeps the whole history up to the user message the answer
     * belongs to. The assistant answer itself is dropped, because it is the one
     * that is being regenerated.
     */
    expect(result.messages).toHaveLength(3);
    expect(result.messages.at(-1)?.id).toBe('u2');
    expect(result.messages.some((message) => message.id === 'a2')).toBe(false);
  });

  it('refuses to regenerate a user message', () => {
    const messages = [userMessage('u1', 'متن')];

    expect(() => buildRegenerateAction(messages, 'u1')).toThrow(/پاسخ دستیار/);
  });

  it('retries a failed run with the exact same prompt', () => {
    const messages = [
      userMessage('u1', 'درخواست اول'),
      assistantMessage('a1', 'پاسخ اول'),
      userMessage('u2', 'درخواست دوم'),
      assistantMessage('a2', 'پاسخ ناموفق'),
    ];

    const result = buildRetryAction(messages, 'a2');

    expect(result.prompt).toBe('درخواست دوم');
    expect(result.sourceMessageId).toBe('u2');
    expect(result.messages).toHaveLength(3);
  });

  it('continues from a message and keeps everything before it', () => {
    const messages = [
      userMessage('u1', 'درخواست اول'),
      assistantMessage('a1', 'پاسخ اول'),
      userMessage('u2', 'درخواست دوم'),
    ];

    const result = buildContinueAction(messages, 'a1');

    expect(result.messages).toHaveLength(2);
    expect(result.sourceMessageId).toBe('a1');
    expect(result.prompt).toBe('پاسخ اول');
  });

  it('branches from a message and starts a new revision', () => {
    const messages = [
      userMessage('u1', 'درخواست اول'),
      assistantMessage('a1', 'پاسخ اول'),
      userMessage('u2', 'درخواست دوم'),
    ];

    const result = buildBranchAction(messages, 'u1');

    expect(result.messages).toHaveLength(1);
    expect(result.revision).toBe(1);
  });

  it('bumps the revision inside a branch instead of reusing it', () => {
    const branch = { runId: 'run-root', rootRunId: 'run-root', revision: 2 };

    const messages = [
      userMessage('u1', 'اولی', branch),
      assistantMessage('a1', 'پاسخ اول'),
      userMessage('u2', 'دومی', { runId: 'run-2', rootRunId: 'run-root', revision: 3 }),
    ];

    expect(nextRevisionFor(messages, 'u1')).toBe(4);

    const result = buildEditAction(messages, 'u1', 'ویرایش');

    expect(result.revision).toBe(4);
    expect(result.rootRunId).toBe('run-root');
    expect(result.parentRunId).toBe('run-root');
  });

  it('keeps the run metadata on the message so the tree survives a reload', () => {
    const message = withMessageRunInfo(userMessage('u1', 'متن'), {
      runId: 'run-1',
      parentRunId: 'run-0',
      rootRunId: 'run-0',
      revision: 2,
      action: 'edit',
      status: 'completed',
    });

    const info = getMessageRunInfo(message);

    expect(info?.runId).toBe('run-1');
    expect(info?.parentRunId).toBe('run-0');
    expect(info?.rootRunId).toBe('run-0');
    expect(info?.revision).toBe(2);
    expect(info?.action).toBe('edit');
    expect(info?.status).toBe('completed');
  });

  it('reports no run metadata for a message that has none', () => {
    expect(getMessageRunInfo(userMessage('u1', 'متن'))).toBeUndefined();
  });
});
