import { getMessageText, getMessageRunInfo, type AnyMessage } from '~/lib/persistence/messageMigration';

/**
 * Phase 10 — the pure logic of the conversation actions.
 *
 * Every action produces a **new transcript** instead of mutating the current
 * one. The previous history is never overwritten: the caller replaces the
 * visible transcript with the returned one, and the old messages stay in the
 * server-side journal and in the branch of the run.
 *
 * The functions here are deliberately pure so the behaviour can be asserted
 * without a browser, a server or a model.
 */

export interface ConversationActionResult {
  /**
   * The transcript the action starts from.
   *
   * For an edit it ends with the edited user message, for a regenerate it ends
   * with the user message the assistant answered, for a retry and a continue it
   * ends with the message the action was triggered from.
   */
  messages: AnyMessage[];

  /** The prompt that must be executed. */
  prompt: string;

  /** The id of the message the action was triggered from. */
  sourceMessageId: string;

  /** The run the action derives from, when it is known. */
  parentRunId?: string;

  /** The branch the action belongs to. */
  rootRunId?: string;

  /** The revision the new run must use. */
  revision: number;
}

function indexOfMessage(messages: AnyMessage[], messageId: string): number {
  return messages.findIndex((message) => message.id === messageId);
}

function runInfoOf(message: AnyMessage | undefined) {
  return message ? getMessageRunInfo(message) : undefined;
}

/**
 * The revision the next run of a branch must use.
 *
 * The revision is one above the highest revision seen in the branch, so a
 * regenerated and then edited message never reuses a revision number.
 */
export function nextRevisionFor(messages: AnyMessage[], sourceMessageId: string): number {
  const source = messages.find((message) => message.id === sourceMessageId);
  const info = runInfoOf(source);

  if (!info) {
    return 1;
  }

  let highest = info.revision;

  for (const message of messages) {
    const candidate = runInfoOf(message);

    if (candidate && candidate.rootRunId === info.rootRunId && candidate.revision > highest) {
      highest = candidate.revision;
    }
  }

  return highest + 1;
}

/**
 * Builds the transcript of an **edit** of a user message.
 *
 * The messages after the edited one are dropped from the visible transcript,
 * because the answer they belong to no longer applies. The previous answer
 * itself is not deleted: it stays in the run branch.
 */
export function buildEditAction(messages: AnyMessage[], messageId: string, newText: string): ConversationActionResult {
  const index = indexOfMessage(messages, messageId);

  if (index === -1) {
    throw new Error('پیام کاربر برای ویرایش یافت نشد.');
  }

  const message = messages[index];
  const text = newText.trim();

  if (!text) {
    throw new Error('متن ویرایش‌شده نمی‌تواند خالی باشد.');
  }

  const info = runInfoOf(message);

  const edited: AnyMessage = {
    ...message,
    content: text,
    parts: [{ type: 'text', text }],
    metadata: {
      ...(message.metadata && typeof message.metadata === 'object' ? message.metadata : {}),
      edited: true,
    },
  };

  return {
    messages: [...messages.slice(0, index), edited],
    prompt: text,
    sourceMessageId: messageId,
    ...(info?.runId ? { parentRunId: info.runId } : {}),
    ...(info?.rootRunId ? { rootRunId: info.rootRunId } : {}),
    revision: nextRevisionFor(messages, messageId),
  };
}

/**
 * Builds the transcript of a **regenerate** of an assistant message.
 *
 * The assistant message itself is dropped from the visible transcript and the
 * request is repeated with the exact same prompt, context and model selection.
 */
export function buildRegenerateAction(messages: AnyMessage[], assistantMessageId: string): ConversationActionResult {
  const index = indexOfMessage(messages, assistantMessageId);

  if (index === -1) {
    throw new Error('پیام دستیار برای تولید دوباره یافت نشد.');
  }

  const assistant = messages[index];

  if (assistant.role !== 'assistant') {
    throw new Error('فقط پاسخ دستیار را می‌توان دوباره تولید کرد.');
  }

  /*
   * The prompt of the regenerate is the last user message before the assistant
   * answer, so the model receives the same request it received the first time.
   */
  let userIndex = -1;

  for (let cursor = index - 1; cursor >= 0; cursor--) {
    if (messages[cursor].role === 'user') {
      userIndex = cursor;

      break;
    }
  }

  if (userIndex === -1) {
    throw new Error('برای تولید دوباره، پیام کاربر یافت نشد.');
  }

  const source = messages[userIndex];
  const info = runInfoOf(source);
  const truncated = messages.slice(0, userIndex + 1);

  return {
    messages: truncated,
    prompt: getMessageText(source),
    sourceMessageId: source.id ?? userIndex.toString(),
    ...(info?.runId ? { parentRunId: info.runId } : {}),
    ...(info?.rootRunId ? { rootRunId: info.rootRunId } : {}),
    revision: nextRevisionFor(messages, source.id ?? ''),
  };
}

/**
 * Builds the transcript of a **retry** of a failed run.
 *
 * The retry repeats the request of the message it was triggered from. The
 * prompt, the context and the model selection are preserved exactly, so a retry
 * cannot silently change what the model is asked to do.
 */
export function buildRetryAction(messages: AnyMessage[], messageId: string): ConversationActionResult {
  const index = indexOfMessage(messages, messageId);

  if (index === -1) {
    throw new Error('پیام برای تلاش دوباره یافت نشد.');
  }

  const message = messages[index];
  const info = runInfoOf(message);

  const source = message.role === 'user' ? message : findPrecedingUserMessage(messages, index);

  if (!source) {
    throw new Error('برای تلاش دوباره، پیام کاربر یافت نشد.');
  }

  const truncated = messages.slice(0, indexOfMessage(messages, source.id ?? '') + 1);

  return {
    messages: truncated,
    prompt: getMessageText(source),
    sourceMessageId: source.id ?? messageId,
    ...(info?.runId ? { parentRunId: info.runId } : {}),
    ...(info?.rootRunId ? { rootRunId: info.rootRunId } : {}),
    revision: nextRevisionFor(messages, source.id ?? ''),
  };
}

/**
 * Builds the transcript of a **continue** from a message.
 *
 * The continue keeps everything up to the message and asks the model to carry
 * on from that exact point, which is the "continue from a message" behaviour of
 * a production-grade conversation.
 */
export function buildContinueAction(messages: AnyMessage[], messageId: string): ConversationActionResult {
  const index = indexOfMessage(messages, messageId);

  if (index === -1) {
    throw new Error('پیام برای ادامه یافت نشد.');
  }

  const message = messages[index];
  const info = runInfoOf(message);

  return {
    messages: messages.slice(0, index + 1),
    prompt: getMessageText(message) || 'ادامه بده',
    sourceMessageId: messageId,
    ...(info?.runId ? { parentRunId: info.runId } : {}),
    ...(info?.rootRunId ? { rootRunId: info.rootRunId } : {}),
    revision: nextRevisionFor(messages, messageId),
  };
}

/**
 * Builds the transcript of a **branch** from a message.
 *
 * A branch keeps the history up to the message and starts a new branch with
 * its own root run, so the two histories never overwrite each other.
 */
export function buildBranchAction(messages: AnyMessage[], messageId: string): ConversationActionResult {
  const index = indexOfMessage(messages, messageId);

  if (index === -1) {
    throw new Error('پیام برای انشعاب یافت نشد.');
  }

  const message = messages[index];
  const info = runInfoOf(message);

  return {
    messages: messages.slice(0, index + 1),
    prompt: getMessageText(message),
    sourceMessageId: messageId,
    ...(info?.runId ? { parentRunId: info.runId } : {}),
    revision: 1,
  };
}

function findPrecedingUserMessage(messages: AnyMessage[], beforeIndex: number): AnyMessage | undefined {
  for (let cursor = beforeIndex; cursor >= 0; cursor--) {
    if (messages[cursor].role === 'user') {
      return messages[cursor];
    }
  }

  return undefined;
}
