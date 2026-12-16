import type { UIMessage } from 'ai';
import { memo, Fragment } from 'react';
import { Markdown } from './Markdown';
import { ThinkingDetails } from './Thinking';
import { ToolInvocations } from './ToolInvocations';
import Popover from '~/components/ui/Popover';
import WithTooltip from '~/components/ui/Tooltip';
import { estimateMessageUsdCost, formatUsdCost } from '~/lib/billing/cost-format';
import {
  getMessageAnnotations,
  getMessageText,
  getReasoningText,
  isToolPart,
  type AnyMessage,
  type AnyPart,
} from '~/lib/persistence/messageMigration';
import { hasTimelineForMessage, openTimelineForMessage } from '~/lib/stores/activityTimeline';
import { workbenchStore } from '~/lib/stores/workbench';
import type { ToolCallAnnotation } from '~/types/context';
import type { ProviderInfo } from '~/types/model';
import { WORK_DIR } from '~/utils/constants';

interface AssistantMessageProps {
  content?: unknown;
  annotations?: unknown;
  messageId?: string;
  onRewind?: (messageId: string) => void;
  onFork?: (messageId: string) => void;

  /** Regenerates this answer with the same prompt, context and model selection. */
  onRegenerate?: (messageId: string) => void;

  /** Retries a failed run from its last valid checkpoint. */
  onRetry?: (messageId: string) => void;

  /** Continues the conversation from this message. */
  onContinue?: (messageId: string) => void;

  /** The real status of the run that produced this message. */
  runStatus?: 'queued' | 'running' | 'blocked' | 'failed' | 'cancelled' | 'completed';

  /** The revision of this message inside its branch. */
  revision?: number;

  /** The branch this message belongs to. */
  rootRunId?: string;
  append?: (message: UIMessage) => void;
  chatMode?: 'discuss' | 'build';
  setChatMode?: (mode: 'discuss' | 'build') => void;
  model?: string;
  provider?: ProviderInfo;
  parts: AnyPart[] | undefined;
  addToolResult: (options: { tool: string; toolCallId: string; output: unknown }) => void;

  /** When true, the parent message is still receiving tokens from the LLM. */
  isStreaming?: boolean;
}

/**
 * Phase 10 — the real status of a run, shown instead of a spinner.
 *
 * The labels are shared with the user message bubble so both sides of a turn
 * describe the same run in the same words.
 */
export const RUN_STATUS_LABELS: Record<string, string> = {
  queued: 'در صف',
  running: 'در حال اجرا',
  blocked: 'متوقف‌شده',
  failed: 'ناموفق',
  cancelled: 'لغو شده',
  completed: 'کامل شده',
};

function openArtifactInWorkbench(filePath: string) {
  filePath = normalizedFilePath(filePath);

  if (workbenchStore.currentView.get() !== 'code') {
    workbenchStore.currentView.set('code');
  }

  workbenchStore.setSelectedFile(`${WORK_DIR}/${filePath}`);
}

function normalizedFilePath(path: string) {
  let normalizedPath = path;

  if (normalizedPath.startsWith(WORK_DIR)) {
    normalizedPath = path.replace(WORK_DIR, '');
  }

  if (normalizedPath.startsWith('/')) {
    normalizedPath = normalizedPath.slice(1);
  }

  return normalizedPath;
}

export const AssistantMessage = memo(
  ({
    content,
    annotations,
    messageId,
    onRewind,
    onFork,
    onRegenerate,
    onRetry,
    onContinue,
    runStatus,
    revision,
    rootRunId,
    append,
    chatMode,
    setChatMode,
    model,
    provider,
    parts,
    addToolResult,
    isStreaming = false,
  }: AssistantMessageProps) => {
    /*
     * Chat.client.tsx:649 deliberately replaces assistant `content` with the
     * parsed stream, where artifacts and actions have already been extracted.
     * So `content` wins when present and parts are only the fallback; swapping
     * the order would render raw <boltArtifact> tags into the bubble.
     */
    const messageText = typeof content === 'string' ? content : getMessageText({ parts });
    const reasoningText = getReasoningText({ parts } as AnyMessage);

    const filteredAnnotations = getMessageAnnotations({ annotations, parts } as AnyMessage);

    const chatSummaryAnnotation = filteredAnnotations.find((annotation) => annotation.type === 'chatSummary');
    const chatSummary: string | undefined = chatSummaryAnnotation?.summary;

    const codeContextAnnotation = filteredAnnotations.find((annotation) => annotation.type === 'codeContext');
    const codeContext: string[] | undefined = codeContextAnnotation?.files;

    const usageAnnotation = filteredAnnotations.find((annotation) => annotation.type === 'usage');

    /*
     * getMessageAnnotations flattens an object payload onto the annotation, so a
     * data-usage part arrives as { type: 'usage', totalTokens, ... }. The
     * `value` branch is kept for hand-written or legacy payloads.
     */
    const usageData = (usageAnnotation?.value ?? usageAnnotation) as Record<string, unknown> | undefined;

    const usage =
      usageData &&
      typeof usageData.totalTokens === 'number' &&
      typeof usageData.promptTokens === 'number' &&
      typeof usageData.completionTokens === 'number'
        ? {
            completionTokens: usageData.completionTokens,
            promptTokens: usageData.promptTokens,
            totalTokens: usageData.totalTokens,
          }
        : undefined;

    const estimatedCostUsd =
      typeof usageData?.estimatedCostUsd === 'number'
        ? usageData.estimatedCostUsd
        : usage
          ? estimateMessageUsdCost({
              provider: provider?.name,
              model,
              promptTokens: usage.promptTokens,
              completionTokens: usage.completionTokens,
            })
          : null;

    /*
     * Note the tool filter: `part.type === 'tool-invocation'` also type checks
     * against v5's `tool-${string}` discriminant, so it kept compiling while
     * silently returning an empty array once the discriminant changed, taking
     * the whole MCP panel with it. isToolPart matches both.
     */
    const toolInvocations = parts?.filter((part) => isToolPart(part));

    const toolCallAnnotations = filteredAnnotations.filter(
      (annotation) => annotation.type === 'toolCall',
    ) as ToolCallAnnotation[];

    const runStatusLabel = runStatus ? RUN_STATUS_LABELS[runStatus] : undefined;

    const runMeta = (runStatusLabel || (revision && revision > 1) || rootRunId) && (
      <div className="flex items-center gap-2 text-xs text-bolt-elements-textSecondary mt-1">
        {runStatusLabel && (
          <span
            data-run-status={runStatus}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-bolt-elements-bg-secondary"
          >
            {runStatusLabel}
          </span>
        )}
        {revision && revision > 1 && (
          <span data-run-revision={revision} title="نسخهٔ این پاسخ در شاخهٔ گفتگو">
            نسخه {revision}
          </span>
        )}
        {rootRunId && (
          <span data-run-root={rootRunId} title="شاخهٔ گفتگو" className="truncate max-w-[12rem]">
            شاخه {rootRunId.slice(0, 8)}
          </span>
        )}
      </div>
    );

    const hasConversationActions = Boolean(onRegenerate || onRetry || onContinue);

    return (
      <div className="overflow-hidden w-full">
        <>
          <div className=" flex gap-2 items-center text-sm text-bolt-elements-textSecondary mb-2">
            {(codeContext || chatSummary) && (
              <Popover side="right" align="start" trigger={<div className="i-ph:info" />}>
                {chatSummary && (
                  <div className="max-w-chat">
                    <div className="summary max-h-96 flex flex-col">
                      <h2 className="border border-bolt-elements-borderColor rounded-md p4">خلاصه</h2>
                      <div style={{ zoom: 0.7 }} className="overflow-y-auto m4">
                        <Markdown>{chatSummary}</Markdown>
                      </div>
                    </div>
                    {codeContext && (
                      <div className="code-context flex flex-col p4 border border-bolt-elements-borderColor rounded-md">
                        <h2>فایل‌های زمینه</h2>
                        <div className="flex gap-4 mt-4 bolt" style={{ zoom: 0.6 }}>
                          {codeContext.map((x) => {
                            const normalized = normalizedFilePath(x);
                            return (
                              <Fragment key={normalized}>
                                <code
                                  className="bg-bolt-elements-artifacts-inlineCode-background text-bolt-elements-artifacts-inlineCode-text px-1.5 py-1 rounded-md text-bolt-elements-item-contentAccent hover:underline cursor-pointer"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    openArtifactInWorkbench(normalized);
                                  }}
                                >
                                  {normalized}
                                </code>
                              </Fragment>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="context"></div>
              </Popover>
            )}
            <div className="flex w-full items-center justify-between">
              {usage && (
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    توکن مصرفی: {usage.totalTokens.toLocaleString('fa-IR')} (ورودی:{' '}
                    {usage.promptTokens.toLocaleString('fa-IR')}، خروجی:{' '}
                    {usage.completionTokens.toLocaleString('fa-IR')})
                  </span>
                  {estimatedCostUsd !== null && estimatedCostUsd > 0 && (
                    <span
                      dir="ltr"
                      title="هزینه تخمینی این پیام به دلار (USD)"
                      className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 font-mono text-xs"
                    >
                      {formatUsdCost(estimatedCostUsd)}
                    </span>
                  )}
                </div>
              )}
              {(onRewind || onFork || hasConversationActions || (messageId && hasTimelineForMessage(messageId))) &&
                messageId && (
                  <div className="flex gap-2 flex-col lg:flex-row ms-auto">
                    {hasTimelineForMessage(messageId) && (
                      <WithTooltip tooltip="جزئیات مسیر اجرا">
                        <button
                          aria-label="جزئیات مسیر اجرا"
                          onClick={() => {
                            if (openTimelineForMessage(messageId)) {
                              workbenchStore.showWorkbench.set(true);
                              workbenchStore.selectWorkbenchView('details', { userInitiated: true });
                            }
                          }}
                          key="i-ph:list-bullets"
                          className="i-ph:list-bullets text-xl text-bolt-elements-textSecondary hover:text-accent-400 transition-colors"
                        />
                      </WithTooltip>
                    )}
                    {onRewind && (
                      <WithTooltip tooltip="بازگشت به این مرحله">
                        <button
                          aria-label="بازگشت به این مرحله"
                          onClick={() => onRewind(messageId)}
                          key="i-ph:arrow-u-up-left"
                          className="i-ph:arrow-u-up-left text-xl text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors"
                        />
                      </WithTooltip>
                    )}
                    {onFork && (
                      <WithTooltip tooltip="انشعاب گفتگو از این پیام">
                        <button
                          onClick={() => onFork(messageId)}
                          key="i-ph:git-fork"
                          className="i-ph:git-fork text-xl text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors"
                        />
                      </WithTooltip>
                    )}
                    {onRegenerate && (
                      <WithTooltip tooltip="تولید دوبارهٔ این پاسخ">
                        <button
                          aria-label="تولید دوبارهٔ این پاسخ"
                          onClick={() => onRegenerate(messageId)}
                          key="i-ph:arrow-clockwise"
                          className="i-ph:arrow-clockwise text-xl text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors"
                        />
                      </WithTooltip>
                    )}
                    {onContinue && (
                      <WithTooltip tooltip="ادامه از این پیام">
                        <button
                          aria-label="ادامه از این پیام"
                          onClick={() => onContinue(messageId)}
                          key="i-ph:play"
                          className="i-ph:play text-xl text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors"
                        />
                      </WithTooltip>
                    )}
                    {onRetry && (
                      <WithTooltip tooltip="تلاش دوباره">
                        <button
                          aria-label="تلاش دوباره"
                          onClick={() => onRetry(messageId)}
                          key="i-ph:arrow-u-up-left"
                          className="i-ph:arrow-u-up-left text-xl text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors"
                        />
                      </WithTooltip>
                    )}
                  </div>
                )}
            </div>
          </div>
        </>
        <ThinkingDetails text={reasoningText} />
        {runMeta}
        {chatMode === 'build' && toolInvocations && toolInvocations.length > 0 && (
          <ToolInvocations
            toolInvocations={toolInvocations}
            toolCallAnnotations={toolCallAnnotations}
            addToolResult={addToolResult}
            orderedParts={parts}
          />
        )}
        {(chatMode !== 'build' || !toolInvocations || toolInvocations.length === 0) && (
          <Markdown
            append={append}
            chatMode={chatMode}
            setChatMode={setChatMode}
            model={model}
            provider={provider}
            isStreaming={isStreaming}
            html
          >
            {messageText}
          </Markdown>
        )}
        {chatMode !== 'build' && toolInvocations && toolInvocations.length > 0 && (
          <ToolInvocations
            toolInvocations={toolInvocations}
            toolCallAnnotations={toolCallAnnotations}
            addToolResult={addToolResult}
          />
        )}
      </div>
    );
  },
);
