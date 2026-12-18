# Chat & LLM API

<cite>
**Referenced Files in This Document**
- [api.chat.ts](file://app/routes/api.chat.ts)
- [api.llmcall.ts](file://app/routes/api.llmcall.ts)
- [api.chats.ts](file://app/routes/api.chats.ts)
- [api.chats.$id.ts](file://app/routes/api.chats.$id.ts)
- [api.codex.ts](file://app/routes/api.codex.ts)
- [api.codex.chat.ts](file://app/routes/api.codex.chat.ts)
- [api.codex.runs.$runId.ts](file://app/routes/api.codex.runs.$runId.ts)
- [api.clarify.ts](file://app/routes/api.clarify.ts)
- [smart-discovery.ts](file://app/lib/orchestrator/smart-discovery.ts)
- [schemas.ts](file://app/lib/.server/api/schemas.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction
This document provides comprehensive API documentation for chat and LLM endpoints, including:
- Chat message sending/receiving via `/api/chat`
- Direct LLM calls via `/api/llmcall`
- Chat management via `/api/chats` and `/api/chats/:id`
- Codex integration via `/api/codex/*`
- Clarification and discovery rounds via `/api/clarify`
- Conversation history operations
- Streaming response handling, message schemas, tool call formats, context management, rate limiting, and error handling
- Examples of real-time chat interactions, file attachments, and multi-turn conversations

The endpoints are implemented as React Router server actions and loaders, with strict request validation, bounded body sizes, provider billing guards, structured streaming responses, and a clarification engine that can ask targeted questions before building or planning.

## Project Structure
The relevant API routes live under `app/routes`. Each route exports either a loader (GET) or action (POST/PATCH/DELETE), and uses shared schema validation and error utilities from `app/lib/.server/api`. The clarification flow is coordinated by `app/lib/orchestrator/smart-discovery.ts`, which defines round limits, question parsing, and intent heuristics.

```mermaid
graph TB
subgraph "API Routes"
A["/api/chat<br/>POST"]
B["/api/llmcall<br/>POST"]
C["/api/chats<br/>GET / POST"]
D["/api/chats/:id<br/>GET / PATCH / DELETE / POST"]
E["/api/codex<br/>GET / POST"]
F["/api/codex/chat<br/>POST"]
G["/api/codex/runs/:runId<br/>GET / DELETE"]
H["/api/clarify<br/>POST"]
end
subgraph "Shared Validation"
S["schemas.ts<br/>REQUEST_LIMITS + Zod schemas"]
SD["smart-discovery.ts<br/>MAX_DISCOVERY_ROUNDS, shouldAskDiscoveryQuestions"]
end
A --> S
B --> S
C --> S
D --> S
E --> S
F --> S
G --> S
H --> SD
```

**Diagram sources**
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.llmcall.ts:26-97](file://app/routes/api.llmcall.ts#L26-L97)
- [api.chats.ts:26-108](file://app/routes/api.chats.ts#L26-L108)
- [api.chats.$id.ts:17-130](file://app/routes/api.chats.$id.ts#L17-L130)
- [api.codex.ts:18-80](file://app/routes/api.codex.ts#L18-L80)
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.codex.runs.$runId.ts:7-53](file://app/routes/api.codex.runs.$runId.ts#L7-L53)
- [api.clarify.ts:25-32](file://app/routes/api.clarify.ts#L25-L32)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)

**Section sources**
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.llmcall.ts:26-97](file://app/routes/api.llmcall.ts#L26-L97)
- [api.chats.ts:26-108](file://app/routes/api.chats.ts#L26-L108)
- [api.chats.$id.ts:17-130](file://app/routes/api.chats.$id.ts#L17-L130)
- [api.codex.ts:18-80](file://app/routes/api.codex.ts#L18-L80)
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.codex.runs.$runId.ts:7-53](file://app/routes/api.codex.runs.$runId.ts#L7-L53)
- [api.clarify.ts:25-32](file://app/routes/api.clarify.ts#L25-L32)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)

## Core Components
- Request validation and limits: Centralized in `schemas.ts`, defining `REQUEST_LIMITS` and Zod schemas for chat, LLM call, and related payloads.
- Billing and guardrails: Both `/api/chat` and `/api/llmcall` use a guarded execution flow to enforce provider quotas, step limits, and token budgets before calling providers.
- Streaming: `/api/chat` returns a UI message stream; `/api/llmcall` supports both text streaming and JSON responses; `/api/codex/chat` streams NDJSON events.
- Context management: `/api/chat` can summarize conversation history, select relevant files, and build a context envelope for the model.
- Tooling: `/api/chat` integrates MCP tools, project tools, plugin tools, and agent loop tools, emitting tool call annotations into the stream.
- Persistence: `/api/chats` and `/api/chats/:id` manage chat creation, retrieval, updates, duplication, forking, and snapshots.
- Clarification and discovery: `/api/clarify` performs intent classification, generates up to four focused questions, enforces a maximum of two discovery rounds, truncates understanding summaries to 1000 characters, and applies final-round behavior that avoids re-asking already answered decisions.

**Section sources**
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.llmcall.ts:26-97](file://app/routes/api.llmcall.ts#L26-L97)
- [api.chats.ts:26-108](file://app/routes/api.chats.ts#L26-L108)
- [api.chats.$id.ts:17-130](file://app/routes/api.chats.$id.ts#L17-L130)
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.clarify.ts:25-32](file://app/routes/api.clarify.ts#L25-L32)
- [api.clarify.ts:40-119](file://app/routes/api.clarify.ts#L40-L119)
- [api.clarify.ts:121-176](file://app/routes/api.clarify.ts#L121-L176)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)

## Architecture Overview
High-level flow for chat, LLM, Codex, and clarification endpoints:

```mermaid
sequenceDiagram
participant Client as "Client"
participant ChatRoute as "/api/chat"
participant Guard as "Billing Guard"
participant Stream as "streamText"
participant Provider as "LLM Provider"
participant Clarify as "/api/clarify"
participant Discovery as "smart-discovery"
Client->>ChatRoute : POST messages, files, options
ChatRoute->>ChatRoute : Validate body (schemas.ts)
ChatRoute->>Guard : prepareGuardedLlmExecution(...)
Guard-->>ChatRoute : apiKeys, providerSettings, env
ChatRoute->>Stream : streamText({messages, tools, options})
Stream->>Provider : Call model with tokens capped
Provider-->>Stream : Chunks, usage
Stream-->>ChatRoute : UIMessage stream
ChatRoute-->>Client : UI Message Stream (data chunks, toolCall, usage)
Client->>Clarify : POST prompt, mode, conversationSummary, discoveryRound
Clarify->>Discovery : shouldAskDiscoveryQuestions(prompt, mode, round)
Discovery-->>Clarify : boolean
Clarify->>Provider : Build clarify prompt with round-aware instructions
Provider-->>Clarify : JSON plan with understanding and questions
Clarify-->>Client : needsClarification, understanding, questions
```

**Diagram sources**
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.chat.ts:276-781](file://app/routes/api.chat.ts#L276-L781)
- [api.clarify.ts:182-413](file://app/routes/api.clarify.ts#L182-L413)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)

## Detailed Component Analysis

### POST /api/chat
Purpose: Send a chat message and receive a streamed assistant response with tool calls, progress, and usage.

Request
- Method: POST
- Content-Type: application/json
- Body fields (validated by `chatRequestSchema`):
  - `messages`: array of UI messages (at least one). Each message may include `parts` or legacy `content`.
  - `files`: optional map of file entries.
  - `projectContext`: optional metadata about project structure.
  - `canonicalRequest`: optional normalized request envelope.
  - `runId`: optional idempotency key for replay.
  - `promptId`: optional prompt identifier.
  - `contextOptimization`: boolean to enable summary and file selection.
  - `chatMode`: "discuss" or "build".
  - `agentMode`: boolean to enable agent loop.
  - `designScheme`: optional design palette/features/font.
  - `projectDatabase`: optional database provisioning flags.
  - `maxLLMSteps`: integer between 1 and `MAX_LLM_STEPS`.
  - `webSearchEnabled`: boolean.
  - `connectorEnabled`: object toggling connectors like browser-use-cloud.
  - `toolEnabled`: record mapping tool names to booleans.
  - `projectId`, `workspaceId`: optional scoping identifiers.
  - `rulesSkills`: optional list of rules/skills.
  - `plugins`: optional plugin definitions.

Response
- Streaming UI message stream containing:
  - Text content chunks
  - `data-toolCall` annotations for tool invocations
  - `data-progress` events for thinking/tool/response phases
  - `data-chatSummary` and `data-codeContext` when context optimization is enabled
  - `data-usage` at completion with token counts and estimated cost

Streaming format
- The endpoint returns a UI message stream built from `createUIMessageStream` and merged with `toUIMessageStream`. Clients should consume the stream and render parts accordingly.

Rate limiting and safety
- Body size limited by `MAX_CHAT_BODY_BYTES`.
- `maxLLMSteps` bounded by `MAX_LLM_STEPS`.
- Billing guard enforces per-request spend and step caps.

Error handling
- Validation errors return structured API errors.
- Provider errors are mapped to safe messages and logged without credentials.

Examples
- Real-time chat: send a user message with optional files; receive incremental text and tool call annotations until `data-usage` completes.
- Multi-turn conversation: append previous messages to `messages`; optionally enable `contextOptimization` to auto-summarize and select files.
- File attachments: include `files` map or inline data URLs within message parts; respect attachment limits.

**Section sources**
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.chat.ts:276-781](file://app/routes/api.chat.ts#L276-L781)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)

### POST /api/llmcall
Purpose: Make a direct LLM call with optional streaming output.

Request
- Method: POST
- Content-Type: application/json
- Body fields (validated by `llmCallRequestSchema`):
  - `system`: optional system prompt.
  - `message`: required user message.
  - `model`: model name or auto-selection.
  - `provider`: provider info object with `name`.
  - `streamOutput`: boolean to return a text stream instead of JSON.

Response
- Non-streaming: JSON response with generated text and usage.
- Streaming: plain text stream with `Content-Type: text/plain; charset=utf-8`.

Token limits
- Completion token limit is derived from model details or provider defaults.
- Requests exceeding model context window or completion limit return actionable 400 errors.

Error handling
- Token-limit failures return specific codes.
- Missing credentials return missing credential errors.
- Other errors return structured API errors.

Examples
- Simple non-streaming call: provide `system`, `message`, `model`, `provider`.
- Streaming call: set `streamOutput: true` and read the text stream incrementally.

**Section sources**
- [api.llmcall.ts:26-97](file://app/routes/api.llmcall.ts#L26-L97)
- [api.llmcall.ts:138-184](file://app/routes/api.llmcall.ts#L138-L184)
- [api.llmcall.ts:185-313](file://app/routes/api.llmcall.ts#L185-L313)
- [schemas.ts:232-241](file://app/lib/.server/api/schemas.ts#L232-L241)

### GET /api/chats and POST /api/chats
Purpose: List user chats and create or upsert chat records.

GET
- Returns an array of chats for the authenticated user.
- If the database is not configured, returns an empty array.

POST
- Validates body with `saveChatSchema`.
- Supports `mode`: "create" or "upsert".
- Creates a new chat if no `id` is provided or mode is "create".
- Upserts an existing chat otherwise.

Fields
- `mode`: optional enum defaulting to "upsert".
- `id`, `urlId`: optional identifiers.
- `description`: optional string.
- `messages`: array of messages.
- `metadata`: optional record.
- `timestamp`: optional string.
- `ensureUrlId`: optional boolean.
- `projectId`: optional UUID.
- `snapshot`: optional record.

Responses
- Create returns 201 with created chat.
- Upsert returns 200 with saved chat and ids.
- Errors return structured messages with appropriate status codes.

**Section sources**
- [api.chats.ts:26-37](file://app/routes/api.chats.ts#L26-L37)
- [api.chats.ts:39-108](file://app/routes/api.chats.ts#L39-L108)

### GET /api/chats/:id, PATCH /api/chats/:id, DELETE /api/chats/:id, POST /api/chats/:id
Purpose: Retrieve, update, delete, fork/duplicate/archive snapshot a specific chat.

GET
- Loads a single chat by id for the authenticated user.
- Returns 404 if not found.

PATCH
- Updates description, snapshot, and/or projectId.

DELETE
- Deletes the chat.

POST
- Actions:
  - `archived-snapshot`: returns archived snapshot for given message ids.
  - `fork`: forks chat at a specific message id.
  - `duplicate`: duplicates the chat.

Responses
- GET returns chat object.
- PATCH returns `{ ok: true }`.
- DELETE returns `{ ok: true }`.
- POST returns results based on action.

**Section sources**
- [api.chats.$id.ts:17-38](file://app/routes/api.chats.$id.ts#L17-L38)
- [api.chats.$id.ts:40-130](file://app/routes/api.chats.$id.ts#L40-L130)

### GET /api/codex and POST /api/codex
Purpose: Manage Codex CLI OAuth lifecycle and check status.

GET
- Returns Codex status for the workspace owner.

POST
- Actions:
  - `start_login`: initiates OAuth login.
  - `complete_callback`: completes OAuth callback with `callbackUrl`.
  - `logout`: logs out Codex.
  - Default: returns current status.

Validation
- Body validated by `codexActionSchema`.

**Section sources**
- [api.codex.ts:18-29](file://app/routes/api.codex.ts#L18-L29)
- [api.codex.ts:31-80](file://app/routes/api.codex.ts#L31-L80)

### POST /api/codex/chat
Purpose: Start a Codex chat session with streaming NDJSON events.

Request
- Method: POST
- Content-Type: application/json
- Body fields (validated by `codexChatSchema`):
  - `runId`: optional run id for replay.
  - `afterSequence`: optional sequence number for replay offset.
  - `prompt`: required user prompt.
  - `model`: optional model (default "codex-auto").
  - `provider`: optional provider.
  - `workspaceId`: optional workspace id.
  - `chatMode`: "build" or "discuss".
  - `projectId`: optional project id.
  - `internalDbActive`: optional flag.
  - `webSearchEnabled`: optional boolean.
  - `conversationHistory`: optional array of { role, text }.
  - `rulesSkills`: optional rules/skills.
  - `filesSnapshot`: optional array of { relativePath, content }.
  - `images`: optional array of { label, dataUrl }.
  - `capabilities`: optional record of capabilities.
  - `canonicalRequest`: optional normalized envelope.

Response
- Streaming NDJSON with contract events.
- If `runId` exists, replays stored events starting at `afterSequence`.

Processing
- Normalizes canonical request.
- Compiles rules and skills prompt.
- Resolves starter files and builds full prompt.
- Routes model using hybrid router.
- Streams via `createWebCodexStream`.

**Section sources**
- [api.codex.chat.ts:23-81](file://app/routes/api.codex.chat.ts#L23-L81)
- [api.codex.chat.ts:83-266](file://app/routes/api.codex.chat.ts#L83-L266)

### GET /api/codex/runs/:runId and DELETE /api/codex/runs/:runId
Purpose: Replay or cancel a Codex run.

GET
- Replays execution run events with optional `after` query parameter.
- Returns 404 if run not found.

DELETE
- Cancels the run.
- Returns success or conflict status.

**Section sources**
- [api.codex.runs.$runId.ts:7-30](file://app/routes/api.codex.runs.$runId.ts#L7-L30)
- [api.codex.runs.$runId.ts:32-53](file://app/routes/api.codex.runs.$runId.ts#L32-L53)

### POST /api/clarify
Purpose: Decide whether a request needs clarification and generate focused questions before planning or building.

Request
- Method: POST
- Content-Type: application/json
- Body fields (validated by `clarifySchema`):
  - `prompt`: required user prompt, trimmed and limited to 20,000 characters.
  - `provider`: optional provider name.
  - `model`: optional model name.
  - `mode`: optional enum defaulting to `"plan"`; accepted values are `"build"`, `"plan"`, and `"discuss"`.
  - `conversationSummary`: optional prior conversation summary, limited to 12,000 characters.
  - `discoveryRound`: optional integer between 1 and `MAX_DISCOVERY_ROUNDS`, defaulting to 1.

Response
- JSON object with:
  - `needsClarification`: boolean indicating whether questions should be shown.
  - `understanding`: short human-readable summary of what the AI understood, truncated to 1000 characters.
  - `questions`: array of up to four focused questions, each with validated labels, descriptions, swatches, and multi-select flags.
  - `source`: indicates the origin of the plan, such as `"context-synthesizer"`, `"codex-ai"`, or `"llm-ai"`.

Discovery round behavior
- `shouldAskDiscoveryQuestions` rejects discussion-only prompts, very short inputs, trivial acknowledgments, and any round beyond `MAX_DISCOVERY_ROUNDS`.
- `MAX_DISCOVERY_ROUNDS` is currently 2. Round 1 opens material ambiguities; round 2 is final and only asks about blocking decisions newly introduced by earlier answers.
- On the final round, the clarify prompt instructs the model to treat previously answered questions as decided, avoid re-asking them, and stop asking once no blocking ambiguity remains.

Question generation limits
- Parsed questions are sliced to a maximum of four.
- Question text is trimmed and truncated to 180 characters.
- Options are trimmed to 100 characters, descriptions to 140 characters, and swatches to four hex colors.
- Questions must have at least two valid options after filtering.

Understanding summary length
- The understanding field is trimmed and truncated to 1000 characters so clients can display it safely without overflowing UI containers.

Provider routing
- When `provider` is `"CodexCLI"`, the endpoint checks Codex installation and login status, routes to a suggested model, and runs a quick completion with a generous timeout.
- For other providers, the endpoint resolves available models, prepares a guarded LLM execution, streams a single-step result, and parses the returned JSON into a `DiscoveryPlan`.
- A failure to produce a valid plan returns a structured upstream error rather than silently falling back to “no clarification needed.”

Rate limiting
- The endpoint uses scoped rate limiting keyed by workspace owner and model to prevent unbounded provider round-trips.

Error handling
- Invalid requests return `invalid_request`.
- Missing or unavailable providers return `provider_unavailable`.
- Upstream parse or timeout failures return `upstream_error` with appropriate HTTP status codes.

Examples
- Initial clarification: send `prompt`, `mode: "build"`, and omit `discoveryRound` to start round 1.
- Final round: send `discoveryRound: 2` with the same prompt plus the prior conversation summary; the model will only ask about newly introduced blocking ambiguities.
- No clarification needed: short or purely informational prompts return `needsClarification: false` with an empty question list.

**Section sources**
- [api.clarify.ts:25-32](file://app/routes/api.clarify.ts#L25-L32)
- [api.clarify.ts:40-119](file://app/routes/api.clarify.ts#L40-L119)
- [api.clarify.ts:121-176](file://app/routes/api.clarify.ts#L121-L176)
- [api.clarify.ts:178-413](file://app/routes/api.clarify.ts#L178-L413)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)

## Dependency Analysis
Key dependencies across endpoints:
- Shared validation: `schemas.ts` defines `REQUEST_LIMITS` and Zod schemas used by all routes.
- Billing guard: `/api/chat` and `/api/llmcall` call `prepareGuardedLlmExecution` to enforce quotas and steps.
- Streaming: `/api/chat` uses `streamText` and UI message stream utilities; `/api/llmcall` supports text streaming; `/api/codex/chat` streams NDJSON.
- Context optimization: `/api/chat` summarizes and selects files when enabled.
- Tools: `/api/chat` composes MCP, project, plugin, and agent loop tools and emits tool call annotations.
- Persistence: `/api/chats*` interacts with chat repository functions for CRUD and advanced operations.
- Clarification orchestration: `/api/clarify` depends on `smart-discovery.ts` for round gating, intent heuristics, and question parsing, and on provider routing for dynamic question generation.

```mermaid
graph LR
S["schemas.ts"] --> C["/api/chat"]
S --> L["/api/llmcall"]
S --> CH["/api/chats"]
S --> CID["/api/chats/:id"]
S --> CDX["/api/codex"]
S --> CDC["/api/codex/chat"]
S --> R["/api/codex/runs/:runId"]
SD["smart-discovery.ts"] --> CL["/api/clarify"]
C --> G["Billing Guard"]
L --> G
C --> ST["streamText"]
L --> ST
C --> TOOLS["MCP/Project/Plugin/Agent Tools"]
CDC --> STREAM["NDJSON Stream"]
CL --> PROVIDER["CodexCLI or User API Key Provider"]
```

**Diagram sources**
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.llmcall.ts:26-97](file://app/routes/api.llmcall.ts#L26-L97)
- [api.chats.ts:26-108](file://app/routes/api.chats.ts#L26-L108)
- [api.chats.$id.ts:17-130](file://app/routes/api.chats.$id.ts#L17-L130)
- [api.codex.ts:18-80](file://app/routes/api.codex.ts#L18-L80)
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.codex.runs.$runId.ts:7-53](file://app/routes/api.codex.runs.$runId.ts#L7-L53)
- [api.clarify.ts:182-413](file://app/routes/api.clarify.ts#L182-L413)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)

**Section sources**
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.llmcall.ts:26-97](file://app/routes/api.llmcall.ts#L26-L97)
- [api.chats.ts:26-108](file://app/routes/api.chats.ts#L26-L108)
- [api.chats.$id.ts:17-130](file://app/routes/api.chats.$id.ts#L17-L130)
- [api.codex.ts:18-80](file://app/routes/api.codex.ts#L18-L80)
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.codex.runs.$runId.ts:7-53](file://app/routes/api.codex.runs.$runId.ts#L7-L53)
- [api.clarify.ts:182-413](file://app/routes/api.clarify.ts#L182-L413)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)

## Performance Considerations
- Request bodies are bounded to prevent excessive memory and compute usage.
- `maxLLMSteps` controls provider round-trips per request; it is capped by `MAX_LLM_STEPS`.
- Token limits are enforced per model/provider to avoid overuse and costly failures.
- Streaming reduces latency by delivering chunks progressively.
- Context optimization can reduce prompt size by summarizing and selecting relevant files.
- Tool call processing and agent loops add overhead but improve capability; ensure appropriate timeouts and retries.
- Clarification rounds are intentionally shallow: at most two rounds, with the final round restricted to blocking ambiguities and a hard cap of four questions per round.
- Understanding summaries are truncated to 1000 characters to keep client-side rendering predictable.
- Scoped rate limiting protects `/api/clarify` from unbounded provider calls.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Validation errors: Check field types, lengths, and enums against schemas. Ensure `messages` is an array and `role` is recognized.
- Token limit errors: Reduce message size or choose a model with higher limits. Use streaming for long outputs.
- Missing credentials: Configure provider keys securely; do not pass them in request bodies.
- Run conflicts: When using `runId`, ensure uniqueness; replay existing runs instead of re-executing side effects.
- Database unavailable: Chat listing and persistence endpoints return specific statuses when the database is not configured.
- Clarification always returns no questions: Verify `mode` is not `"discuss"`, the prompt is longer than six characters, and the input is not a trivial acknowledgment.
- Clarification exceeds question limits: The parser slices questions to four and filters out invalid options; ensure the model returns well-formed choices.
- Clarification never reaches final round: `discoveryRound` must not exceed `MAX_DISCOVERY_ROUNDS`, which is currently 2.
- Clarification fails with upstream error: Check provider availability, authentication, and timeout settings; retry only after confirming the request payload is valid.

**Section sources**
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [api.llmcall.ts:138-184](file://app/routes/api.llmcall.ts#L138-L184)
- [api.chats.ts:26-108](file://app/routes/api.chats.ts#L26-L108)
- [api.chats.$id.ts:17-130](file://app/routes/api.chats.$id.ts#L17-L130)
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.clarify.ts:182-413](file://app/routes/api.clarify.ts#L182-L413)
- [smart-discovery.ts:119-162](file://app/lib/orchestrator/smart-discovery.ts#L119-L162)

## Conclusion
The Chat & LLM API provides robust, secure, and scalable endpoints for conversational AI features. With strict validation, billing guards, streaming support, rich tool integrations, and a clarification engine that asks focused questions before building, clients can implement real-time chat, file attachments, multi-turn conversations, and Codex workflows reliably. Proper error handling, scoped rate limiting, and bounded discovery rounds ensure predictable behavior under load while keeping clarifications concise and actionable.

[No sources needed since this section summarizes without analyzing specific files]