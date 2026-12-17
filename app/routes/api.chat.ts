import { createUIMessageStreamResponse, generateId, isStepCount, toUIMessageStream, type UIMessage } from 'ai';
import type { ActionFunctionArgs } from 'react-router';
import { createChatUIMessageStream } from '~/lib/.server/api/chat-stream';
import { toApiErrorResponse, toMissingCredentialError, toSafeStreamErrorMessage } from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  REQUEST_LIMITS,
  asDesignScheme,
  asFileMap,
  asMessages,
  chatRequestSchema,
  parseBody,
} from '~/lib/.server/api/schemas';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { createAgentLoopTools } from '~/lib/.server/llm/agent-loop';
import { createAgentStreamRecovery } from '~/lib/.server/llm/agent-stream';
import { MAX_RESPONSE_SEGMENTS, MAX_TOKENS, type FileMap } from '~/lib/.server/llm/constants';
import { shouldOptimizeRequestContext, getRecentChatStart } from '~/lib/.server/llm/context-optimization';
import { createSummary } from '~/lib/.server/llm/create-summary';
import { parseNanoClassifierVerdict, routeTaskHybrid } from '~/lib/.server/llm/hybrid-model-router';
import { repairBuildToolCall } from '~/lib/.server/llm/project-tool-input';
import { getWebResearchInstructions } from '~/lib/.server/llm/prompt-web-tools';
import { resolveProviderModelsForRouting } from '~/lib/.server/llm/resolve-routing-models';
import { getFilePaths, selectContext } from '~/lib/.server/llm/select-context';
import { streamText, type StreamingOptions } from '~/lib/.server/llm/stream-text';
import { summarizeReasoning } from '~/lib/.server/orchestration/canonical-events';
import { CanonicalExecutionCore } from '~/lib/.server/orchestration/canonical-execution-core';
import { normalizeCanonicalRequest } from '~/lib/.server/orchestration/canonical-request';
import { createExecutionJournal, ExecutionRunJournal, loadExecutionRun } from '~/lib/.server/orchestration/run-journal';
import { listRulesAndSkills } from '~/lib/.server/rules-skills/store';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { estimateMessageUsdCost } from '~/lib/billing/cost-format';
import { getAgentLoopInstructions, getAgentLoopProgress } from '~/lib/common/agentLoop';
import { formatProjectContextMetadata, resolveProjectFileCount } from '~/lib/common/project-context';
import { CONTINUE_PROMPT } from '~/lib/common/prompts/prompts';
import { getStarterBuildProgress } from '~/lib/common/starterBuild';
import { LLMManager } from '~/lib/modules/llm/manager';
import { AUTO_MODEL_ID, routeTaskToModel } from '~/lib/modules/llm/model-router';
import {
  createVersionedSummary,
  deriveContextEnvelopeFromTurns,
  type CanonicalVersionedSummary,
} from '~/lib/orchestrator/canonical-context-contract';
import { normalizeExecutionUsage } from '~/lib/orchestrator/execution-product-contract';
import { createMessage, getMessageText } from '~/lib/persistence/messageMigration';
import { getPluginToolDescriptions, getPluginTools } from '~/lib/plugins/adapters';
import { compileRulesAndSkillsPrompt, type RuleSkillItem } from '~/lib/rules-skills/types';
import { getProjectToolNames, projectToolDefinitions } from '~/lib/runtime/projectMcp.shared';
import { withSecurity } from '~/lib/security';
import { MCPService } from '~/lib/services/mcpService';
import type { ContextAnnotation, ProgressAnnotation, ToolCallAnnotation } from '~/types/context';
import type { IProviderSetting } from '~/types/model';
import { WORK_DIR } from '~/utils/constants';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.chat');

export const action = withSecurity(chatAction, {
  allowedMethods: ['POST'],
});

async function chatAction({ context, request }: ActionFunctionArgs) {
  /*
   * Validation happens before any provider work, not inside the try block below.
   * `request.json<T>()` only asserts a TypeScript type — at runtime a crafted
   * body with `maxLLMSteps: 100000` or an unbounded `files` map sailed straight
   * into streamText. This reads the body under a byte budget, then checks it
   * against a schema, so malformed input costs one parse and no model calls.
   */
  const rawBody = await readJsonBody(request, { maxBytes: REQUEST_LIMITS.MAX_CHAT_BODY_BYTES });

  let body;

  try {
    body = parseBody(chatRequestSchema, rawBody, 'chat');
  } catch (error) {
    return toApiErrorResponse(error);
  }

  const {
    promptId,
    contextOptimization,
    projectDatabase,
    chatMode,
    agentMode,
    designDirectionBlock,
    maxLLMSteps,
    webSearchEnabled = true,
    connectorEnabled,
  } = body;

  const messages = asMessages(body.messages);
  const canonicalRequest = normalizeCanonicalRequest({ ...body, messages });
  const canonicalMessages = canonicalRequest.conversation;
  const starterBuild = chatMode === 'build' ? getStarterBuildProgress(canonicalMessages) : getStarterBuildProgress([]);
  const agentLoopEnabled = chatMode === 'build' && (agentMode || starterBuild.status !== 'inactive');
  const agentProgress = getAgentLoopProgress(canonicalMessages, agentLoopEnabled);
  const files = asFileMap(body.files);
  const designScheme = asDesignScheme(body.designScheme);

  const lastUserMessage = canonicalMessages.filter((x) => x.role === 'user').slice(-1)[0];

  const rawModelProps = { model: canonicalRequest.model, provider: canonicalRequest.provider };

  let resolvedModel = rawModelProps.model;
  let auxiliaryLightModel: string | undefined;

  const estimatedPromptChars = canonicalMessages.reduce((acc, m) => acc + getMessageText(m).length, 0);

  const guard = await prepareGuardedLlmExecution({
    request,
    env: context.cloudflare?.env as any,
    provider: rawModelProps.provider,
    model: resolvedModel,
    estimatedPromptChars,
    maxSteps: agentLoopEnabled ? Math.min(maxLLMSteps ?? 12, 12) : (maxLLMSteps ?? 1),
    projectDatabase,
  });

  if (guard instanceof Response) {
    return guard;
  }

  const { apiKeys, serverEnv } = guard;
  const providerSettings: Record<string, IProviderSetting> = guard.providerSettings;
  const owner = await resolveWorkspaceOwner(request, serverEnv as any);
  const ownerKey = owner instanceof Response ? guard.userId || 'local-workspace' : owner.ownerKey;
  const mcpScopeProject = body.projectId?.trim() || body.workspaceId?.trim() || 'default';

  if (body.runId && (await loadExecutionRun(ownerKey, body.runId, serverEnv as any))) {
    await guard.settle({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
    return Response.json(
      {
        error: true,
        code: 'execution_run_exists',
        message: 'This run ID already exists. Replay its journal instead of executing side effects again.',
        runId: body.runId,
      },
      { status: 409, headers: { Location: `/api/runs/${encodeURIComponent(body.runId)}` } },
    );
  }

  const apiJournal = new ExecutionRunJournal(
    await createExecutionJournal({
      runId: body.runId,
      ownerKey,
      workspaceId: mcpScopeProject,
      engine: 'api',
      mode: chatMode === 'discuss' ? 'discuss' : 'build',
      env: serverEnv as any,
    }),
    serverEnv as any,
  );

  const executionCore = new CanonicalExecutionCore(apiJournal);
  await executionCore.start();

  const cumulativeUsage = {
    completionTokens: 0,
    promptTokens: 0,
    totalTokens: 0,
  };

  if (rawModelProps.model === AUTO_MODEL_ID && lastUserMessage) {
    const manager = LLMManager.getInstance(serverEnv as any);

    const providerModels = await resolveProviderModelsForRouting(manager, rawModelProps.provider, {
      apiKeys,
      providerSettings,
      serverEnv: serverEnv as any,
    });

    const lastText = canonicalRequest.prompt;
    const healMatch = lastText.match(/ATTEMPT\s+(\d+)\//i);

    const routed = await routeTaskHybrid({
      requestedModel: AUTO_MODEL_ID,
      availableModels: providerModels,
      prompt: lastText,
      chatMode: chatMode === 'discuss' ? 'discuss' : 'build',
      existingFileCount: resolveProjectFileCount(body.projectContext, files),
      isAutoHeal: Boolean(healMatch),
      autoHealAttempt: healMatch ? Number(healMatch[1]) : undefined,
      nanoClassifier: async (classifierPrompt, lightModel) => {
        const res = await streamText({
          messages: [
            {
              role: 'user',
              parts: [
                {
                  type: 'text',
                  text: classifierPrompt,
                },
              ],
            },
          ],
          env: serverEnv as any,
          apiKeys,
          providerSettings,
          model: lightModel,
          provider: rawModelProps.provider,
          options: { maxOutputTokens: 12 },
        });

        const text = await res.text;
        const usage = await Promise.resolve(res.usage).catch(() => undefined);

        if (usage) {
          cumulativeUsage.promptTokens += usage.inputTokens ?? 0;
          cumulativeUsage.completionTokens += usage.outputTokens ?? 0;
          cumulativeUsage.totalTokens += usage.totalTokens ?? 0;
        }

        return parseNanoClassifierVerdict(text);
      },
    });
    resolvedModel = routed.model;
    auxiliaryLightModel = routeTaskToModel({
      requestedModel: AUTO_MODEL_ID,
      availableModels: providerModels,
      taskKind: 'summary',
    }).model;
  }

  const initialModelProps = { ...rawModelProps, model: resolvedModel };

  try {
    const allowedStdio = String((serverEnv as any)?.CODEART_MCP_STDIO_ALLOWLIST || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    const mcpService = MCPService.getInstance(`${ownerKey}:${mcpScopeProject}`, allowedStdio);
    const totalMessageContent = messages.reduce((acc, message) => acc + getMessageText(message), '');
    logger.debug(`Total message length: ${totalMessageContent.split(' ').length}, words`);

    /*
     * Counts model responses, including the initial response. This used to read SwitchableStream.switches,
     * which is only incremented by switchSource() and is never called, so the
     * MAX_RESPONSE_SEGMENTS guard was dead and a model that kept returning
     * finishReason 'length' could recurse without bound.
     */
    let responseSegments = 1;
    let finalAgentProgress = agentProgress;

    /*
     * Single chunk observer shared by the initial and continuation segments.
     * v7 exposes one stream per streamText call, so progress is observed through
     * onChunk rather than by iterating the stream alongside the UI merge.
     */
    const observeChunk = ({ chunk }: { chunk: unknown }) => {
      const part = chunk as { type?: string; error?: unknown };

      if (part.type === 'error') {
        const err = part.error;

        /*
         * Phase 11 — no provider diagnostics in the log.
         *
         * The previous implementation serialized the whole error object. A
         * provider SDK error routinely carries the request URL, and several
         * providers embed the key in the query string, so this wrote the
         * credential to the log. Only the error *type* is logged now; the
         * message goes through the canonical safe-message mapper.
         */
        const errorType =
          err instanceof Error
            ? err.name
            : err && typeof err === 'object'
              ? ((err as { name?: unknown }).name ?? 'UnknownError')
              : 'UnknownError';

        logger.error(`Streaming provider error (type=${errorType})`);
      }
    };

    const uiStream = createChatUIMessageStream(canonicalMessages, {
      async execute({ writer }) {
        let progressCounter = 1;

        const reasoningSummaries = new Map<string, string>();

        const writeProgress = (
          label: ProgressAnnotation['label'],
          status: ProgressAnnotation['status'],
          message: string,
        ) => {
          writer.write({
            type: 'data-progress',
            data: { type: 'progress', label, status, order: progressCounter++, message } satisfies ProgressAnnotation,
          });
        };

        const recordCanonicalEvent = (event: { type: string; payload: any }) => {
          void executionCore.append(event.type as any, event.payload);

          if (event.type.startsWith('thinking.')) {
            const id = String(event.payload?.id ?? 'model-reasoning');
            const previous = reasoningSummaries.get(id) ?? '';
            const next = summarizeReasoning(`${previous} ${event.payload?.summary ?? ''}`);
            reasoningSummaries.set(id, next);

            const status = event.type === 'thinking.completed' ? 'complete' : 'in-progress';
            writeProgress(
              `thinking-${id}`,
              status,
              next || (status === 'complete' ? 'تحلیل مدل تکمیل شد' : 'در حال تحلیل مدل...'),
            );
          } else if (
            event.type === 'tool.started' ||
            event.type === 'tool.completed' ||
            event.type === 'tool.updated'
          ) {
            const tool = event.payload as { toolName?: string; state?: string };
            writeProgress(
              `tool-${event.payload?.toolCallId ?? tool.toolName ?? 'call'}`,
              event.type === 'tool.started' ? 'in-progress' : 'complete',
              event.type === 'tool.started'
                ? `در حال اجرای ${tool.toolName ?? 'ابزار'}`
                : `اجرای ${tool.toolName ?? 'ابزار'} انجام شد`,
            );
          }
        };

        const disabledTools = Object.entries(body.toolEnabled ?? {})
          .filter(([, enabled]) => !enabled)
          .map(([toolName]) => toolName);

        const filePaths = getFilePaths(files || {});

        let filteredFiles: FileMap | undefined = undefined;
        let summary: string | undefined = undefined;
        let versionedSummary: CanonicalVersionedSummary | undefined = undefined;

        const isInitialTemplateRequest = canonicalMessages.some(
          (message) =>
            message.role === 'assistant' &&
            /<boltArtifact\b[^>]*\bid=["']imported-files["']/i.test(getMessageText(message)),
        );

        const processedMessages =
          chatMode === 'build'
            ? await mcpService.processToolInvocations(canonicalMessages, writer, {
                browserUseCloudEnabled: connectorEnabled?.browserUseCloud === true,
                disabledTools,
              })
            : canonicalMessages;

        const messageSliceId = getRecentChatStart(processedMessages);

        if (
          shouldOptimizeRequestContext({
            enabled: contextOptimization,
            agentLoopEnabled,
            isInitialTemplateRequest,
            hasFiles: filePaths.length > 0,
          })
        ) {
          logger.debug('Generating Chat Summary');
          writeProgress('summary', 'in-progress', 'Analysing Request');

          // Create a summary of the chat
          console.log(`Messages count: ${processedMessages.length}`);

          // Route auxiliary summary & file-selection tasks to the Light model when Auto mode is active
          const auxiliaryMessages = [...processedMessages];

          summary = await createSummary({
            messages: auxiliaryMessages as any,
            env: serverEnv as any,
            apiKeys,
            providerSettings,
            promptId,
            contextOptimization,
            model: auxiliaryLightModel || initialModelProps.model,
            provider: initialModelProps.provider,
            onFinish(resp) {
              if (resp.usage) {
                logger.debug('createSummary token usage', JSON.stringify(resp.usage));
                cumulativeUsage.completionTokens += (resp.usage as any)?.outputTokens || 0;
                cumulativeUsage.promptTokens += (resp.usage as any)?.inputTokens || 0;
                cumulativeUsage.totalTokens += resp.usage.totalTokens || 0;
              }
            },
          });
          writeProgress('summary', 'complete', 'Analysis Complete');

          if (summary) {
            versionedSummary = createVersionedSummary({
              summary,
              sourceMessageIds: auxiliaryMessages
                .map((message) => message.id)
                .filter((id): id is string => Boolean(id)),
            });
          }

          writer.write({
            type: 'data-chatSummary',
            data: { summary, chatId: processedMessages.slice(-1)?.[0]?.id } as ContextAnnotation,
          });

          // Update context buffer
          logger.debug('Updating Context Buffer');
          writeProgress('context', 'in-progress', 'Determining Files to Read');

          // Select context files
          console.log(`Messages count: ${processedMessages.length}`);
          filteredFiles = await selectContext({
            messages: auxiliaryMessages as any,
            env: serverEnv as any,
            apiKeys,
            files: files ?? {},
            providerSettings,
            promptId,
            contextOptimization,
            model: auxiliaryLightModel || initialModelProps.model,
            provider: initialModelProps.provider,
            summary,
            onFinish(resp) {
              if (resp.usage) {
                logger.debug('selectContext token usage', JSON.stringify(resp.usage));
                cumulativeUsage.completionTokens += (resp.usage as any)?.outputTokens || 0;
                cumulativeUsage.promptTokens += (resp.usage as any)?.inputTokens || 0;
                cumulativeUsage.totalTokens += resp.usage.totalTokens || 0;
              }
            },
          });

          if (filteredFiles) {
            logger.debug(`files in context : ${JSON.stringify(Object.keys(filteredFiles))}`);
          }

          writer.write({
            type: 'data-codeContext',
            data: {
              files: Object.keys(filteredFiles).map((key) => {
                let path = key;

                if (path.startsWith(WORK_DIR)) {
                  path = path.replace(WORK_DIR, '');
                }

                return path;
              }),
            } as ContextAnnotation,
          });

          writeProgress('context', 'complete', 'Code Files Selected');

          // logger.debug('Code Files Selected');
        }

        /*
         * Unified context envelope: the same structured context the Codex path
         * renders, anchored on the first user turn so a long chat never loses the
         * original requirement on a follow-up or small edit.
         */
        const contextEnvelope = deriveContextEnvelopeFromTurns(
          canonicalMessages.map((message) => ({ role: message.role, text: getMessageText(message), id: message.id })),
          {
            relevantFiles: filteredFiles
              ? Object.keys(filteredFiles).map((path) =>
                  path.startsWith(WORK_DIR) ? path.replace(WORK_DIR, '') : path,
                )
              : [],
            summary: versionedSummary,
          },
        );

        const mcpTools =
          chatMode === 'build'
            ? mcpService.getToolsWithoutExecute({
                disabledServers: connectorEnabled?.browserUseCloud === true ? [] : ['browser-use-cloud'],
                disabledTools,
              })
            : {};

        const enabledPlugins = chatMode === 'build' ? (body.plugins ?? []) : [];

        const pluginTools = getPluginTools(enabledPlugins, disabledTools);

        const browserUseToolNames = Object.keys(mcpTools).filter(
          (toolName) => mcpService.getToolServerName(toolName) === 'browser-use-cloud',
        );

        const projectTools =
          chatMode === 'build'
            ? Object.fromEntries(
                getProjectToolNames(webSearchEnabled).map((name) => [name, projectToolDefinitions[name]]),
              )
            : {};

        const agentLoop = createAgentLoopTools(
          processedMessages,
          agentLoopEnabled,
          starterBuild.status !== 'inactive',
          [...Object.keys(mcpTools), ...Object.keys(projectTools), ...Object.keys(pluginTools)],
        );

        const agentTools = agentProgress.status !== 'inactive' ? agentLoop.tools : {};

        const pluginAndProjectToolNames = [
          ...Object.keys(projectTools),
          ...Object.keys(pluginTools),
          ...Object.keys(agentTools),
        ];

        const collisions = pluginAndProjectToolNames.filter(
          (name, index) => name in mcpTools || pluginAndProjectToolNames.indexOf(name) !== index,
        );

        if (collisions.length > 0) {
          throw new Error(`Built-in MCP tool name conflict: ${collisions.join(', ')}`);
        }

        const tools = { ...mcpTools, ...projectTools, ...pluginTools, ...agentTools };
        const pluginToolDescriptions = getPluginToolDescriptions(enabledPlugins);
        const hasTools = Object.keys(tools).length > 0;
        const recoveringAgent = agentProgress.status === 'pending';

        const notifyRetry = (reason: 'tool-call' | 'provider') => {
          writeProgress(
            'response',
            'in-progress',
            reason === 'tool-call'
              ? 'The model missed a required tool call. Retrying the current step; completed work is preserved.'
              : 'Provider response stalled. Retrying the current step; completed work is preserved.',
          );
        };

        const recovery = createAgentStreamRecovery(notifyRetry);

        const mapStreamError = (error: unknown) =>
          toSafeStreamErrorMessage(recoveringAgent ? recovery.getError(error) : error);

        const rulesProjectId =
          typeof body.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : 'default';

        const ownerRulesKey = guard.userId || 'local';

        const storedRulesSkills = await listRulesAndSkills(ownerRulesKey, rulesProjectId, serverEnv as any).catch(
          () => [] as RuleSkillItem[],
        );
        const mergedRulesSkills =
          storedRulesSkills.length > 0 ? storedRulesSkills : ((body.rulesSkills ?? []) as RuleSkillItem[]);
        const compiledRulesPrompt = compileRulesAndSkillsPrompt({
          items: mergedRulesSkills,
          projectId: rulesProjectId,
          userMessage: lastUserMessage ? getMessageText(lastUserMessage) : '',
        });

        const options: Omit<StreamingOptions, 'messages'> = {
          projectDatabase,
          system: [
            getWebResearchInstructions({
              browserUseToolNames,
              webToolNames: Object.keys(projectTools).filter(
                (toolName) => toolName === 'web_search' || toolName === 'web_fetch',
              ),
            }),
            getAgentLoopInstructions(agentProgress),
            formatProjectContextMetadata(body.projectContext),
            compiledRulesPrompt,
          ]
            .filter(Boolean)
            .join('\n\n'),

          ...(hasTools
            ? { tools, ...(agentProgress.status !== 'inactive' ? { prepareStep: agentLoop.prepareStep } : {}) }
            : {}),
          ...(chatMode === 'build' ? { repairToolCall: repairBuildToolCall } : {}),

          /*
           * isStepCount(undefined) can never be true, and supplying it replaces
           * v7's own default of isStepCount(1), so the step cap would be dead.
           */
          /*
           * Agent mode can take several inspect/edit/check cycles, but keeps a
           * hard per-request ceiling even if the user's general step setting is higher.
           */
          stopWhen: isStepCount(agentLoopEnabled ? Math.min(maxLLMSteps ?? 12, 12) : (maxLLMSteps ?? 1)),
          timeout: recoveringAgent ? { stepMs: 660_000, totalMs: 900_000 } : { chunkMs: 45_000 },
          ...(recoveringAgent
            ? { streamRetries: 0, onError: recovery.onError, onToolCallRetry: () => notifyRetry('tool-call') }
            : {}),

          abortSignal: request.signal,
          telemetry: { functionId: 'bolt-chat' },
          onStepEnd: ({ toolCalls, finishReason }) => {
            if (finishReason !== 'error') {
              recovery.stepSucceeded();
            }

            toolCalls.forEach((toolCall) => {
              mcpService.processToolCall(toolCall, writer);

              const toolName = toolCall.toolName;

              if (toolName in projectTools) {
                writer.write({
                  type: 'data-toolCall',
                  data: {
                    type: 'toolCall',
                    toolCallId: toolCall.toolCallId,
                    serverName: toolName.startsWith('web_') ? 'Web MCP' : 'Project MCP',
                    toolName,
                    toolDescription:
                      projectToolDefinitions[toolName as keyof typeof projectToolDefinitions].description,
                  } satisfies ToolCallAnnotation,
                });
              } else if (toolName in agentTools) {
                writer.write({
                  type: 'data-toolCall',
                  data: {
                    type: 'toolCall',
                    toolCallId: toolCall.toolCallId,
                    serverName: 'Agent',
                    toolName,
                    toolDescription: String(agentLoop.tools[toolName as keyof typeof agentLoop.tools].description),
                  } satisfies ToolCallAnnotation,
                });
              } else if (toolName in pluginToolDescriptions) {
                const pluginTool = pluginToolDescriptions[toolName];
                writer.write({
                  type: 'data-toolCall',
                  data: {
                    type: 'toolCall',
                    toolCallId: toolCall.toolCallId,
                    serverName: pluginTool.pluginId,
                    toolName,
                    toolDescription: pluginTool.description,
                  } satisfies ToolCallAnnotation,
                });
              }
            });
          },
          onEnd: async ({ text: content, finishReason, usage }) => {
            logger.debug('usage', JSON.stringify(usage));

            if (usage) {
              cumulativeUsage.completionTokens += usage.outputTokens || 0;
              cumulativeUsage.promptTokens += usage.inputTokens || 0;
              cumulativeUsage.totalTokens += usage.totalTokens || 0;
            }

            finalAgentProgress = agentLoop.getProgress();

            if (finishReason === 'error') {
              return;
            }

            if (finishReason !== 'length') {
              const estimatedCostUsd = estimateMessageUsdCost({
                provider: initialModelProps.provider,
                model: initialModelProps.model,
                promptTokens: cumulativeUsage.promptTokens,
                completionTokens: cumulativeUsage.completionTokens,
              });

              writer.write({
                type: 'data-usage',
                data: {
                  completionTokens: cumulativeUsage.completionTokens,
                  promptTokens: cumulativeUsage.promptTokens,
                  totalTokens: cumulativeUsage.totalTokens,
                  provider: initialModelProps.provider,
                  model: initialModelProps.model,
                  ...(estimatedCostUsd !== null ? { estimatedCostUsd } : {}),
                },
              });
              writeProgress('response', 'complete', 'Response Generated');
              await new Promise((resolve) => setTimeout(resolve, 0));

              return;
            }

            if (responseSegments >= MAX_RESPONSE_SEGMENTS) {
              throw Error('Cannot continue message: Maximum segments reached');
            }

            responseSegments += 1;

            const switchesLeft = MAX_RESPONSE_SEGMENTS - responseSegments;

            logger.info(`Reached max token limit (${MAX_TOKENS}): Continuing message (${switchesLeft} switches left)`);

            processedMessages.push(createMessage({ id: generateId(), role: 'assistant', text: content }) as UIMessage);
            processedMessages.push(
              createMessage({
                id: generateId(),
                role: 'user',
                text: CONTINUE_PROMPT,
              }) as UIMessage,
            );

            const result = await streamText({
              messages: [...processedMessages],
              env: serverEnv as any,
              options,
              apiKeys,
              files,
              providerSettings,
              model: initialModelProps.model,
              provider: initialModelProps.provider,
              promptId,
              contextOptimization,
              contextFiles: filteredFiles,
              chatMode,
              agentMode,
              designScheme,
              designDirectionBlock,
              summary,
              messageSliceId,
              contextEnvelope,

              /*
               * Without this the continuation segment produces no activity, so a
               * slow continuation trips the staleness timeout and triggers a
               * spurious recovery attempt.
               */
              onChunk: observeChunk,
              onCanonicalEvent: recordCanonicalEvent,
            });

            writer.merge(
              toUIMessageStream({
                stream: result.stream,
                sendStart: false,
                sendFinish: false,
                onError: mapStreamError,
              }),
            );

            /*
             * The old code iterated result.fullStream here in parallel with the
             * merge above. In v7 fullStream is the same stream object, so the
             * second consumer starved the first. Chunk observation now happens
             * in onChunk, which fires as the merged consumer reads.
             */
            return;
          },
        };

        writeProgress('response', 'in-progress', 'Generating Response');

        const result = await streamText({
          messages: [...processedMessages],
          env: serverEnv as any,
          options,
          apiKeys,
          files,
          providerSettings,
          model: initialModelProps.model,
          provider: initialModelProps.provider,
          promptId,
          contextOptimization,
          contextFiles: filteredFiles,
          chatMode,
          agentMode,
          designScheme,
          designDirectionBlock,
          summary,
          messageSliceId,
          contextEnvelope,
          onChunk: observeChunk,
          onCanonicalEvent: recordCanonicalEvent,
        });

        writer.merge(
          toUIMessageStream({
            stream: result.stream,
            sendStart: false,
            sendFinish: true,

            /*
             * This is the hook that actually decides what the client sees. The
             * model's errors are turned into chunks by *this* `toUIMessageStream`,
             * and its own default is `() => 'An error occurred.'`. Passing the
             * mapper only to the outer `createUIMessageStream` (or to `streamText`)
             * left every failure showing the generic string.
             */
            onError: mapStreamError,
          }),
        );
      },

      /*
       * Staleness detection used to be torn down by the tail of the parallel
       * fullStream loop. With a single consumer, onEnd is the reliable signal
       * that every merged stream has drained.
       */
      onEnd: async () => {
        const usage = normalizeExecutionUsage({
          promptTokens: cumulativeUsage.promptTokens,
          completionTokens: cumulativeUsage.completionTokens,
          totalTokens: cumulativeUsage.totalTokens,
          provider: initialModelProps.provider,
          model: initialModelProps.model,
        });
        await executionCore.recordUsage(usage);

        const finalProgress = finalAgentProgress;
        await executionCore.complete({
          outcome:
            chatMode === 'build' && (!agentLoopEnabled || finalProgress.status !== 'ready') ? 'blocked' : 'complete',
          summary:
            chatMode === 'build' && (!agentLoopEnabled || finalProgress.status !== 'ready')
              ? `API stream ended without verified build evidence (agent state: ${finalProgress.status}).`
              : 'API execution stream completed.',
          verified: chatMode !== 'build' || (agentLoopEnabled && finalProgress.status === 'ready'),
          usage,
        });
        await guard.settle({
          promptTokens: cumulativeUsage.promptTokens,
          completionTokens: cumulativeUsage.completionTokens,
          totalTokens: cumulativeUsage.totalTokens,
        });
      },
      onError: (error: any) => {
        void executionCore.complete({
          outcome: request.signal.aborted ? 'cancelled' : 'failed',
          summary: request.signal.aborted
            ? 'API execution was cancelled by the client.'
            : toSafeStreamErrorMessage(error),
          verified: false,
          usage: normalizeExecutionUsage(cumulativeUsage),
        });
        void guard.settle({
          promptTokens: cumulativeUsage.promptTokens,
          completionTokens: cumulativeUsage.completionTokens,
          totalTokens: cumulativeUsage.totalTokens,
          failed: true,
        });

        return toSafeStreamErrorMessage(error);
      },
    });

    /*
     * createUIMessageStreamResponse sets the whole SSE header set, including
     * `x-vercel-ai-ui-message-stream: v1`, and pipes the chunk stream through
     * JsonToSseTransformStream. The v4 hand-rolled headers are gone; note that
     * `Text-Encoding: chunked` is meaningless on the Fetch API and was dropped.
     */
    return createUIMessageStreamResponse({
      stream: uiStream,
      keepAliveMs: 15_000,
      headers: { 'X-CodeArt-Run-Id': apiJournal.snapshot.run.runId },
    });
  } catch (error: unknown) {
    await guard.settle({
      promptTokens: cumulativeUsage.promptTokens,
      completionTokens: cumulativeUsage.completionTokens,
      totalTokens: cumulativeUsage.totalTokens,
      failed: true,
    });
    logger.error('Chat route error');

    /*
     * Same credential check as before, but as a typed error so the status,
     * retryability and provider survive into the response body. The client reads
     * those fields to pick its alert type, so they are part of the contract.
     */
    const message = error instanceof Error ? error.message : String(error);

    if (message.includes('API key')) {
      return toApiErrorResponse(toMissingCredentialError('unknown', message));
    }

    return toApiErrorResponse(error);
  }
}
