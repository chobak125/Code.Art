import { streamText as _streamText, type ModelMessage, type TextStreamPart, type ToolSet, type UIMessage } from 'ai';
import { withAgentStreamDeadlines, withAgentToolCallRecovery } from './agent-stream';
import { MAX_TOKENS, PROVIDER_COMPLETION_LIMITS, isReasoningModel, type FileMap } from './constants';
import { prepareModelMessages } from './model-messages';
import { withDevelopmentCommentaryWorkstyle } from './prompt-workstyle';
import { createFilesContext, extractPropertiesFromMessage } from './utils';
import { toSafeStreamErrorMessage } from '~/lib/.server/api/errors';
import type { CanonicalEventInput } from '~/lib/.server/orchestration/canonical-events';
import { PromptLibrary } from '~/lib/common/prompt-library';
import { discussPrompt } from '~/lib/common/prompts/discuss-prompt';
import { getSystemPrompt } from '~/lib/common/prompts/prompts';
import { LLMManager } from '~/lib/modules/llm/manager';
import { DEFAULT_PROVIDER_NAME } from '~/lib/modules/llm/provider-metadata';
import {
  renderCanonicalContextEnvelope,
  type CanonicalContextEnvelope,
} from '~/lib/orchestrator/canonical-context-contract';
import { getUnifiedExecutionContractDirective } from '~/lib/orchestrator/execution-contract';
import { createMessage, getMessageText } from '~/lib/persistence/messageMigration';
import { detectIsPersianPrompt } from '~/lib/templates/codeart-shadcn-starter';
import type { DesignScheme } from '~/types/design-scheme';
import type { IProviderSetting } from '~/types/model';
import { DEFAULT_MODEL, MODIFICATIONS_TAG_NAME, WORK_DIR } from '~/utils/constants';
import { createScopedLogger } from '~/utils/logger';
import { allowedHTMLElements } from '~/utils/markdown';

export type Messages = UIMessage[];

/*
 * `prompt` and `messages` are mutually exclusive in v7's Prompt type, and
 * Omit<> is non-distributive over a union, so deriving the whole options type
 * from Parameters<> collapses that XOR and leaves `prompt` as
 * `string | ModelMessage[] | undefined`. Subtracting them keeps the long tail
 * tracking the installed SDK while letting this module own the prompt, which is
 * the only place that builds it.
 */
type DerivedStreamOptions = Omit<
  Parameters<typeof _streamText>[0],
  'model' | 'messages' | 'prompt' | 'instructions' | 'system'
>;

export interface StreamingOptions extends DerivedStreamOptions {
  messages: ModelMessage[];
  system?: string;
  onToolCallRetry?: () => void;
  projectDatabase?: {
    isProvisioned: boolean;
    hasProject: boolean;
  };
}

const logger = createScopedLogger('stream-text');

function getCompletionTokenLimit(modelDetails: any): number {
  // 1. If model specifies completion tokens, use that
  if (modelDetails.maxCompletionTokens && modelDetails.maxCompletionTokens > 0) {
    return modelDetails.maxCompletionTokens;
  }

  // 2. Use provider-specific default
  const providerDefault = PROVIDER_COMPLETION_LIMITS[modelDetails.provider];

  if (providerDefault) {
    return providerDefault;
  }

  // 3. Final fallback to MAX_TOKENS, but cap at reasonable limit for safety
  return Math.min(MAX_TOKENS, 16384);
}

function sanitizeText(text: string): string {
  let sanitized = text.replace(/<div class=\\"__boltThought__\\">.*?<\/div>/s, '');
  sanitized = sanitized.replace(/<think>.*?<\/think>/s, '');
  sanitized = sanitized.replace(/<boltAction type="file" filePath="package-lock\.json">[\s\S]*?<\/boltAction>/g, '');

  return sanitized.trim();
}

export async function streamText(props: {
  messages: Omit<UIMessage, 'id'>[];
  env?: Env;

  /*
   * `messages` is excluded because this module builds the prompt itself from
   * the top-level `messages` prop; callers only supply the remaining options.
   */
  options?: Omit<StreamingOptions, 'messages'>;
  apiKeys?: Record<string, string>;
  files?: FileMap;
  providerSettings?: Record<string, IProviderSetting>;
  model?: string;
  provider?: string;
  promptId?: string;
  contextOptimization?: boolean;
  contextFiles?: FileMap;
  summary?: string;
  messageSliceId?: number;
  chatMode?: 'discuss' | 'build';
  agentMode?: boolean;
  designScheme?: DesignScheme;

  /** Locked per-project `<design_direction>` block (build mode only), same block the Codex paths inject. */
  designDirectionBlock?: string;

  /** Unified context envelope rendered through the shared builder (Phase 12). */
  contextEnvelope?: CanonicalContextEnvelope;

  /*
   * v7 returns a single stream. Callers that used to iterate result.fullStream
   * alongside the merged UI stream must observe chunks here instead, otherwise
   * two consumers race for the same stream.
   */
  onChunk?: (options: { chunk: unknown }) => void;
  onCanonicalEvent?: (event: CanonicalEventInput) => void;
}) {
  const {
    messages,
    env: serverEnv,
    options,
    apiKeys,
    files,
    providerSettings,
    promptId,
    contextOptimization,
    contextFiles,
    summary,
    chatMode,
    agentMode,
    designScheme,
    designDirectionBlock,
    contextEnvelope,
    onCanonicalEvent,
  } = props;

  let currentModel = props.model ?? DEFAULT_MODEL;
  let currentProvider = props.provider ?? DEFAULT_PROVIDER_NAME;

  let processedMessages = messages.map((message) => {
    const newMessage = { ...message } as Record<string, any>;

    if (message.role === 'user') {
      const { model, provider } = extractPropertiesFromMessage(message);

      if (!props.model) {
        currentModel = model;
      }

      if (!props.provider) {
        currentProvider = provider;
      }
    }

    /*
     * Text is rebuilt through createMessage so it lands in both `content` and
     * `parts`. convertToModelMessages reads only `parts` and dereferences
     * `message.parts.some(...)` on its first statement, so a message left
     * without parts is an immediate TypeError rather than a soft degradation.
     * `data-*` parts are preserved rather than flattened away, because bolt
     * reads annotations back off them.
     */
    const sanitizedParts = Array.isArray(message.parts)
      ? message.parts.map((part) =>
          part?.type === 'text' && typeof part.text === 'string' ? { ...part, text: sanitizeText(part.text) } : part,
        )
      : [];

    if (sanitizedParts.length > 0) {
      newMessage.parts = sanitizedParts;
      newMessage.content = sanitizedParts
        .filter((part: any) => part?.type === 'text' && typeof part.text === 'string')
        .map((part: any) => part.text)
        .join('');
    } else {
      const rebuilt = createMessage({
        role: message.role,
        text: sanitizeText(getMessageText(message)),
      });

      newMessage.parts = rebuilt.parts;
      newMessage.content = rebuilt.content;
    }

    return newMessage;
  });

  const llmManager = LLMManager.getInstance();
  const provider = llmManager.getProvider(currentProvider) ?? llmManager.getDefaultProvider();
  const staticModels = llmManager.getStaticModelListFromProvider(provider);

  let modelDetails = staticModels.find((m) => m.name === currentModel);

  if (!modelDetails) {
    const modelsList = [
      ...(provider.staticModels || []),
      ...(await llmManager.getModelListFromProvider(provider, {
        apiKeys,
        providerSettings,
        serverEnv: serverEnv as any,
      })),
    ];

    if (!modelsList.length) {
      throw new Error(`No models found for provider ${provider.name}`);
    }

    modelDetails = modelsList.find((m) => m.name === currentModel);

    if (!modelDetails) {
      // Fallback to first model with warning
      logger.warn(
        `MODEL [${currentModel}] not found in provider [${provider.name}]. Falling back to first model. ${modelsList[0].name}`,
      );
      modelDetails = modelsList[0];
    }
  }

  const dynamicMaxTokens = modelDetails ? getCompletionTokenLimit(modelDetails) : Math.min(MAX_TOKENS, 16384);

  // Use model-specific limits directly - no artificial cap needed
  const safeMaxTokens = dynamicMaxTokens;

  logger.info(
    `Token limits for model ${modelDetails.name}: maxTokens=${safeMaxTokens}, maxTokenAllowed=${modelDetails.maxTokenAllowed}, maxCompletionTokens=${modelDetails.maxCompletionTokens}`,
  );

  /*
   * Conversation language is detected from the latest user turn (never hard-coded)
   * so the canonical prompt policy applies the right RTL/typography guidance.
   */
  const lastUserMessageForLanguage = [...processedMessages].reverse().find((message) => message.role === 'user');

  const isPersian = lastUserMessageForLanguage
    ? detectIsPersianPrompt(getMessageText(lastUserMessageForLanguage))
    : true;

  let systemPrompt =
    PromptLibrary.getPromptFromLibrary(promptId || 'default', {
      cwd: WORK_DIR,
      allowedHtmlElements: allowedHTMLElements,
      modificationTagName: MODIFICATIONS_TAG_NAME,
      designScheme,
      isPersian,
      projectTools: chatMode === 'build' && Boolean(options?.tools?.project_read_file),
      projectDatabase: {
        isProvisioned: options?.projectDatabase?.isProvisioned || false,
        hasProject: options?.projectDatabase?.hasProject || false,
      },
    }) ?? getSystemPrompt(WORK_DIR, options?.projectDatabase, designScheme, isPersian);

  /*
   * Render the unified context envelope through the shared builder so the API
   * and Codex paths never diverge into two independent context formatters.
   */
  if (contextEnvelope) {
    const envelopeText = renderCanonicalContextEnvelope(contextEnvelope);

    if (envelopeText) {
      systemPrompt = `${systemPrompt}

<canonical_context>
${envelopeText}
</canonical_context>`;
    }
  }

  // Inject unified execution contract & workstyle commentary guidance for ALL build turns (Agent & non-Agent)
  if (chatMode === 'build') {
    if (designDirectionBlock) {
      systemPrompt = `${systemPrompt}\n\n${designDirectionBlock}`;
    }

    systemPrompt = withDevelopmentCommentaryWorkstyle(systemPrompt);

    if (!agentMode) {
      systemPrompt = `${systemPrompt}\n\n${getUnifiedExecutionContractDirective({
        isCodexCli: false,
        hasWebSearchTool: Boolean(options?.tools?.web_search),
      })}`;
    }
  }

  if (chatMode === 'build' && agentMode && !options?.prepareStep) {
    systemPrompt = `${systemPrompt}

<agent_mode_workflow>
  The user enabled Agent Mode for this build request. Work autonomously through the available project tools, within the request's tool-step limit.
  - Follow Plan -> edit -> run -> test -> repair. Record a short plan and explicit observable completion criteria with agent_plan, and explain it briefly to the user.
  - Inspect the relevant project files before editing. For follow-ups, use targeted patches to relevant files, preserve unrelated code, and replace entire files only with a concrete reason.
  - Run the requested app/program, then the smallest relevant available checks. Inspect actual outputs and exit codes. If a check fails, patch its cause and rerun it; edits invalidate earlier passing checks.
  - Call agent_complete with successful tool evidence for every planned criterion. If blocked or the task limit is reached, clearly state unmet criteria and failed or missing checks.
  - Do not claim a task or check is complete without tool evidence. Keep the plan focused on the user's request and do not invent extra work.
</agent_mode_workflow>`;
  }

  if (chatMode === 'build' && contextFiles && contextOptimization) {
    const codeContext = createFilesContext(contextFiles, true);

    systemPrompt = `${systemPrompt}

    Below is the artifact containing the context loaded into context buffer for you to have knowledge of and might need changes to fullfill current user request.
    CONTEXT BUFFER:
    ---
    ${codeContext}
    ---
    `;

    if (summary) {
      systemPrompt = `${systemPrompt}
      below is the chat history till now
      CHAT SUMMARY:
      ---
      ${props.summary}
      ---
      `;

      processedMessages = processedMessages.slice(props.messageSliceId ?? 0);
    }
  }

  const effectiveLockedFilePaths = new Set<string>();

  if (files) {
    for (const [filePath, fileDetails] of Object.entries(files)) {
      if (fileDetails?.isLocked) {
        effectiveLockedFilePaths.add(filePath);
      }
    }
  }

  if (effectiveLockedFilePaths.size > 0) {
    const lockedFilesListString = Array.from(effectiveLockedFilePaths)
      .map((filePath) => `- ${filePath}`)
      .join('\n');
    systemPrompt = `${systemPrompt}

    IMPORTANT: The following files are locked and MUST NOT be modified in any way. Do not suggest or make any changes to these files. You can proceed with the request but DO NOT make any changes to these files specifically:
    ${lockedFilesListString}
    ---
    `;
  } else {
    console.log('No locked files found from any source for prompt.');
  }

  logger.info(`Sending llm call to ${provider.name} with model ${modelDetails.name}`);

  // Log reasoning model detection and token parameters
  const isReasoning = isReasoningModel(modelDetails.name);
  logger.info(
    `Model "${modelDetails.name}" is reasoning model: ${isReasoning}, using ${isReasoning ? 'maxCompletionTokens' : 'maxTokens'}: ${safeMaxTokens}`,
  );

  // Validate token limits before API call
  if (safeMaxTokens > (modelDetails.maxTokenAllowed || 128000)) {
    logger.warn(
      `Token limit warning: requesting ${safeMaxTokens} tokens but model supports max ${modelDetails.maxTokenAllowed || 128000}`,
    );
  }

  const tokenParams = { maxOutputTokens: safeMaxTokens };

  // Filter out unsupported parameters for reasoning models
  const filteredOptions =
    isReasoning && options
      ? Object.fromEntries(
          Object.entries(options).filter(
            ([key]) =>
              ![
                'temperature',
                'topP',
                'presencePenalty',
                'frequencyPenalty',
                'logprobs',
                'topLogprobs',
                'logitBias',
              ].includes(key),
          ),
        )
      : options || {};

  logger.info(
    `Streaming options: ${JSON.stringify({
      isReasoning,
      optionKeys: Object.keys(filteredOptions),
    })}`,
  );

  /*
   * projectDatabase is CodeArt's own option, not a v7 one. It is consumed above
   * to build the system prompt, and must not be forwarded, because v7 spreads
   * unknown keys all the way into the model call where they are silently
   * ignored. messages is excluded because this module builds the prompt itself.
   */
  const {
    projectDatabase: _projectDatabase,
    messages: _messages,
    system: additionalSystemInstructions,
    onToolCallRetry,
    ...forwardedOptions
  } = filteredOptions as StreamingOptions & Record<string, unknown>;

  // Honor explicit routing options. Forcing require_parameters can exclude usable OpenRouter providers.
  const selectedModel = provider.getModelInstance({
    model: modelDetails.name,
    serverEnv: serverEnv as unknown as Record<string, string> | undefined,
    apiKeys,
    providerSettings,
  });
  const boundedModel =
    forwardedOptions.streamRetries !== undefined ? withAgentStreamDeadlines(selectedModel) : selectedModel;

  let modelRequestStartedAt: number | undefined;
  let reasoningSeen = false;
  let reasoningAvailabilityReported = false;

  const streamParams = {
    model: onToolCallRetry ? withAgentToolCallRecovery(boundedModel, onToolCallRetry) : boundedModel,
    maxRetries: 3,
    system: [chatMode === 'build' ? systemPrompt : discussPrompt(), additionalSystemInstructions]
      .filter((instruction): instruction is string => typeof instruction === 'string' && instruction.length > 0)
      .join('\n\n'),
    ...tokenParams,
    messages: await prepareModelMessages(processedMessages as UIMessage[]),
    ...forwardedOptions,

    async onChunk(event: { chunk: TextStreamPart<ToolSet> }) {
      const { type } = event.chunk;

      if (
        modelRequestStartedAt !== undefined &&
        (type === 'text-delta' || type === 'reasoning-delta' || type === 'tool-input-delta')
      ) {
        const duration = Math.round(performance.now() - modelRequestStartedAt);
        logger.info(`[PERF] Model first token: ${duration}ms (${provider.name}/${modelDetails.name})`);
        modelRequestStartedAt = undefined;
      }

      // Record the original SDK error before it is wrapped for the UI stream.
      if (type === 'error') {
        toSafeStreamErrorMessage(event.chunk.error);
      }

      const chunk = event.chunk as {
        type?: string;
        id?: string;
        text?: string;
        delta?: string;
        toolCallId?: string;
        toolName?: string;
        result?: unknown;
      };

      const id = String(chunk.id ?? chunk.toolCallId ?? 'model-reasoning');
      const text = typeof chunk.text === 'string' ? chunk.text : typeof chunk.delta === 'string' ? chunk.delta : '';

      if (type === 'reasoning-start') {
        reasoningSeen = true;
        onCanonicalEvent?.({ type: 'thinking.started', payload: { id, state: 'in-progress' } });
      } else if (type === 'reasoning-delta' && text) {
        reasoningSeen = true;
        onCanonicalEvent?.({ type: 'thinking.delta', payload: { id, summary: text, state: 'in-progress' } });
        onCanonicalEvent?.({ type: 'thinking.updated', payload: { id, summary: text, state: 'in-progress' } });
      } else if (type === 'reasoning-end') {
        onCanonicalEvent?.({ type: 'thinking.completed', payload: { id, summary: text, state: 'complete' } });
      } else if (type === 'tool-call' && chunk.toolName) {
        onCanonicalEvent?.({
          type: 'tool.started',
          payload: { toolCallId: id, toolName: chunk.toolName, state: 'in-progress' },
        });
      } else if ((type === 'tool-result' || type === 'tool-error') && chunk.toolName) {
        onCanonicalEvent?.({
          type: type === 'tool-error' ? 'tool.updated' : 'tool.completed',
          payload: { toolCallId: id, toolName: chunk.toolName, state: type === 'tool-error' ? 'error' : 'complete' },
        });
      }

      if (type === 'text-delta' && text) {
        if (!reasoningSeen && !reasoningAvailabilityReported) {
          reasoningAvailabilityReported = true;
          onCanonicalEvent?.({
            type: 'thinking.completed',
            payload: {
              id: 'provider-reasoning',
              summary: 'Provider reasoning unavailable; showing tool and file progress instead.',
              state: 'complete',
            },
          });
        }

        onCanonicalEvent?.({ type: 'text.delta', payload: { text } });
      }

      await forwardedOptions.onChunk?.(event);
    },

    // The SDK's default callback logs the raw error. Diagnostics are handled in onChunk.
    onError: forwardedOptions.onError ?? (() => undefined),

    // Set temperature to 1 for reasoning models (required by OpenAI API)
    ...(isReasoning ? { temperature: 1 } : {}),
  };

  logger.info(
    `Sending model request: ${JSON.stringify({
      provider: provider.name,
      model: modelDetails.name,
      maxOutputTokens: streamParams.maxOutputTokens,
      toolCount: Object.keys(forwardedOptions.tools ?? {}).length,
    })}`,
  );

  if (import.meta.env.DEV) {
    modelRequestStartedAt = performance.now();
  }

  return await _streamText(streamParams);
}
