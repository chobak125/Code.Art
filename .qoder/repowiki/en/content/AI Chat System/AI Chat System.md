# AI Chat System

<cite>
**Referenced Files in This Document**
- [BaseChat.tsx](file://app/components/chat/BaseChat.tsx)
- [ChatBox.tsx](file://app/components/chat/ChatBox.tsx)
- [Chat.client.tsx](file://app/components/chat/Chat.client.tsx)
- [Messages.client.tsx](file://app/components/chat/Messages.client.tsx)
- [AssistantMessage.tsx](file://app/components/chat/AssistantMessage.tsx)
- [UserMessage.tsx](file://app/components/chat/UserMessage.tsx)
- [Markdown.tsx](file://app/components/chat/Markdown.tsx)
- [DiscoveryCard.tsx](file://app/components/chat/DiscoveryCard.tsx)
- [smart-discovery.ts](file://app/lib/orchestrator/smart-discovery.ts)
- [api.clarify.ts](file://app/routes/api.clarify.ts)
- [api.chat.ts](file://app/routes/api.chat.ts)
- [stream-text.ts](file://app/lib/.server/llm/stream-text.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Multi-Round Clarification and Discovery Flow](#multi-round-clarification-and-discovery-flow)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction
This document explains the AI Chat System with a focus on the chat interface, streaming responses, tool call integration, context management, conversation history, and the multi-round clarification flow that decides whether an ambiguous request needs design or product direction before planning or building. It covers BaseChat and ChatBox, the new Chat.client discovery orchestrator, DiscoveryCard, intent classification, design direction locking through structured options, and the two-round discovery ceiling enforced by smart-discovery and api.clarify. Message rendering with Markdown support, attachment handling, real-time response processing, LLM provider abstraction, multi-model support, streaming protocols, error handling, and performance optimization are also included. Concrete examples reference actual code paths to guide extending functionality, adding tools, customizing message rendering, integrating additional providers, and extending the clarification pipeline.

## Project Structure
The chat system is composed of:
- UI layer: BaseChat orchestrates layout, state, and child components; ChatBox renders the input area, model/provider selection, attachments, and controls; Messages, AssistantMessage, UserMessage render messages; Markdown provides rich rendering with streaming optimizations; Chat.client orchestrates the full send lifecycle including multi-round clarification; DiscoveryCard presents dynamic questions with single/multi-select options, color swatches, free-text answers, and skip-to-build behavior.
- Server layer: api.chat handles request validation, routing, context optimization, tool orchestration, and SSE streaming; stream-text builds prompts, selects models/providers, and streams tokens; api.clarify runs lightweight heuristic pre-filtering, dynamic AI intent classification, structured question generation, and safe JSON parsing for the clarification plan.

```mermaid
graph TB
subgraph "Client"
A["BaseChat.tsx"]
B["ChatBox.tsx"]
C["Chat.client.tsx"]
D["Messages.client.tsx"]
E["AssistantMessage.tsx"]
F["UserMessage.tsx"]
G["Markdown.tsx"]
H["DiscoveryCard.tsx"]
end
subgraph "Server"
I["api.chat.ts"]
J["stream-text.ts"]
K["api.clarify.ts"]
L["smart-discovery.ts"]
end
A --> B
A --> C
B --> |POST /api/chat| I
C --> |POST /api/clarify| K
K --> L
K --> J
I --> J
J --> |SSE stream| I
I --> |UI Message Stream| D
D --> E
D --> F
E --> G
F --> G
C --> H
H --> C
```

**Diagram sources**
- [BaseChat.tsx:110-660](file://app/components/chat/BaseChat.tsx#L110-L660)
- [ChatBox.tsx:94-637](file://app/components/chat/ChatBox.tsx#L94-L637)
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)
- [Messages.client.tsx:39-146](file://app/components/chat/Messages.client.tsx#L39-L146)
- [AssistantMessage.tsx:65-279](file://app/components/chat/AssistantMessage.tsx#L65-L279)
- [UserMessage.tsx:20-96](file://app/components/chat/UserMessage.tsx#L20-L96)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [DiscoveryCard.tsx:1-350](file://app/components/chat/DiscoveryCard.tsx#L1-L350)
- [smart-discovery.ts:1-178](file://app/lib/orchestrator/smart-discovery.ts#L1-L178)
- [api.clarify.ts:1-414](file://app/routes/api.clarify.ts#L1-L414)
- [api.chat.ts:55-800](file://app/routes/api.chat.ts#L55-L800)
- [stream-text.ts:77-423](file://app/lib/.server/llm/stream-text.ts#L77-L423)

**Section sources**
- [BaseChat.tsx:110-660](file://app/components/chat/BaseChat.tsx#L110-L660)
- [ChatBox.tsx:94-637](file://app/components/chat/ChatBox.tsx#L94-L637)
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)
- [Messages.client.tsx:39-146](file://app/components/chat/Messages.client.tsx#L39-L146)
- [AssistantMessage.tsx:65-279](file://app/components/chat/AssistantAssistantMessage.tsx#L65-L279)
- [UserMessage.tsx:20-96](file://app/components/chat/UserMessage.tsx#L20-L96)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [DiscoveryCard.tsx:1-350](file://app/components/chat/DiscoveryCard.tsx#L1-L350)
- [smart-discovery.ts:1-178](file://app/lib/orchestrator/smart-discovery.ts#L1-L178)
- [api.clarify.ts:1-414](file://app/routes/api.clarify.ts#L1-L414)
- [api.chat.ts:55-800](file://app/routes/api.chat.ts#L55-L800)
- [stream-text.ts:77-423](file://app/lib/.server/llm/stream-text.ts#L77-L423)

## Core Components
- BaseChat: Orchestrates chat lifecycle, model/provider selection, API key management, speech-to-text, workbench integration, alerts, progress annotations, and delegates rendering to ChatBox and Messages.
- ChatBox: Renders the prompt input, file/image attachments, screenshot capture, connector toggles, model settings, send/stop behavior, and mode switching (discuss/plan/build).
- Chat.client: Owns the full send lifecycle, including multi-round clarification, discovery round tracking, failure handling, pending discovery state, and continuation into plan or build execution.
- Messages: Manages archived vs live messages, parsing for artifacts/actions, rewind/fork actions, and renders user/assistant bubbles.
- AssistantMessage: Extracts reasoning text, usage/cost, tool invocations, and renders Markdown or tool panels depending on chat mode.
- UserMessage: Normalizes content from legacy and new message shapes, strips metadata, and renders images and Markdown.
- Markdown: High-performance streaming renderer that splits content into frozen blocks and a live tail block, supports code blocks, quick actions, and artifact injection.
- DiscoveryCard: Presents dynamic questions with category badges, single or multi-select options, optional color swatches, free-text answers, step navigation, auto-advance behavior, and skip-to-build fallback.

**Section sources**
- [BaseChat.tsx:110-660](file://app/components/chat/BaseChat.tsx#L110-L660)
- [ChatBox.tsx:94-637](file://app/components/chat/ChatBox.tsx#L94-L637)
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)
- [Messages.client.tsx:39-146](file://app/components/chat/Messages.client.tsx#L39-L146)
- [AssistantMessage.tsx:65-279](file://app/components/chat/AssistantMessage.tsx#L65-L279)
- [UserMessage.tsx:20-96](file://app/components/chat/UserMessage.tsx#L20-L96)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [DiscoveryCard.tsx:1-350](file://app/components/chat/DiscoveryCard.tsx#L1-L350)

## Architecture Overview
The chat flow integrates client-side composition, server-side streaming, and an optional AI-driven clarification stage:

```mermaid
sequenceDiagram
participant U as "User"
participant CB as "ChatBox.tsx"
participant CC as "Chat.client.tsx"
participant DC as "DiscoveryCard.tsx"
participant API as "api.chat.ts"
participant AC as "api.clarify.ts"
participant SD as "smart-discovery.ts"
participant ST as "stream-text.ts"
participant M as "Messages.client.tsx"
U->>CB : Type message + attach files
CB->>CC : handleSendMessage()
CC->>SD : shouldAskDiscoveryQuestions(prompt, mode, round)
alt Needs clarification
CC->>AC : POST /api/clarify {prompt, mode, discoveryRound}
AC->>ST : Dynamic intent classification + question generation
ST-->>AC : Text result
AC-->>CC : DiscoveryPlan or NO_CLARIFICATION
CC->>DC : Show PendingDiscoveryHost
DC->>CC : Enriched prompt or skip
CC->>API : Continue with enriched prompt or direct build
else No clarification needed
CC->>API : POST /api/chat {messages, files, options}
end
API->>ST : streamText({messages, options, tools})
ST-->>API : TextStreamPart chunks
API-->>M : createUIMessageStreamResponse (SSE)
M->>M : EnhancedStreamingMessageParser (artifacts/actions)
M-->>U : Render assistant bubble (Markdown + tools)
Note over API,ST : Tool calls annotated and streamed back
```

**Diagram sources**
- [ChatBox.tsx:305-400](file://app/components/chat/ChatBox.tsx#L305-L400)
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)
- [DiscoveryCard.tsx:1-350](file://app/components/chat/DiscoveryCard.tsx#L1-L350)
- [smart-discovery.ts:1-178](file://app/lib/orchestrator/smart-discovery.ts#L1-L178)
- [api.clarify.ts:1-414](file://app/routes/api.clarify.ts#L1-L414)
- [api.chat.ts:55-800](file://app/routes/api.chat.ts#L55-L800)
- [stream-text.ts:77-423](file://app/lib/.server/llm/stream-text.ts#L77-L423)
- [Messages.client.tsx:39-146](file://app/components/chat/Messages.client.tsx#L39-L146)

## Detailed Component Analysis

### BaseChat
Responsibilities:
- Coordinates UI state: streaming, suggestions, transcript loading, QR modal, workbench visibility.
- Manages provider/model lists, API keys, and dynamic model refresh.
- Integrates speech recognition, paste/file upload, and sends messages via sendMessage.
- Wires alerts, progress annotations, tool approval tray, and suggestion chips.
- Delegates rendering to ChatBox and Messages.

Key behaviors:
- Fetches models based on active providers and updates UI accordingly.
- Handles API key changes by refreshing provider-specific models.
- Streams status propagation via onStreamingChange.
- Loads transcript when chat starts and shows fallback states.

Extending:
- Add new provider/model logic by updating providerList and onApiKeysChange flows.
- Integrate new alerts or progress annotations by passing props to ChatBox and Messages.

**Section sources**
- [BaseChat.tsx:110-660](file://app/components/chat/BaseChat.tsx#L110-L660)

### ChatBox
Responsibilities:
- Renders textarea with drag-and-drop, paste handling, Enter to send/stop.
- Shows file/image previews and terminal context attachments.
- Provides ModelSelector, APIKeyManager, AttachmentMenu, ToolAccessMenu, connectors toggles, design dialog, MCP tools, rules/skills modal.
- Controls chat modes (discuss/plan/build) and agent mode.

Key behaviors:
- Disables send when no provider list available.
- Toggles between stop and send based on streaming/enhancingPrompt state.
- Updates connector availability and persists enabled/disabled state.

Extending:
- Add new menu items or connectors by extending the connectors array and UI handlers.
- Customize placeholder text per chat mode.

**Section sources**
- [ChatBox.tsx:94-637](file://app/components/chat/ChatBox.tsx#L94-L637)

### Chat.client
Responsibilities:
- Owns the complete send lifecycle for both plan and build modes.
- Runs lightweight heuristic pre-filtering through shouldAskDiscoveryQuestions.
- Calls /api/clarify when ambiguity is detected, tracks discoveryRound, and manages retryable failures.
- Stores pending discovery state and hands control to DiscoveryCard.
- On confirmation, enriches the original prompt with user answers and continues into plan or build execution.
- Enforces MAX_DISCOVERY_ROUNDS by skipping further discovery after the final round.

Key behaviors:
- Skips discovery when revising an existing plan, in discuss mode, when files or terminal contexts are attached, or when explicit skipDiscovery is set.
- Surfaces clarify failures as user-facing errors instead of silently proceeding.
- Increments discoveryRound and sets skipDiscovery once the ceiling is reached.

Extending:
- Add new discovery gating conditions by updating the condition block before calling /api/clarify.
- Extend enrichment logic by modifying how answers are appended to the original prompt.

**Section sources**
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)

### Messages
Responsibilities:
- Merges archived and live messages, parses assistant content for artifacts/actions.
- Exposes rewind and fork actions, and routes addToolResult appropriately.

Key behaviors:
- Uses EnhancedStreamingMessageParser to extract artifacts/actions without leaking raw tags.
- Filters hidden messages and renders appropriate bubbles.

Extending:
- Add new message flags or annotations by extending parser and filtering logic.

**Section sources**
- [Messages.client.tsx:39-146](file://app/components/chat/Messages.client.tsx#L39-L146)

### AssistantMessage
Responsibilities:
- Extracts reasoning text, usage/cost, tool invocations, and annotation data.
- Renders Markdown or tool panels depending on chat mode.
- Supports quick actions and links within rendered content.

Key behaviors:
- Chooses parsedContent if present, otherwise falls back to parts-based text.
- Displays usage tokens and estimated cost when available.

Extending:
- Add new annotation types by extending filteredAnnotations and display logic.

**Section sources**
- [AssistantMessage.tsx:65-279](file://app/components/chat/AssistantMessage.tsx#L65-L279)

### UserMessage
Responsibilities:
- Normalizes content across legacy and new message shapes.
- Strips metadata and renders images alongside Markdown.

Key behaviors:
- Uses getFileMediaType and getFileUrl for image parts.
- Applies stripMetadata to remove model/provider hints and artifact tags.

Extending:
- Extend stripMetadata to handle additional markup patterns.

**Section sources**
- [UserMessage.tsx:20-96](file://app/components/chat/UserMessage.tsx#L20-L96)

### Markdown
Responsibilities:
- High-performance streaming renderer using ReactMarkdown.
- Splits content into frozen blocks and a live tail block to minimize re-renders during streaming.
- Customizes pre/code blocks, buttons, and special classes for artifacts, selected elements, thoughts, and quick actions.

Key behaviors:
- splitBlocks preserves code fences integrity and memoizes frozen blocks.
- Components map special classes to Artifact, ThoughtBox, CodeBlock, and quick action buttons.

Extending:
- Add new component mappings in components object.
- Adjust splitBlocks logic for custom block separators if needed.

**Section sources**
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)

### DiscoveryCard
Responsibilities:
- Renders a step-by-step clarification card for dynamically generated questions.
- Supports single-choice auto-advance, multi-select selections, free-text answers, and category badges.
- Visualizes design direction choices through optional hex color swatches.
- Builds an enriched prompt containing the original request plus all answers under a Persian marker.
- Allows skipping directly to plan or build while preserving the original prompt.

Key behaviors:
- Tracks stepIndex, selections, customAnswers, and submittedRef to prevent duplicate submissions.
- Marks round 2 as the final clarification round in the UI.
- Normalizes string and object options through normalizeDiscoveryOption.

Extending:
- Add new categories by extending CATEGORY_BADGE.
- Change auto-advance timing or step navigation by adjusting timer and finishWithAnswers logic.

**Section sources**
- [DiscoveryCard.tsx:1-350](file://app/components/chat/DiscoveryCard.tsx#L1-L350)

### Server Streaming and Tool Integration (api.chat.ts and stream-text.ts)
Responsibilities:
- Validates requests, resolves models/providers, prepares context, and orchestrates tools.
- Builds system prompts, injects context buffer and summary, and manages token limits.
- Streams tokens via SSE, annotates tool calls, and merges continuation segments when max tokens are reached.
- Tracks usage, costs, and journals execution outcomes.

Key behaviors:
- Context optimization: creates summary, selects relevant files, and injects them into system prompt.
- Tool orchestration: merges MCP, project, plugin, and agent tools; annotates toolCall events.
- Error handling: maps provider errors to safe messages and logs diagnostics.
- Continuation: appends continue prompt and merges subsequent streams while preserving activity.

Extending:
- Add new tools by registering in mcpService and ensuring unique names.
- Customize system prompt assembly in stream-text for different workflows.

**Section sources**
- [api.chat.ts:55-800](file://app/routes/api.chat.ts#L55-L800)
- [stream-text.ts:77-423](file://app/lib/.server/llm/stream-text.ts#L77-L423)

## Multi-Round Clarification and Discovery Flow
The clarification flow adds intent classification, design direction locking, and a hard two-round ceiling before planning or building proceeds.

Intent classification
- classifyUserIntent performs fast client-side heuristics for question, ambiguous, clear_build, and continuation intents.
- The server uses buildClarifyLlmPrompt to instruct the model to classify intent, decide whether clarification is needed, generate focused questions, and return a structured understanding summary.

Design direction locking
- Questions can include structured options with label, description, and optional hex swatches.
- DiscoveryCard normalizes options, renders swatches, supports multi-select, and records free-text answers.
- Answers are appended under DISCOVERY_ANSWERS_MARKER so later rounds treat prior decisions as locked unless newly introduced blocking ambiguities appear.

Two-round discovery ceiling
- MAX_DISCOVERY_ROUNDS equals 2.
- Round 1 opens material ambiguities.
- Round 2 is final: it may only ask about blocking decisions revealed by round 1 answers, allows at most two questions, and must return needsClarification false when nothing remains.
- Chat.client increments discoveryRound and sets skipDiscovery once the ceiling is reached.

Flow control
- shouldAskDiscoveryQuestions filters trivial inputs, discusses mode, short prompts, internal markers, and rounds beyond the ceiling.
- api.clarify validates input, applies scoped rate limiting, routes through Codex CLI or LLM provider, parses dynamic JSON safely, and returns either a valid DiscoveryPlan or a canonical error.
- parseDynamicDiscoveryJson enforces schema constraints, trims fields, caps questions and options, and rejects malformed plans.

Error handling
- A failed clarification is not treated as “nothing to clarify.”
- Client surfaces the error, appends user and assistant messages, stops the build, and lets the user retry.
- Server distinguishes upstream errors, timeouts, missing credentials, and configuration problems.

```mermaid
flowchart TD
Start["Incoming prompt"]
Heuristic["classifyUserIntent + shouldAskDiscoveryQuestions"]
Decision{"Needs clarification?"}
CallClarify["POST /api/clarify<br/>discoveryRound"]
Parse["parseDynamicDiscoveryJson"]
ShowCard["PendingDiscoveryHost → DiscoveryCard"]
Enrich["Append answers under DISCOVERY_ANSWERS_MARKER"]
NextRound{"round < MAX_DISCOVERY_ROUNDS?"}
BuildOrPlan["Continue to plan or build"]
Fail["Surface clarifyFailure and stop build"]
Start --> Heuristic --> Decision
Decision -- "No" --> BuildOrPlan
Decision -- "Yes" --> CallClarify --> Parse
Parse -- "Valid plan" --> ShowCard
Parse -- "Invalid or none" --> Fail
ShowCard --> Enrich --> NextRound
NextRound -- "Yes" --> CallClarify
NextRound -- "No" --> BuildOrPlan
```

**Diagram sources**
- [smart-discovery.ts:24-178](file://app/lib/orchestrator/smart-discovery.ts#L24-L178)
- [api.clarify.ts:25-176](file://app/routes/api.clarify.ts#L25-L176)
- [api.clarify.ts:182-414](file://app/routes/api.clarify.ts#L182-L414)
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)
- [DiscoveryCard.tsx:101-132](file://app/components/chat/DiscoveryCard.tsx#L101-L132)

**Section sources**
- [smart-discovery.ts:1-178](file://app/lib/orchestrator/smart-discovery.ts#L1-L178)
- [api.clarify.ts:1-414](file://app/routes/api.clarify.ts#L1-L414)
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)
- [DiscoveryCard.tsx:1-350](file://app/components/chat/DiscoveryCard.tsx#L1-L350)

## Dependency Analysis
```mermaid
classDiagram
class BaseChat {
+props : BaseChatProps
+handleSendMessage()
+onApiKeysChange()
}
class ChatBox {
+props : ChatBoxProps
+handleSendMessage()
+handleStop()
}
class ChatClient {
+sendLifecycle()
+discoveryRound
+pendingDiscoveryStore
}
class DiscoveryCard {
+stepIndex
+selections
+customAnswers
+finishWithAnswers()
}
class Messages {
+render()
+append()
}
class AssistantMessage {
+render()
}
class UserMessage {
+render()
}
class Markdown {
+render()
}
class ApiChat {
+action()
}
class ApiClarify {
+action()
+buildClarifyLlmPrompt()
+parseDynamicDiscoveryJson()
}
class SmartDiscovery {
+classifyUserIntent()
+shouldAskDiscoveryQuestions()
+MAX_DISCOVERY_ROUNDS
}
class StreamText {
+streamText()
}
BaseChat --> ChatBox : "renders"
BaseChat --> ChatClient : "delegates send lifecycle"
ChatClient --> DiscoveryCard : "shows pending discovery"
ChatClient --> ApiClarify : "POST /api/clarify"
ChatClient --> ApiChat : "POST /api/chat"
ApiClarify --> SmartDiscovery : "heuristic gate"
ApiClarify --> StreamText : "dynamic intent + questions"
ApiChat --> StreamText : "streams"
Messages --> AssistantMessage : "renders"
Messages --> UserMessage : "renders"
AssistantMessage --> Markdown : "uses"
UserMessage --> Markdown : "uses"
```

**Diagram sources**
- [BaseChat.tsx:110-660](file://app/components/chat/BaseChat.tsx#L110-L660)
- [ChatBox.tsx:94-637](file://app/components/chat/ChatBox.tsx#L94-L637)
- [Chat.client.tsx:1180-1379](file://app/components/chat/Chat.client.tsx#L1180-L1379)
- [DiscoveryCard.tsx:1-350](file://app/components/chat/DiscoveryCard.tsx#L1-L350)
- [Messages.client.tsx:39-146](file://app/components/chat/Messages.client.tsx#L39-L146)
- [AssistantMessage.tsx:65-279](file://app/components/chat/AssistantMessage.tsx#L65-L279)
- [UserMessage.tsx:20-96](file://app/components/chat/UserMessage.tsx#L20-L96)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [api.chat.ts:55-800](file://app/routes/api.chat.ts#L55-L800)
- [api.clarify.ts:1-414](file://app/routes/api.clarify.ts#L1-L414)
- [smart-discovery.ts:1-178](file://app/lib/orchestrator/smart-discovery.ts#L1-L178)
- [stream-text.ts:77-423](file://app/lib/.server/llm/stream-text.ts#L77-L423)

## Performance Considerations
- Streaming Markdown optimization: Content is split into frozen blocks and a live tail block to avoid full re-parsing on every token. Only the last block re-renders, reducing O(message length) work per token.
- Token limit handling: Completion token limits are derived from model details or provider defaults, capped safely, and logged. Reasoning models receive temperature=1 and unsupported parameters are filtered.
- First-token latency logging: In development, first token timing is recorded to diagnose slow provider responses.
- Context optimization: Summaries and file selection reduce payload size and improve relevance; locked files are explicitly excluded from modifications.
- SSE keep-alive and headers: The response uses proper SSE headers and keep-alive intervals to maintain stable connections.
- Clarification cost control: shouldAskDiscoveryQuestions avoids unnecessary provider calls for trivial or continuation prompts. parseDynamicDiscoveryJson caps questions and options, and MAX_DISCOVERY_ROUNDS prevents unbounded clarification loops.
- Scoped rate limiting: /api/clarify uses checkScopedRateLimit to bound auxiliary engine usage even when no provider is configured.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Connection timeouts:
  - Ensure SSE keep-alive is configured and network stability is maintained.
  - Check server-side timeout configuration for stepMs and totalMs in recovery scenarios.
- Rate limiting:
  - Validate request body size and token budgets; guard checks enforce limits before provider calls.
  - Monitor usage annotations and adjust maxLLMSteps or context optimization settings.
  - Clarify endpoint is scoped and rate-limited; repeated retries may hit local-workspace limits.
- Memory management for long conversations:
  - Use context optimization to summarize and select relevant files; sliced messages reduce memory footprint.
  - Avoid retaining large base64 images in state; clear uploadedFiles and imageDataList after sending.
  - Keep discovery round count bounded by MAX_DISCOVERY_ROUNDS to prevent excessive prompt growth.
- Provider errors:
  - Errors are mapped to safe messages and logged with details; inspect logs for provider-specific diagnostics.
  - For missing credentials, ensure API keys are set and refreshed via onApiKeysChange.
  - Clarify failures surface as user-facing errors rather than silent fallbacks; retry explicitly when prompted.
- Ambiguity stuck in clarification loop:
  - Verify round progression and that answers are appended under DISCOVERY_ANSWERS_MARKER.
  - Confirm parseDynamicDiscoveryJson accepts the returned structure and that needsClarification becomes false on the final round.

**Section sources**
- [api.chat.ts:240-269](file://app/routes/api.chat.ts#L240-L269)
- [api.chat.ts:524-531](file://app/routes/api.chat.ts#L524-L531)
- [api.chat.ts:773-800](file://app/routes/api.chat.ts#L773-L800)
- [stream-text.ts:304-343](file://app/lib/.server/llm/stream-text.ts#L304-L343)
- [stream-text.ts:381-406](file://app/lib/.server/llm/stream-text.ts#L381-L406)
- [api.clarify.ts:204-229](file://app/routes/api.clarify.ts#L204-L229)
- [api.clarify.ts:247-414](file://app/routes/api.clarify.ts#L247-L414)
- [Chat.client.tsx:1247-1320](file://app/components/chat/Chat.client.tsx#L1247-L1320)
- [smart-discovery.ts:119-178](file://app/lib/orchestrator/smart-discovery.ts#L119-L178)

## Conclusion
The AI Chat System combines a responsive React UI with a robust server-side streaming pipeline and an optional AI-driven clarification stage. BaseChat and ChatBox manage user interactions and configuration. Chat.client coordinates the full send lifecycle, including multi-round discovery, while DiscoveryCard presents structured questions that lock design and product direction before planning or building. Messages, AssistantMessage, and UserMessage render content efficiently, and Markdown’s streaming optimization ensures smooth real-time updates. On the server, api.chat orchestrates context, tools, and provider routing, stream-text standardizes model calls and token management, and api.clarify provides intent classification, dynamic question generation, safe JSON parsing, and strict two-round ceilings. Extensibility points include adding tools, customizing message rendering, integrating new providers, and extending the clarification pipeline through well-defined interfaces and hooks.

[No sources needed since this section summarizes without analyzing specific files]