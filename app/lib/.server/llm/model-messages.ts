import { convertToModelMessages, pruneMessages, type ModelMessage, type UIMessage } from 'ai';

const MAX_OLDER_TOOL_OUTPUT_CHARS = 4_000;
const PRESERVE_RECENT_MESSAGES = 6;

/**
 * Compacts oversized tool outputs from older turns in long Agent Mode sessions
 * while keeping the initial user message and the most recent turns 100% verbatim.
 */
export function compactOlderToolMessages(messages: ModelMessage[]): ModelMessage[] {
  if (messages.length <= PRESERVE_RECENT_MESSAGES + 1) {
    return messages;
  }

  const cutoff = messages.length - PRESERVE_RECENT_MESSAGES;

  return messages.map((msg, idx) => {
    if (idx === 0 || idx >= cutoff || msg.role !== 'tool' || !Array.isArray(msg.content)) {
      return msg;
    }

    let modified = false;

    const nextContent = msg.content.map((part: any) => {
      if (part?.type !== 'tool-result') {
        return part;
      }

      const rawOutput = part.output;

      if (typeof rawOutput === 'string' && rawOutput.length > MAX_OLDER_TOOL_OUTPUT_CHARS) {
        modified = true;

        return {
          ...part,
          output: `${rawOutput.slice(0, MAX_OLDER_TOOL_OUTPUT_CHARS)}\n...[compacted ${rawOutput.length - MAX_OLDER_TOOL_OUTPUT_CHARS} chars from earlier step]`,
        };
      }

      if (
        rawOutput &&
        typeof rawOutput === 'object' &&
        typeof rawOutput.value === 'string' &&
        rawOutput.value.length > MAX_OLDER_TOOL_OUTPUT_CHARS
      ) {
        modified = true;

        return {
          ...part,
          output: {
            ...rawOutput,
            value: `${rawOutput.value.slice(0, MAX_OLDER_TOOL_OUTPUT_CHARS)}\n...[compacted ${rawOutput.value.length - MAX_OLDER_TOOL_OUTPUT_CHARS} chars from earlier step]`,
          },
        };
      }

      return part;
    });

    return modified ? ({ ...msg, content: nextContent } as ModelMessage) : msg;
  });
}

/** Pruning uses model-message content; UI messages carry their content in parts. */
export async function prepareModelMessages(messages: UIMessage[]) {
  const converted = await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true });
  const pruned = pruneMessages({ messages: converted });

  return compactOlderToolMessages(pruned);
}
