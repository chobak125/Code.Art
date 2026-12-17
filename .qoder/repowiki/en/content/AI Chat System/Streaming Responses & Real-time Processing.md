# Streaming Responses & Real-time Processing

<cite>
**Referenced Files in This Document**
- [api.chat.ts](file://app/routes/api.chat.ts)
- [stream-text.ts](file://app/lib/.server/llm/stream-text.ts)
- [agent-stream.ts](file://app/lib/.server/llm/agent-stream.ts)
- [chat-stream.ts](file://app/lib/.server/api/chat-stream.ts)
- [BuildStageIndicator.tsx](file://app/components/chat/BuildStageIndicator.tsx)
- [api.enhancer.ts](file://app/routes/api.enhancer.ts)
- [rate-limiter.ts](file://app/lib/.server/security/rate-limiter.ts)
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
This document explains the streaming response system used to deliver real-time model responses, tool activity, and progress updates. It covers the chunk-based streaming protocol, agent-stream processing, error handling, progress tracking, token usage reporting, rate limiting, and UI indicators such as BuildStageIndicator. It also provides guidance for implementing custom stream handlers, managing connection timeouts, handling partial responses, and optimizing performance and memory for long streams.

## Project Structure
The streaming pipeline spans server routes, LLM orchestration, agent utilities, and UI components:
- Server route orchestrates chat requests, builds context, invokes streaming, merges UI messages, and returns an SSE response.
- LLM layer prepares prompts, selects models, enforces token limits, and wraps the SDK stream with agent-specific behavior (deadlines, recovery).
- Agent utilities provide tool-call recovery, per-attempt deadlines, and retry logic.
- Chat stream wrapper ensures continuation tool calls remain in the same assistant message.
- UI indicator renders build stage progress.
- Enhancer route demonstrates a raw text-event-stream conversion and rate-limit marker injection.
- Rate limiter defines sliding-window rules and helpers.

```mermaid
graph TB
Client["Client"] --> Route["Chat Route<br/>api.chat.ts"]
Route --> StreamText["LLM Stream Builder<br/>stream-text.ts"]
StreamText --> AgentStream["Agent Utilities<br/>agent-stream.ts"]
StreamText --> SDK["AI SDK streamText"]
Route --> ChatStream["UI Message Stream Wrapper<br/>chat-stream.ts"]
Route --> SSE["SSE Response<br/>createUIMessageStreamResponse"]
Route --> Progress["Progress & Usage Events"]
Client <-- SSE
Client <-- Progress
```

**Diagram sources**
- [api.chat.ts:1-870](file://app/routes/api.chat.ts#L1-L870)
- [stream-text.ts:1-509](file://app/lib/.server/llm/stream-text.ts#L1-L509)
- [agent-stream.ts:1-430](file://app/lib/.server/llm/agent-stream.ts#L1-L430)
- [chat-stream.ts:1-17](file://app/lib/.server/api/chat-stream.ts#L1-L17)

**Section sources**
- [api.chat.ts:1-870](file://app/routes/api.chat.ts#L1-L870)
- [stream-text.ts:1-509](file://app/lib/.server/llm/stream-text.ts#L1-L509)
- [agent-stream.ts:1-430](file://app/lib/.server/llm/agent-stream.ts#L1-L430)
- [chat-stream.ts:1-17](file://app/lib/.server/api/chat-stream.ts#L1-L17)

## Core Components
- Chat route: validates input, sets up execution journal, prepares context, invokes streaming, merges UI message stream, emits progress and usage events, and returns an SSE response.
- Stream builder: constructs system prompt, resolves model/provider, applies token limits, injects canonical events, and forwards options to the AI SDK.
- Agent utilities: wrap model streams with deadlines and tool-call recovery; handle retries and safe error propagation.
- Chat stream wrapper: continues approved tool calls within the same assistant message and SDK stream state.
- BuildStageIndicator: displays build phase, label, detail, and auto-healing attempt counters.
- Enhancer route: converts SDK stream chunks into a text/event-stream response and injects a rate-limit marker when needed.
- Rate limiter: sliding-window implementation with configurable rules and client key resolution.

Key responsibilities:
- Chunk-based protocol: text-delta, reasoning deltas, tool-call/tool-result/tool-error, finish, and error parts flow through onChunk and are mapped to UI message chunks and canonical events.
- Progress tracking: data-progress annotations emit labels like summary, context, thinking, tool, and response with status transitions.
- Token usage: cumulative usage is aggregated across steps and emitted via data-usage at end or after length continuation.
- Error handling: safe error mapping, provider diagnostics logging, and recovery for timeout/network errors.
- Timeouts: per-attempt idle and total deadlines, plus request-level abort signals.
- Rate limiting: sliding window rules and optional rate-limit markers in event streams.

**Section sources**
- [api.chat.ts:236-870](file://app/routes/api.chat.ts#L236-L870)
- [stream-text.ts:79-509](file://app/lib/.server/llm/stream-text.ts#L79-L509)
- [agent-stream.ts:13-430](file://app/lib/.server/llm/agent-stream.ts#L13-L430)
- [chat-stream.ts:1-17](file://app/lib/.server/api/chat-stream.ts#L1-L17)
- [BuildStageIndicator.tsx:1-40](file://app/components/chat/BuildStageIndicator.tsx#L1-L40)
- [api.enhancer.ts:178-220](file://app/routes/api.enhancer.ts#L178-L220)
- [rate-limiter.ts:1-100](file://app/lib/.server/security/rate-limiter.ts#L1-L100)

## Architecture Overview
The streaming architecture composes several layers:
- Request entrypoint validates and normalizes input, initializes billing guard and execution journal.
- Context preparation may generate summaries and select files, emitting progress and context annotations.
- The LLM stream builder constructs prompts, resolves models, and calls the AI SDK with wrapped model behavior.
- Agent utilities enforce deadlines and recover tool calls if missing or truncated.
- The chat stream wrapper ensures tool call continuity within one assistant message.
- The route merges UI message chunks, emits progress and usage events, and returns an SSE response.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Chat Route<br/>api.chat.ts"
participant S as "Stream Builder<br/>stream-text.ts"
participant A as "Agent Utils<br/>agent-stream.ts"
participant M as "Model Provider"
participant U as "UI Stream<br/>chat-stream.ts"
C->>R : POST /api/chat
R->>R : Validate body, prepare guard, journal
R->>R : Prepare context, emit progress
R->>S : streamText(options)
S->>A : Wrap model with deadlines/recovery
A->>M : doStream(...)
M-->>A : stream(text-delta, tool-call, finish, error)
A-->>S : forwarded stream
S->>S : onChunk -> canonical events
S-->>R : result.stream
R->>U : createChatUIMessageStream + merge
U-->>C : SSE chunks (data-* events)
R-->>C : SSE response with keep-alive
```

**Diagram sources**
- [api.chat.ts:236-870](file://app/routes/api.chat.ts#L236-L870)
- [stream-text.ts:79-509](file://app/lib/.server/llm/stream-text.ts#L79-L509)
- [agent-stream.ts:265-430](file://app/lib/.server/llm/agent-stream.ts#L265-L430)
- [chat-stream.ts:1-17](file://app/lib/.server/api/chat-stream.ts#L1-L17)

## Detailed Component Analysis

### Chat Route Streaming Orchestration
Responsibilities:
- Validates request body under byte budget and schema.
- Initializes execution journal and billing guard.
- Prepares context (summary, file selection), emits progress and context annotations.
- Builds tools, plugins, and agent loop configuration.
- Invokes streamText, merges UI message stream, and writes progress and usage events.
- Returns SSE response with keep-alive and run ID header.

Key behaviors:
- Single consumer pattern: onChunk observes all chunks without parallel fullStream iteration to avoid starvation.
- Continuation segments: when finishReason is length, appends assistant content and user continue prompt, then merges next segment’s stream.
- Error mapping: uses safe stream error mapper; distinguishes recovering agent vs normal errors.
- Usage aggregation: accumulates tokens across steps and emits data-usage at end or after continuation.

```mermaid
flowchart TD
Start(["Request Received"]) --> Validate["Validate Body & Schema"]
Validate --> Init["Init Journal & Guard"]
Init --> Context["Prepare Summary & Files"]
Context --> Tools["Build Tools & Plugins"]
Tools --> StreamCall["Invoke streamText"]
StreamCall --> Merge["Merge UI Message Stream"]
Merge --> Progress["Emit Progress & Tool Events"]
Progress --> EndCheck{"finishReason?"}
EndCheck --> |length| Continue["Append Content + Continue Prompt"]
Continue --> StreamCall
EndCheck --> |error| MapErr["Map Safe Error"]
EndCheck --> |complete| Usage["Emit Usage & Complete"]
Usage --> SSE["Return SSE Response"]
MapErr --> SSE
```

**Diagram sources**
- [api.chat.ts:236-870](file://app/routes/api.chat.ts#L236-L870)

**Section sources**
- [api.chat.ts:236-870](file://app/routes/api.chat.ts#L236-L870)

### Stream Text Builder
Responsibilities:
- Resolves model/provider, computes dynamic token limits, and sanitizes messages.
- Builds system prompt from library and mode-specific directives.
- Injects unified context envelope and locked-file constraints.
- Wraps model with deadlines and optional tool-call recovery.
- Emits canonical events for thinking, tool lifecycle, and text deltas.
- Forwards onChunk to caller for additional observation.

Key behaviors:
- Reasoning model detection adjusts parameters and logs first-token timing.
- Filters unsupported options for reasoning models.
- Honors explicit streamRetries and onError for recovery paths.

```mermaid
classDiagram
class StreamText {
+resolveModel()
+buildSystemPrompt()
+wrapModel()
+onChunk()
+forwardOptions()
}
class AgentUtils {
+withAgentStreamDeadlines()
+withAgentToolCallRecovery()
}
StreamText --> AgentUtils : "wraps model"
```

**Diagram sources**
- [stream-text.ts:79-509](file://app/lib/.server/llm/stream-text.ts#L79-L509)
- [agent-stream.ts:13-430](file://app/lib/.server/llm/agent-stream.ts#L13-L430)

**Section sources**
- [stream-text.ts:79-509](file://app/lib/.server/llm/stream-text.ts#L79-L509)

### Agent Stream Utilities
Responsibilities:
- Enforce per-attempt idle and total deadlines using AbortController and timers.
- Recover missing or truncated tool calls by parsing JSON text and injecting synthetic tool-call parts.
- Provide retry callback integration for provider-side failures.

Key behaviors:
- Idle timer resets on meaningful chunks (text-delta, reasoning-delta, tool-input-delta, tool-call).
- Finish part closes stream safely and cancels underlying reader.
- Recovery attempts limited by constants; truncated responses receive corrective guidance.

```mermaid
flowchart TD
Enter(["doStream(params)"]) --> Deadlines["Create AbortController & Timers"]
Deadlines --> CallModel["Call normalized.doStream"]
CallModel --> ReadLoop["Read stream chunks"]
ReadLoop --> Meaningful{"Meaningful chunk?"}
Meaningful --> |Yes| ResetIdle["Reset idle timer"]
Meaningful --> |No| KeepIdle["Keep idle timer"]
ResetIdle --> Emit["Enqueue chunk"]
KeepIdle --> Emit
Emit --> Finish{"value.type === 'finish'?"}
Finish --> |Yes| Close["Close controller & cancel reader"]
Finish --> |No| ReadLoop
ReadLoop --> Timeout{"Abort signal?"}
Timeout --> |Yes| Error["Enqueue error & close"]
Timeout --> |No| ReadLoop
```

**Diagram sources**
- [agent-stream.ts:265-430](file://app/lib/.server/llm/agent-stream.ts#L265-L430)

**Section sources**
- [agent-stream.ts:13-430](file://app/lib/.server/llm/agent-stream.ts#L13-L430)

### Chat Stream Wrapper
Responsibilities:
- Ensures continuation tool calls remain within the same assistant message and SDK stream state.
- Writes start event with existing or generated messageId.

Usage:
- Called by the chat route to wrap execute and preserve message continuity across segments.

**Section sources**
- [chat-stream.ts:1-17](file://app/lib/.server/api/chat-stream.ts#L1-L17)

### Build Stage Indicator
Responsibilities:
- Renders current build phase, label, detail, and auto-healing attempt counter.
- Shows different icons for ready, auto-healing, and in-progress states.

Integration:
- Subscribes to build stage store and conditionally renders based on phase and label presence.

**Section sources**
- [BuildStageIndicator.tsx:1-40](file://app/components/chat/BuildStageIndicator.tsx#L1-L40)

### Enhancer Text Event Stream
Responsibilities:
- Converts SDK stream chunks into a text/event-stream response.
- Injects a rate-limit marker when encountering rate-limit errors and closes the stream.

Behavior:
- Reads fullStream, encodes text-delta values, handles error type, and manages cancellation.

**Section sources**
- [api.enhancer.ts:178-220](file://app/routes/api.enhancer.ts#L178-L220)

### Rate Limiter
Responsibilities:
- Sliding-window rate limiter with configurable windows and max requests.
- Provides client key resolution from headers or fallback.

Usage:
- Used by authentication and billing endpoints; can be extended for streaming endpoints if needed.

**Section sources**
- [rate-limiter.ts:1-100](file://app/lib/.server/security/rate-limiter.ts#L1-L100)

## Dependency Analysis
High-level dependencies:
- api.chat.ts depends on stream-text.ts, agent-stream.ts, chat-stream.ts, and security utilities.
- stream-text.ts depends on agent-stream.ts and AI SDK streamText.
- agent-stream.ts depends on AI SDK types and utilities.
- BuildStageIndicator.tsx depends on build stage store.
- api.enhancer.ts depends on AI SDK fullStream and rate-limit detection.
- rate-limiter.ts is independent and reusable.

```mermaid
graph LR
API["api.chat.ts"] --> ST["stream-text.ts"]
ST --> AS["agent-stream.ts"]
API --> CS["chat-stream.ts"]
API --> RL["rate-limiter.ts"]
ENH["api.enhancer.ts"] --> AS
UI["BuildStageIndicator.tsx"] --> STORE["buildStageStore"]
```

**Diagram sources**
- [api.chat.ts:1-870](file://app/routes/api.chat.ts#L1-L870)
- [stream-text.ts:1-509](file://app/lib/.server/llm/stream-text.ts#L1-L509)
- [agent-stream.ts:1-430](file://app/lib/.server/llm/agent-stream.ts#L1-L430)
- [chat-stream.ts:1-17](file://app/lib/.server/api/chat-stream.ts#L1-L17)
- [api.enhancer.ts:178-220](file://app/routes/api.enhancer.ts#L178-L220)
- [BuildStageIndicator.tsx:1-40](file://app/components/chat/BuildStageIndicator.tsx#L1-L40)
- [rate-limiter.ts:1-100](file://app/lib/.server/security/rate-limiter.ts#L1-L100)

**Section sources**
- [api.chat.ts:1-870](file://app/routes/api.chat.ts#L1-L870)
- [stream-text.ts:1-509](file://app/lib/.server/llm/stream-text.ts#L1-L509)
- [agent-stream.ts:1-430](file://app/lib/.server/llm/agent-stream.ts#L1-L430)
- [chat-stream.ts:1-17](file://app/lib/.server/api/chat-stream.ts#L1-L17)
- [api.enhancer.ts:178-220](file://app/routes/api.enhancer.ts#L178-L220)
- [BuildStageIndicator.tsx:1-40](file://app/components/chat/BuildStageIndicator.tsx#L1-L40)
- [rate-limiter.ts:1-100](file://app/lib/.server/security/rate-limiter.ts#L1-L100)

## Performance Considerations
- First-token timing: log first meaningful chunk duration to measure TTFT per provider/model.
- Token limit selection: use model-specific completion limits and provider defaults; warn if exceeding allowed maximum.
- Single consumer pattern: observe chunks via onChunk instead of parallel fullStream reads to prevent starvation.
- Memory management: cancel readers promptly on finish or error; release locks and timers to avoid leaks.
- Keep-alive: configure SSE keep-alive interval to maintain long connections.
- Rate limiting: apply sliding-window rules and consider injecting rate-limit markers for clients to adapt.
- Context optimization: summarize and select relevant files to reduce prompt size and improve throughput.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- No progress updates: ensure onChunk is wired and not bypassed; verify writer.merge is called and progress events are emitted.
- Stalled stream: check idle and attempt timeouts; confirm meaningful chunks reset idle timers.
- Missing tool calls: enable tool-call recovery and verify JSON extraction; review retry guidance and attempt limits.
- Provider errors: inspect safe error mapping and canonical event logging; distinguish recoverable vs non-recoverable errors.
- Rate limiting: detect rate-limit errors and send marker; implement client-side backoff and retry-after handling.
- Partial responses: handle finishReason length by appending content and continuing; track segment count to avoid infinite loops.
- Connection timeouts: propagate abort signals from request; ensure cleanup of timers and readers on abort.

**Section sources**
- [api.chat.ts:236-870](file://app/routes/api.chat.ts#L236-L870)
- [stream-text.ts:417-492](file://app/lib/.server/llm/stream-text.ts#L417-L492)
- [agent-stream.ts:265-430](file://app/lib/.server/llm/agent-stream.ts#L265-L430)
- [api.enhancer.ts:178-220](file://app/routes/api.enhancer.ts#L178-L220)

## Conclusion
The streaming system combines robust server orchestration, model wrapping for reliability, and clear UI feedback. By adhering to single-consumer patterns, enforcing deadlines, recovering tool calls, and emitting structured progress and usage events, it delivers responsive real-time interactions while maintaining safety and performance. Extending with custom stream handlers, proper timeout management, and rate limiting ensures resilience under varying network and provider conditions.

[No sources needed since this section summarizes without analyzing specific files]