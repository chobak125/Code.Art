# Chat Messages API

<cite>
**Referenced Files in This Document**
- [api.chat.ts](file://app/routes/api.chat.ts)
- [schemas.ts](file://app/lib/.server/api/schemas.ts)
- [chat-stream.ts](file://app/lib/.server/api/chat-stream.ts)
- [errors.ts](file://app/lib/.server/api/errors.ts)
- [context.ts](file://app/types/context.ts)
- [messageMigration.ts](file://app/lib/persistence/messageMigration.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [codeart.conf](file://deploy/nginx/codeart.conf)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Endpoint Summary](#endpoint-summary)
3. [Request Schema](#request-schema)
4. [Response Format and Streaming Protocol](#response-format-and-streaming-protocol)
5. [Context Optimization, Design Scheme, and Tool Enablement](#context-optimization-design-scheme-and-tool-enablement)
6. [Error Handling and Rate Limiting](#error-handling-and-rate-limiting)
7. [Examples](#examples)
8. [Architecture Overview](#architecture-overview)
9. [Detailed Component Analysis](#detailed-component-analysis)
10. [Dependency Analysis](#dependency-analysis)
11. [Performance Considerations](#performance-considerations)
12. [Troubleshooting Guide](#troubleshooting-guide)
13. [Conclusion](#conclusion)

## Introduction
This document describes the `POST /api/chat` endpoint used to send chat messages and receive streaming responses. It covers the request schema, response format, streaming protocol, context optimization options, design scheme support, tool enablement flags, error handling, rate limiting, and practical usage examples. The endpoint is implemented as a React Router action that validates input, prepares execution guards, orchestrates model calls, emits progress and tool-call annotations, and returns an SSE-based UI message stream.

## Endpoint Summary
- Method: `POST`
- Path: `/api/chat`
- Content-Type: `application/json`
- Response: Server-Sent Events stream carrying UIMessageStream chunks, progress annotations, tool call events, and usage statistics.
- Authentication and billing guard: Credentials are read from server-side context; the request body must not contain provider API keys.

The route enforces method restrictions through a security wrapper and performs strict JSON body validation before any provider work begins.

**Section sources**
- [api.chat.ts:58-78](file://app/routes/api.chat.ts#L58-L78)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)

## Request Schema
The request body is validated against a Zod schema. The following fields are supported.

### Top-level fields
| Field | Type | Required | Description |
|---|---|---:|---|
| `messages` | Array of UIMessage | Yes | Conversation history. At least one message is required. |
| `files` | Map of file path to file entry | No | Project files attached to the request. |
| `projectContext` | Object | No | Project metadata such as version, existence, file count, paths, manifest paths, and frameworks. |
| `canonicalRequest` | Object | No | Canonical request envelope including model, provider, mode, project identifiers, locked files, rules, images, terminal attachments, and capabilities. |
| `runId` | String | No | Optional idempotent run identifier. Replaying an existing run returns a conflict response. |
| `promptId` | String | No | Optional prompt library identifier. |
| `contextOptimization` | Boolean | No | Enables summary generation and code context selection when appropriate. |
| `chatMode` | Enum | No | `discuss` or `build`. Build mode enables agent loop, project tools, and build-specific behavior. |
| `agentMode` | Boolean | No | Enables agent loop when combined with build mode. |
| `designScheme` | Object | No | Design palette, features, and font configuration passed into system prompts. |
| `projectDatabase` | Object | No | Database provisioning flags for system prompt construction. |
| `maxLLMSteps` | Integer | No | Maximum model round-trips per request. Capped by server limits. |
| `webSearchEnabled` | Boolean | No | Enables web search-related project tools. |
| `connectorEnabled` | Object | No | Feature toggles for connectors such as GitHub, GitLab, Vercel, Netlify, and browser-use-cloud. |
| `toolEnabled` | Record of string to boolean | No | Per-tool enablement flags. Disabled tools are excluded from the tool set. |
| `projectId` | String | No | Scopes MCP and rules storage. |
| `workspaceId` | String | No | Alternative scoping key for MCP. |
| `rulesSkills` | Array | No | Account or project rules and skills. |
| `plugins` | Array | No | Text-utils plugin definitions with allowed tools. |

### Message shape
Each message supports:
- `id`: Optional stable identifier.
- `role`: `system`, `user`, or `assistant`.
- `parts`: Array of parts. Each part may include `type`, `text`, `url`, `mediaType`, `filename`, and `mimeType`. File parts require a URL.
- `content`: Legacy fallback for persisted v4 messages.
- `experimental_attachments`: Optional attachment array bounded per message.

### File map shape
Each file entry supports:
- `type`: `file` or `folder`.
- `content`: Optional text content for files.
- `isBinary`: Optional binary flag.
- `isLocked`: Optional lock flag.
- `lockedByFolder`: Optional folder owning the lock.

### Validation and safety limits
- Body size limit: 16 MB.
- Attachment URL length: up to 16 MB for inline data URLs.
- Message count: up to 500.
- Parts per message: up to 1000.
- Text part length: up to 1,000,000 characters.
- Attachments per message: up to 20.
- URL length: up to 8192 characters unless it is an inline data URL.
- ID length: up to 256 characters.
- Prompt ID length: up to 128 characters.
- Path length: up to 1024 characters.
- File count: up to 5000.
- File content length: up to 4 MB.
- LLM steps: capped at 50.
- Project database URL and key lengths are bounded.
- Rules and plugins arrays are bounded.

Provider API keys are stripped from the request body before processing.

**Section sources**
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)
- [schemas.ts:55-115](file://app/lib/.server/api/schemas.ts#L55-L115)
- [schemas.ts:117-153](file://app/lib/.server/api/schemas.ts#L117-L153)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)

## Response Format and Streaming Protocol
The endpoint returns an SSE stream using the AI SDK UI message stream utilities. The response includes:
- Standard SSE headers.
- A custom header `X-CodeArt-Run-Id` containing the execution run identifier.
- A keep-alive interval of 15 seconds.

### Stream chunk types
| Chunk type | Purpose |
|---|---|
| `start` | Begins the assistant message with a stable `messageId`. |
| `data-progress` | Progress annotation indicating thinking, reading, editing, command execution, audit, or informational updates. |
| `data-chatSummary` | Context annotation carrying a generated summary and associated chat identifier. |
| `data-codeContext` | Context annotation listing selected relevant files. |
| `data-toolCall` | Tool call event describing server name, tool name, description, and call identifier. |
| `data-usage` | Final usage statistics including prompt tokens, completion tokens, total tokens, provider, model, and optional estimated cost. |
| Error chunks | Safe, client-facing error messages mapped from provider errors. |

### Progress annotations
Progress annotations carry:
- `type`: `progress`.
- `label`: Stable label such as `summary`, `context`, `thinking-*`, or `tool-*`.
- `status`: `in-progress` or `complete`.
- `order`: Monotonic ordering number.
- `message`: Human-readable status text.
- Optional fields: `kind`, `filePath`, `addedLines`, `removedLines`, `diffPreview`, `detail`.

### Tool call annotations
Tool call annotations carry:
- `type`: `toolCall`.
- `toolCallId`: Unique call identifier.
- `serverName`: Source server such as `Web MCP`, `Project MCP`, `Agent`, or plugin identifier.
- `toolName`: Tool name.
- `toolDescription`: Human-readable description.

### Usage statistics
At the end of a successful response, the stream emits a usage object with:
- `completionTokens`
- `promptTokens`
- `totalTokens`
- `provider`
- `model`
- `estimatedCostUsd` (when available)

### Streaming behavior
- The initial response starts with a `start` chunk.
- Progress events are emitted during summary generation, context selection, tool execution, and response generation.
- Tool calls emit `data-toolCall` events before execution.
- If the model reaches its output limit, the server can continue the message by appending the previous assistant text and sending a continuation prompt, merging subsequent chunks into the same stream.
- On completion, usage statistics are emitted and the stream ends.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "POST /api/chat"
participant Stream as "UIMessageStream"
participant Model as "Model Provider"
participant Tools as "Tools and MCP"
Client->>Route : "JSON request with messages, files, options"
Route->>Route : "Validate body and apply limits"
Route->>Stream : "Create chat UI message stream"
Stream-->>Client : "start chunk"
Route->>Route : "Generate summary and select context"
Stream-->>Client : "data-chatSummary, data-codeContext, data-progress"
Route->>Tools : "Prepare tools and resolve enabled plugins"
Tools-->>Stream : "Tool call events"
Stream-->>Client : "data-toolCall"
Route->>Model : "streamText with messages and options"
Model-->>Stream : "Text deltas and canonical events"
Stream-->>Client : "Progress and tool activity"
Model-->>Route : "Usage and finish reason"
Route->>Stream : "Merge continuation if needed"
Stream-->>Client : "data-usage"
Stream-->>Client : "Stream complete"
```

**Diagram sources**
- [api.chat.ts:276-846](file://app/routes/api.chat.ts#L276-L846)
- [chat-stream.ts:1-16](file://app/lib/.server/api/chat-stream.ts#L1-L16)

**Section sources**
- [api.chat.ts:276-846](file://app/routes/api.chat.ts#L276-L846)
- [chat-stream.ts:1-16](file://app/lib/.server/api/chat-stream.ts#L1-L16)
- [context.ts:1-33](file://app/types/context.ts#L1-L33)

## Context Optimization, Design Scheme, and Tool Enablement
### Context optimization
When enabled and conditions allow, the server:
- Generates a conversation summary.
- Emits a `data-chatSummary` annotation.
- Selects relevant code files.
- Emits a `data-codeContext` annotation with normalized file paths.
- Builds a canonical context envelope combining pinned requirements, latest user turn, accepted decisions, rejected scope, relevant files, and verification evidence.

Context optimization is gated by:
- `contextOptimization` flag.
- Agent loop state.
- Whether the request is an initial template import.
- Presence of attached files.

### Design scheme
The design scheme object contains:
- `palette`: Color token mapping.
- `features`: Enabled feature flags.
- `font`: Font configuration.

These values are forwarded into system prompt construction so the model can follow theme and typography guidance.

### Tool enablement
- `toolEnabled` is a record mapping tool names to booleans.
- Disabled tools are removed from the merged tool set.
- In build mode, MCP tools, project tools, plugin tools, and agent loop tools are composed together.
- Collisions between built-in tool names are detected and cause a server error.
- Browser-use-cloud tools can be disabled via `connectorEnabled.browserUseCloud`.

**Section sources**
- [api.chat.ts:340-450](file://app/routes/api.chat.ts#L340-L450)
- [api.chat.ts:469-515](file://app/routes/api.chat.ts#L469-L515)
- [schemas.ts:126-130](file://app/lib/.server/api/schemas.ts#L126-L130)
- [schemas.ts:183-192](file://app/lib/.server/api/schemas.ts#L183-L192)
- [schemas.ts:192-192](file://app/lib/.server/api/schemas.ts#L192-L192)

## Error Handling and Rate Limiting
### Error contract
Errors returned by the chat route use a consistent wire shape:
- `error`: Boolean flag.
- `message`: Human-safe message.
- `statusCode`: HTTP status.
- `isRetryable`: Retry hint.
- `provider`: Provider identifier.

Common error codes and statuses include:
- `invalid_request`: 400
- `payload_too_large`: 413
- `request_timeout`: 408
- `client_closed_request`: 499
- `missing_api_key`: 401
- `token_limit_exceeded`: 400
- `rate_limited`: 429
- Internal and upstream errors map to appropriate statuses.

### Streaming error mapping
Provider errors are converted into safe, client-facing messages. Sensitive diagnostics such as URLs or embedded credentials are never echoed. Special cases include:
- Invalid tool arguments.
- Missing or unavailable tools.
- Timeout or abort conditions.
- Token limit exceeded.
- Upstream shared pool rate limiting.
- Network failures.

### Rate limiting
Rate limiting uses a sliding window approach with configurable rules per endpoint and dimension. When a budget is exhausted:
- The response includes `Retry-After`.
- Optional headers `X-RateLimit-Reset` and `X-RateLimit-Limit` may be present.
- The canonical error code is `rate_limited`.

Proxy configuration disables buffering and sets long timeouts to support SSE streams and terminal outputs.

```mermaid
flowchart TD
Start(["Request received"]) --> Validate["Validate JSON body"]
Validate --> Valid{"Valid?"}
Valid --> |No| BadRequest["Return invalid_request 400"]
Valid --> Guard["Apply billing and step guard"]
Guard --> Allowed{"Allowed?"}
Allowed --> |No| GuardError["Return guard error"]
Allowed --> Stream["Create UI message stream"]
Stream --> Emit["Emit start, progress, tool, and usage chunks"]
Emit --> Done{"Finish reason"}
Done --> |Success| Usage["Emit usage and close"]
Done --> |Length| Continue["Continue message if segments remain"]
Continue --> Stream
Done --> |Error| SafeError["Map to safe stream error"]
SafeError --> Close["Close stream"]
```

**Diagram sources**
- [api.chat.ts:70-78](file://app/routes/api.chat.ts#L70-L78)
- [api.chat.ts:847-869](file://app/routes/api.chat.ts#L847-L869)
- [errors.ts:390-434](file://app/lib/.server/api/errors.ts#L390-L434)
- [rate-limit.ts:315-332](file://app/lib/.server/api/rate-limit.ts#L315-L332)

**Section sources**
- [errors.ts:11-70](file://app/lib/.server/api/errors.ts#L11-L70)
- [errors.ts:136-280](file://app/lib/.server/api/errors.ts#L136-L280)
- [errors.ts:390-434](file://app/lib/.server/api/errors.ts#L390-L434)
- [rate-limit.ts:30-52](file://app/lib/.server/api/rate-limit.ts#L30-L52)
- [rate-limit.ts:315-332](file://app/lib/.server/api/rate-limit.ts#L315-L332)
- [codeart.conf:16-35](file://deploy/nginx/codeart.conf#L16-L35)

## Examples
### Basic chat interaction
Send a single user message without files or advanced options. The server responds with a `start` chunk, followed by text deltas, progress events, and a final `data-usage` chunk.

### File attachments
Attach files through the `files` map. If context optimization is enabled, the server may emit `data-chatSummary` and `data-codeContext` annotations before returning the assistant response.

### Multi-turn conversation
Include prior messages in the `messages` array. The server preserves conversation context, applies canonical context envelope logic, and continues messages when the model reaches its output limit.

### Real-time response processing
On the client:
- Open a fetch request to `POST /api/chat`.
- Read the SSE stream.
- Handle `start`, `data-progress`, `data-toolCall`, `data-chatSummary`, `data-codeContext`, and `data-usage` chunks.
- Display progress and tool activity as they arrive.
- Render accumulated text deltas into the assistant message.
- Show usage statistics after the stream completes.

**Section sources**
- [api.chat.ts:276-846](file://app/routes/api.chat.ts#L276-L846)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)

## Architecture Overview
The chat endpoint integrates validation, billing guards, MCP services, plugin tools, project tools, agent loop tools, and model streaming. It produces a unified stream consumed by the client UI.

```mermaid
graph TB
Client["Client App"] --> Route["POST /api/chat"]
Route --> Schema["Zod Schema Validation"]
Route --> Guard["Billing and Step Guard"]
Route --> MCP["MCP Service"]
Route --> Plugins["Plugin Tools"]
Route --> Project["Project Tools"]
Route --> Agent["Agent Loop Tools"]
Route --> Stream["AI SDK UIMessageStream"]
Stream --> SSE["SSE Response"]
Stream --> Model["Model Provider"]
MCP --> Stream
Plugins --> Stream
Project --> Stream
Agent --> Stream
```

**Diagram sources**
- [api.chat.ts:276-846](file://app/routes/api.chat.ts#L276-L846)
- [chat-stream.ts:1-16](file://app/lib/.server/api/chat-stream.ts#L1-L16)

## Detailed Component Analysis

### Request validation and parsing
The route reads the raw JSON body under a byte budget, parses it against the chat request schema, and converts validation failures into structured errors. Provider API keys are discarded before downstream processing.

**Section sources**
- [api.chat.ts:70-78](file://app/routes/api.chat.ts#L70-L78)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)

### Message normalization and legacy support
Messages are narrowed to the SDK message type. Legacy v4 messages are migrated to the current Bolt message shape, preserving reasoning, tool invocations, source URLs, file parts, and data parts.

**Section sources**
- [schemas.ts:281-283](file://app/lib/.server/api/schemas.ts#L281-L283)
- [messageMigration.ts:1-673](file://app/lib/persistence/messageMigration.ts#L1-L673)

### Context optimization pipeline
When enabled, the pipeline generates a summary, selects relevant files, emits context annotations, and builds a canonical context envelope. Token usage from auxiliary calls is accumulated and reported at the end.

**Section sources**
- [api.chat.ts:340-450](file://app/routes/api.chat.ts#L340-L450)
- [api.chat.ts:367-426](file://app/routes/api.chat.ts#L367-L426)

### Tool composition and enablement
Tools are composed from MCP, project, plugin, and agent loop sources. Disabled tools are filtered out. Name collisions are rejected early. Browser-use-cloud tools can be disabled via connector flags.

**Section sources**
- [api.chat.ts:469-515](file://app/routes/api.chat.ts#L469-L515)
- [schemas.ts:183-192](file://app/lib/.server/api/schemas.ts#L183-L192)
- [schemas.ts:192-192](file://app/lib/.server/api/schemas.ts#L192-L192)

### Streaming orchestration
The UI message stream writes a `start` chunk, progress events, tool call events, and usage statistics. Continuation logic merges additional segments when the model hits its output limit. Errors are mapped to safe messages and recorded in the execution journal.

**Section sources**
- [api.chat.ts:276-846](file://app/routes/api.chat.ts#L276-L846)
- [chat-stream.ts:1-16](file://app/lib/.server/api/chat-stream.ts#L1-L16)

### Error mapping and safe messages
Provider errors are classified and converted into safe hints. Sensitive details are excluded from logs and responses. Known tool input errors produce actionable hints.

**Section sources**
- [errors.ts:136-280](file://app/lib/.server/api/errors.ts#L136-L280)
- [errors.ts:390-434](file://app/lib/.server/api/errors.ts#L390-L434)

## Dependency Analysis
The chat route depends on:
- Schema validation and parsing utilities.
- Billing and execution guards.
- MCP service for tool invocation processing.
- Plugin adapters for tool descriptions and implementations.
- Project tool definitions for web search and file operations.
- Agent loop tools for build workflows.
- AI SDK streaming utilities for UI message streams.
- Error mapping utilities for safe client messages.
- Proxy configuration for SSE compatibility.

```mermaid
graph LR
ChatRoute["api.chat.ts"] --> Schemas["schemas.ts"]
ChatRoute --> ChatStream["chat-stream.ts"]
ChatRoute --> Errors["errors.ts"]
ChatRoute --> MCP["MCP Service"]
ChatRoute --> Plugins["Plugin Adapters"]
ChatRoute --> ProjectTools["Project Tools"]
ChatRoute --> AgentLoop["Agent Loop Tools"]
ChatRoute --> AIModule["AI SDK Stream"]
ChatRoute --> Nginx["Nginx SSE Config"]
```

**Diagram sources**
- [api.chat.ts:1-55](file://app/routes/api.chat.ts#L1-L55)
- [api.chat.ts:276-846](file://app/routes/api.chat.ts#L276-L846)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)
- [chat-stream.ts:1-16](file://app/lib/.server/api/chat-stream.ts#L1-L16)
- [errors.ts:390-434](file://app/lib/.server/api/errors.ts#L390-L434)
- [codeart.conf:16-35](file://deploy/nginx/codeart.conf#L16-L35)

**Section sources**
- [api.chat.ts:1-55](file://app/routes/api.chat.ts#L1-L55)
- [schemas.ts:168-228](file://app/lib/.server/api/schemas.ts#L168-L228)
- [chat-stream.ts:1-16](file://app/lib/.server/api/chat-stream.ts#L1-L16)
- [errors.ts:390-434](file://app/lib/.server/api/errors.ts#L390-L434)
- [codeart.conf:16-35](file://deploy/nginx/codeart.conf#L16-L35)

## Performance Considerations
- Input validation occurs before provider calls to avoid unnecessary costs.
- Byte budgets protect against large payloads and runaway attachments.
- Message and part counts are bounded to prevent excessive memory usage.
- LLM step limits cap expensive provider round-trips.
- Context optimization reduces prompt size by summarizing and selecting relevant files.
- Proxy settings disable buffering and extend timeouts for long-running SSE streams.
- Continuation logic avoids unbounded recursion by enforcing maximum response segments.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- **Invalid request**: Check `messages`, `files`, and nested field constraints. Review the first few validation issues returned by the server.
- **Payload too large**: Reduce file contents, inline data URLs, or message sizes.
- **Token limit exceeded**: Shorten the conversation or choose a model with a larger context window.
- **Rate limited**: Respect `Retry-After` and reduce request frequency.
- **Missing API key**: Verify server-side credential configuration; do not send provider keys in the request body.
- **Tool call errors**: Ensure tool arguments match declared schemas and that requested tools are enabled.
- **Network or timeout errors**: Retry non-fatal errors; check connectivity and provider availability.

**Section sources**
- [errors.ts:72-105](file://app/lib/.server/api/errors.ts#L72-L105)
- [errors.ts:136-280](file://app/lib/.server/api/errors.ts#L136-L280)
- [errors.ts:390-434](file://app/lib/.server/api/errors.ts#L390-L434)
- [rate-limit.ts:315-332](file://app/lib/.server/api/rate-limit.ts#L315-L332)

## Conclusion
The `POST /api/chat` endpoint provides a secure, validated, and highly structured streaming interface for chat interactions. It supports rich context optimization, design scheme integration, flexible tool enablement, and robust error handling. Clients should consume the SSE stream incrementally, render progress and tool activity, and display usage statistics upon completion. Proper request sizing, tool configuration, and retry behavior ensure reliable real-time performance across diverse use cases.

[No sources needed since this section summarizes without analyzing specific files]