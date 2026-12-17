# Communication Patterns & Event System

<cite>
**Referenced Files in This Document**
- [docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
- [runtime-gateway.mjs](file://server/runtime-gateway.mjs)
- [toolActivity.ts](file://app/components/chat/toolActivity.ts)
- [toolActivity.spec.ts](file://app/components/chat/toolActivity.spec.ts)
- [run-journal.ts](file://app/lib/.server/orchestration/run-journal.ts)
- [buffer.ts](file://app/utils/buffer.ts)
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
This document explains Code.Art’s communication patterns and event system with a focus on:
- WebSocket integration for interactive terminals and real-time streams
- Server-Sent Events (SSE) for background events like file changes, port status, and container state
- The runtime gateway that bridges browser clients to Dockerized workspaces
- Message passing between components and event broadcasting mechanisms
- Tool activity tracking and background task coordination
- Connection management, reconnection strategies, and performance optimizations for real-time features

## Project Structure
The runtime communication spans two main layers:
- Client-side runtime client that manages SSE connections, WebSocket PTY sessions, and HTTP-based FS/exec operations
- Server-side runtime gateway that authenticates requests, proxies preview traffic, and attaches terminal WebSockets to Docker containers

```mermaid
graph TB
subgraph "Browser"
C["DockerWorkspaceClient<br/>SSE + WebSocket + Fetch"]
end
subgraph "Server"
G["Runtime Gateway<br/>WS Upgrade + Preview Proxy"]
D["Docker Container<br/>PTY / Shell"]
end
C --> |/api/runtime/events (SSE)| G
C --> |/ws/runtime/terminal (WebSocket)| G
C --> |/api/runtime/fs, exec (HTTP)| G
G --> |exec docker exec| D
G --> |proxy preview| D
```

**Diagram sources**
- [docker-workspace-client.ts:203-277](file://app/lib/runtime/docker-workspace-client.ts#L203-L277)
- [docker-workspace-client.ts:358-580](file://app/lib/runtime/docker-workspace-client.ts#L358-L580)
- [runtime-gateway.mjs:798-922](file://server/runtime-gateway.mjs#L798-L922)

**Section sources**
- [docker-workspace-client.ts:1-120](file://app/lib/runtime/docker-workspace-client.ts#L1-L120)
- [runtime-gateway.mjs:1-120](file://server/runtime-gateway.mjs#L1-L120)

## Core Components
- DockerWorkspaceClient: Manages workspace lifecycle, SSE event stream, filesystem operations, one-shot exec, and interactive PTY over WebSocket. It exposes an event emitter for ports, server-ready, and fs-watch events.
- Runtime Gateway: Handles WebSocket upgrades for terminal PTY, resolves owners via session or audit headers, proxies preview traffic to container host ports, and ensures loopback bridging when needed.
- Tool Activity Tracking: Translates tool execution states into UI-friendly display states and error messages.
- Execution Run Journal: Serializes append/finish operations for run snapshots and persists them.
- Buffer Utilities: Batches rapid events to reduce processing overhead.

**Section sources**
- [docker-workspace-client.ts:98-120](file://app/lib/runtime/docker-workspace-client.ts#L98-L120)
- [runtime-gateway.mjs:798-922](file://server/runtime-gateway.mjs#L798-L922)
- [toolActivity.ts:19-46](file://app/components/chat/toolActivity.ts#L19-L46)
- [run-journal.ts:126-168](file://app/lib/.server/orchestration/run-journal.ts#L126-L168)
- [buffer.ts:1-29](file://app/utils/buffer.ts#L1-L29)

## Architecture Overview
The runtime architecture uses a hybrid of SSE and WebSocket:
- SSE for long-lived, unidirectional events from server to client (filesystem changes, port open/close, container status).
- WebSocket for bidirectional, low-latency terminal I/O and resize control.
- HTTP streaming for one-shot command execution output.

```mermaid
sequenceDiagram
participant UI as "UI Layer"
participant Client as "DockerWorkspaceClient"
participant SSE as "SSE /api/runtime/events"
participant WS as "WebSocket /ws/runtime/terminal"
participant GW as "Runtime Gateway"
participant DC as "Docker Container"
UI->>Client : initialize()
Client->>GW : POST /api/runtime/workspace (ensure)
Client->>SSE : Connect with workspaceId
SSE-->>Client : ready, ports, openPorts
Client->>Client : syncOpenPorts(), emit 'port'/'server-ready'
UI->>Client : spawn(terminal)
Client->>WS : Connect /ws/runtime/terminal?workspaceId&cols&rows
WS->>GW : upgrade
GW->>DC : docker exec sh -c shellEntry
DC-->>GW : stdout/stderr
GW-->>WS : raw terminal data
WS-->>Client : ReadableStream chunks
Note over Client,GW : Reconnect strategy on close with backoff
```

**Diagram sources**
- [docker-workspace-client.ts:116-170](file://app/lib/runtime/docker-workspace-client.ts#L116-L170)
- [docker-workspace-client.ts:203-277](file://app/lib/runtime/docker-workspace-client.ts#L203-L277)
- [docker-workspace-client.ts:358-580](file://app/lib/runtime/docker-workspace-client.ts#L358-L580)
- [runtime-gateway.mjs:627-796](file://server/runtime-gateway.mjs#L627-L796)
- [runtime-gateway.mjs:798-922](file://server/runtime-gateway.mjs#L798-L922)

## Detailed Component Analysis

### DockerWorkspaceClient: SSE, WebSocket PTY, and HTTP Streams
Responsibilities:
- Ensure workspace/container readiness and update runtime status store
- Maintain SSE connection for events (ready, port open/close, fs-change, container-status)
- Provide filesystem API over HTTP JSON
- Execute one-shot commands via HTTP streaming
- Spawn interactive PTY via WebSocket with reconnect logic and resize support

Key behaviors:
- SSE parsing dispatches to port events, fs-watch events, and status updates
- Interactive PTY builds WebSocket URL based on base URL or window location, handles pending input, and emits exit code on close
- One-shot exec reads line-delimited JSON events (stdout, stderr, exit) and enqueues to ReadableStream

```mermaid
flowchart TD
Start(["initialize"]) --> Ensure["POST /api/runtime/workspace ensure"]
Ensure --> SSE["Connect SSE /api/runtime/events"]
SSE --> Parse["Parse JSON events"]
Parse --> Ports{"type === 'ready'?"}
Ports --> |Yes| SyncPorts["syncOpenPorts()"]
Ports --> |No| FsChange{"type === 'fs-change'?"}
FsChange --> |Yes| EmitFS["emit('fs-watch', event)"]
FsChange --> |No| Status{"type === 'container-status'?"}
Status --> |Yes| UpdateStatus["update runtimeStatusStore.state"]
Status --> |No| Ignore["ignore"]
```

**Diagram sources**
- [docker-workspace-client.ts:116-170](file://app/lib/runtime/docker-workspace-client.ts#L116-L170)
- [docker-workspace-client.ts:203-277](file://app/lib/runtime/docker-workspace-client.ts#L203-L277)

**Section sources**
- [docker-workspace-client.ts:116-170](file://app/lib/runtime/docker-workspace-client.ts#L116-L170)
- [docker-workspace-client.ts:203-277](file://app/lib/runtime/docker-workspace-client.ts#L203-L277)
- [docker-workspace-client.ts:279-356](file://app/lib/runtime/docker-workspace-client.ts#L279-L356)
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)

### Runtime Gateway: WebSocket Upgrade, Owner Resolution, and Preview Proxy
Responsibilities:
- Authenticate owner via session cookie or audit headers
- Handle WebSocket upgrade for terminal PTY at /ws/runtime/terminal
- Proxy preview routes to container host ports with optional loopback bridge
- Rewrite HTML/CSS/JS for preview base path and inject inspector/error bridge scripts

Key behaviors:
- resolveGatewayOwner checks DB session token hash or audit header; returns ownerKey or null
- attachPtyWebSocket spawns docker exec, pipes stdin/stdout, supports resize control sequences
- handlePreviewHttpRequest rewrites content and forwards to upstream dev server; retries once with loopback bridge on connection errors

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant GW as "Runtime Gateway"
participant Docker as "Docker Exec"
Browser->>GW : Upgrade /ws/runtime/terminal?workspaceId&cols&rows
GW->>GW : resolveGatewayOwner(req)
alt owner found
GW->>Docker : docker inspect/start if needed
GW->>Docker : docker exec sh -c shellEntry
Docker-->>GW : stdout/stderr
GW-->>Browser : WS frames
else no owner
GW-->>Browser : 401 Unauthorized
end
```

**Diagram sources**
- [runtime-gateway.mjs:168-224](file://server/runtime-gateway.mjs#L168-L224)
- [runtime-gateway.mjs:627-796](file://server/runtime-gateway.mjs#L627-L796)
- [runtime-gateway.mjs:798-922](file://server/runtime-gateway.mjs#L798-L922)

**Section sources**
- [runtime-gateway.mjs:168-224](file://server/runtime-gateway.mjs#L168-L224)
- [runtime-gateway.mjs:627-796](file://server/runtime-gateway.mjs#L627-L796)
- [runtime-gateway.mjs:798-922](file://server/runtime-gateway.mjs#L798-L922)

### Tool Activity Tracking and Background Task Coordination
Tool activity tracking converts tool execution outputs into user-facing states and errors:
- Detects application-level errors even when SDK reports output-available
- Distinguishes running servers vs completed commands
- Recognizes failed exits without explicit isError fields
- Surfaces blocked tasks with concrete reasons

Background task coordination is handled by the Execution Run Journal:
- Serializes append/finish operations to avoid concurrent writes
- Persists snapshots keyed by owner and run ID
- Emits completion events with terminal status derived from report

```mermaid
flowchart TD
A["Tool Output Part"] --> B["getToolDisplayState(part)"]
B --> C{"isError or exited non-zero?"}
C --> |Yes| E["output-error + reason"]
C --> |No| D{"status === 'running'?"}
D --> |Yes| F["process-running"]
D --> |No| G["output-available"]
```

**Diagram sources**
- [toolActivity.ts:19-46](file://app/components/chat/toolActivity.ts#L19-L46)
- [toolActivity.spec.ts:1-41](file://app/components/chat/toolActivity.spec.ts#L1-L41)

**Section sources**
- [toolActivity.ts:19-46](file://app/components/chat/toolActivity.ts#L19-L46)
- [toolActivity.spec.ts:1-41](file://app/components/chat/toolActivity.spec.ts#L1-L41)
- [run-journal.ts:126-168](file://app/lib/.server/orchestration/run-journal.ts#L126-L168)

### Connection Management and Reconnection Strategy
Terminal WebSocket reconnection:
- On close with non-1000 code, attempts up to 3 reconnects with exponential backoff (800ms * attempt)
- Maintains pending input queue and flushes on open
- Supports workspace rebinding to new workspaceId without losing consumer intent
- Cancels timers and cleans up active sockets on kill or cancel

```mermaid
flowchart TD
Open(["WS onopen"]) --> Idle["Idle"]
Idle --> Close{"onclose(code)"}
Close --> |code == 1000| Done(["Exit resolved"])
Close --> |code != 1000 && attempts < 3| Wait["setTimeout(800*attempts)"]
Wait --> Reconnect["connectSocket(workspaceId)"]
Reconnect --> Open
Close --> |attempts >= 3| Done
```

**Diagram sources**
- [docker-workspace-client.ts:426-537](file://app/lib/runtime/docker-workspace-client.ts#L426-L537)

**Section sources**
- [docker-workspace-client.ts:377-580](file://app/lib/runtime/docker-workspace-client.ts#L377-L580)

### Performance Optimization for Real-Time Features
- Event batching utility buffers rapid events and processes them in order, awaiting previous batch completion before scheduling next tick
- Terminal output uses ReadableStream to avoid blocking UI thread
- SSE events are parsed and dispatched efficiently; malformed events are ignored to prevent stalls
- Preview proxy limits rewrite buffer size to avoid memory spikes

```mermaid
flowchart TD
In(["Event callback"]) --> Push["Push args to events[]"]
Push --> Schedule{"timeoutId set?"}
Schedule --> |No| Tick["scheduleBufferTick()"]
Schedule --> |Yes| End(["Return"])
Tick --> Wait["setTimeout(timeInMs)"]
Wait --> AwaitPrev["await processing"]
AwaitPrev --> Batch["if events.length > 0 then cb(events)"]
Batch --> Clear["events = []"]
Clear --> End
```

**Diagram sources**
- [buffer.ts:1-29](file://app/utils/buffer.ts#L1-L29)

**Section sources**
- [buffer.ts:1-29](file://app/utils/buffer.ts#L1-L29)

## Dependency Analysis
- DockerWorkspaceClient depends on:
  - Auth utilities for base URL and client headers
  - nanostores atom for runtime status
  - Native WebSocket and EventSource APIs
  - HTTP fetch for FS and exec endpoints
- Runtime Gateway depends on:
  - Node ws WebSocketServer
  - child_process for docker commands
  - crypto for session hashing
  - http/net for preview proxying
- Tool activity functions depend on part shape contracts from orchestrator outputs
- Execution Run Journal depends on snapshot persistence and environment context

```mermaid
graph LR
Client["DockerWorkspaceClient"] --> SSE["SSE Events"]
Client --> WS["WebSocket PTY"]
Client --> HTTP["HTTP FS/Exec"]
GW["Runtime Gateway"] --> Docker["Docker Exec"]
GW --> Proxy["Preview Proxy"]
Tool["ToolActivity"] --> UI["UI State"]
Journal["ExecutionRunJournal"] --> Persist["Persistence"]
```

**Diagram sources**
- [docker-workspace-client.ts:1-120](file://app/lib/runtime/docker-workspace-client.ts#L1-L120)
- [runtime-gateway.mjs:1-120](file://server/runtime-gateway.mjs#L1-L120)
- [toolActivity.ts:19-46](file://app/components/chat/toolActivity.ts#L19-L46)
- [run-journal.ts:126-168](file://app/lib/.server/orchestration/run-journal.ts#L126-L168)

**Section sources**
- [docker-workspace-client.ts:1-120](file://app/lib/runtime/docker-workspace-client.ts#L1-L120)
- [runtime-gateway.mjs:1-120](file://server/runtime-gateway.mjs#L1-L120)

## Performance Considerations
- Use ReadableStream for terminal and exec output to keep UI responsive
- Batch high-frequency events with bufferWatchEvents to reduce processing overhead
- Limit preview content rewriting to a maximum byte threshold to avoid large memory usage
- Reconnect with bounded attempts and exponential backoff to prevent thundering herds
- Serialize journal operations to avoid concurrent writes and ensure consistent snapshots

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- WebSocket terminal shows connection errors:
  - Verify owner resolution and session validity
  - Check container running state and docker exec availability
  - Inspect reconnect attempts and backoff behavior
- Preview not loading:
  - Confirm hostPort mapping and upstream dev server binding
  - Ensure loopback bridge setup on connection errors
  - Validate rewritten base paths and injected inspector scripts
- File watch events missing:
  - Ensure SSE connection is established and workspaceId matches
  - Check fs-change payload and path normalization
- Tool output shows unexpected error state:
  - Review getToolDisplayState logic for isError, exitCode, and blocked flags
  - Validate tool part structure against expected contract

**Section sources**
- [docker-workspace-client.ts:203-277](file://app/lib/runtime/docker-workspace-client.ts#L203-L277)
- [docker-workspace-client.ts:426-537](file://app/lib/runtime/docker-workspace-client.ts#L426-L537)
- [runtime-gateway.mjs:627-796](file://server/runtime-gateway.mjs#L627-L796)
- [runtime-gateway.mjs:798-922](file://server/runtime-gateway.mjs#L798-L922)
- [toolActivity.ts:19-46](file://app/components/chat/toolActivity.ts#L19-L46)
- [toolActivity.spec.ts:1-41](file://app/components/chat/toolActivity.spec.ts#L1-L41)

## Conclusion
Code.Art’s communication layer combines SSE for reliable event delivery, WebSocket for interactive terminal I/O, and HTTP streaming for command execution. The runtime gateway centralizes authentication, preview proxying, and container orchestration, while the client abstracts these details behind a clean WorkspaceRuntime interface. Robust reconnection, event batching, and serialized journaling contribute to resilient, performant real-time experiences.

[No sources needed since this section summarizes without analyzing specific files]