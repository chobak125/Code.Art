# IPC Communication System

<cite>
**Referenced Files in This Document**
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/preload/index.ts](file://electron/preload/index.ts)
- [electron/main/utils/codex-bridge.ts](file://electron/main/utils/codex-bridge.ts)
- [shared/workspace-continuation-contract.ts](file://shared/workspace-continuation-contract.ts)
- [app/lib/.server/api/errors.ts](file://app/lib/.server/api/errors.ts)
- [app/lib/.server/llm/stream-recovery.ts](file://app/lib/.server/llm/stream-recovery.ts)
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
This document explains the Inter-Process Communication system used by the desktop application. It focuses on three primary IPC channels:
- `codeart:vault` for secure credential and authentication operations
- `codeart:codex` for CLI tool execution, workspace snapshot management, file operations, and event streaming
- `codeart:continuation` for bidirectional workspace synchronization with a remote server

The documentation covers request/response patterns, error handling, event-driven communication, message serialization, data validation, performance optimization, debugging, monitoring, rate limiting, timeout handling, and resource cleanup.

## Project Structure
The IPC implementation spans three main layers:
- Preload layer exposes typed capabilities to the renderer process through `contextBridge`.
- Main process registers privileged IPC handlers and enforces security constraints.
- Utility modules implement CLI bridging, workspace snapshots, continuation contracts, and execution journals.

```mermaid
graph TB
subgraph "Renderer"
UI["Application UI"]
end
subgraph "Preload"
Bridge["contextBridge API<br/>codeartDesktop"]
end
subgraph "Electron Main"
Handlers["IPC Handlers<br/>codeart:vault<br/>codeart:codex<br/>codeart:continuation"]
Security["Trusted Sender Check<br/>Workspace Grant Validation"]
BridgeUtils["Codex Bridge<br/>CLI Execution<br/>Snapshots<br/>Continuation"]
end
subgraph "External"
CodexCLI["Codex CLI Process"]
RemoteServer["Remote CodeArt Server"]
end
UI --> Bridge
Bridge --> |ipcRenderer.invoke| Handlers
Handlers --> Security
Handlers --> BridgeUtils
BridgeUtils --> CodexCLI
BridgeUtils --> RemoteServer
```

**Diagram sources**
- [electron/preload/index.ts:18-90](file://electron/preload/index.ts#L18-L90)
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)
- [electron/main/utils/codex-bridge.ts:772-1122](file://electron/main/utils/codex-bridge.ts#L772-L1122)

**Section sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)

## Core Components
- Vault channel: Securely reads, saves, connects, and disconnects from the remote server while keeping tokens out of renderer state.
- Codex channel: Validates workspace grants, executes the Codex CLI with canonical requests, streams events back to the renderer, supports abort and replay, and manages local snapshots and files.
- Continuation channel: Plans and applies bidirectional sync between local and server workspace manifests, detects conflicts, persists binding metadata, and rolls back partial writes.

Key responsibilities:
- Renderer calls are routed through preload functions that wrap `ipcRenderer.invoke`.
- Main handlers validate trusted sender and workspace directory grant before performing privileged actions.
- Codex bridge serializes canonical requests, spawns child processes, parses JSON output, normalizes events, persists execution journals, and emits progress, chunk, log, error, and completion events.

**Section sources**
- [electron/preload/index.ts:22-90](file://electron/preload/index.ts#L22-L90)
- [electron/main/index.ts:115-176](file://electron/main/index/index.ts#L115-L176)
- [electron/main/index.ts:178-459](file://electron/main/index.ts#L178-L459)
- [electron/main/utils/codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [electron/main/utils/codex-bridge.ts:322-542](file://electron/main/utils/codex-bridge.ts#L322-L542)
- [electron/main/utils/codex-bridge.ts:772-1122](file://electron/main/utils/codex-bridge.ts#L772-L1122)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)

## Architecture Overview
The IPC architecture uses a strict trust boundary:
- Renderer cannot call arbitrary main-process methods.
- Every handler requires a trusted sender check against the main window’s main frame.
- File and Codex operations require an explicit workspace directory granted via dialog or stored configuration.
- Events flow asynchronously from the main process to the renderer using `webContents.send`.

```mermaid
sequenceDiagram
participant Renderer as "Renderer UI"
participant Preload as "Preload Bridge"
participant Main as "Main IPC Handler"
participant Bridge as "Codex Bridge"
participant CLI as "Codex CLI"
participant Server as "Remote Server"
Renderer->>Preload : codeartDesktop.codex.runPrompt(payload)
Preload->>Main : ipcRenderer.invoke("codeart : codex : run", payload)
Main->>Main : requireTrustedDesktopSender()
Main->>Main : getGrantedWorkspaceDir()
Main->>Bridge : spawnCodexExec(...)
Bridge->>CLI : spawn codex exec args
CLI-->>Bridge : stdout/stderr JSON lines
Bridge-->>Main : normalized events
Main-->>Renderer : webContents.send("codeart : codex : event")
Renderer->>Main : ipcRenderer.invoke("codeart : continuation : sync", workspaceId)
Main->>Server : GET /api/runtime/workspace?continuation=1
Server-->>Main : serverSnapshot
Main->>Main : planWorkspaceContinuation(base, local, server)
Main->>Server : POST /api/runtime/workspace (continue-push)
Server-->>Main : pushResult + finalSnapshot
Main->>Bridge : applyLocalWorkspaceContinuation(files, deletePaths)
Main-->>Renderer : appliedCount, conflicts, deletePaths
```

**Diagram sources**
- [electron/preload/index.ts:47-88](file://electron/preload/index.ts#L47-L88)
- [electron/main/index.ts:364-459](file://electron/main/index.ts#L364-L459)
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [electron/main/utils/codex-bridge.ts:772-1122](file://electron/main/utils/codex-bridge.ts#L772-L1122)
- [shared/workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

## Detailed Component Analysis

### Vault Channel
The vault channel provides secure credential and authentication operations:
- Read and save API keys
- Get current authentication status
- Connect to the remote server with email and password
- Disconnect and revoke session token

Security and validation:
- Trusted sender check ensures only the main renderer frame can invoke handlers.
- Server URL normalization enforces HTTPS except for loopback development.
- Tokens are stored in the OS-encrypted vault; renderer state contains only connection status.

Request/response pattern:
- `codeart:vault:get-api-keys` returns key-value pairs.
- `codeart:vault:save-api-keys` accepts a map and returns success boolean.
- `codeart:vault:get-auth` returns server URL and connected flag.
- `codeart:vault:connect` validates input, fetches desktop token, stores it securely, and returns connection result.
- `codeart:vault:disconnect` logs out remotely if configured, clears vault token, and returns success.

Error handling:
- Invalid server URL throws immediately.
- Authentication failure throws with server-provided message when available.
- Network errors during logout are ignored to avoid blocking disconnect.

```mermaid
flowchart TD
Start(["Vault Call"]) --> ValidateSender["requireTrustedDesktopSender()"]
ValidateSender --> Operation{"Operation"}
Operation --> |get-api-keys| ReturnKeys["Return API Keys"]
Operation --> |save-api-keys| SaveKeys["Save Keys to Local Store"]
Operation --> |get-auth| ReturnAuth["Return serverUrl + connected"]
Operation --> |connect| NormalizeUrl["normalizeDesktopServerUrl()"]
NormalizeUrl --> FetchToken["POST /api/auth/desktop-token"]
FetchToken --> TokenOk{"Response OK?"}
TokenOk --> |No| ThrowConnectError["Throw Connection Error"]
TokenOk --> |Yes| SaveToken["saveVaultSecret('desktopToken')"]
SaveToken --> ReturnConnected["Return { connected: true }"]
Operation --> |disconnect| RevokeToken["POST /api/auth/logout if configured"]
RevokeToken --> ClearToken["saveVaultSecret('desktopToken', null)"]
ClearToken --> ReturnDisconnect["Return true"]
```

**Diagram sources**
- [electron/main/index.ts:115-176](file://electron/main/index.ts#L115-L176)
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)

**Section sources**
- [electron/main/index.ts:115-176](file://electron/main/index.ts#L115-L176)
- [electron/preload/index.ts:22-30](file://electron/preload/index.ts#L22-L30)

### Codex Channel
The codex channel integrates with the Codex CLI for execution, workspace inspection, file operations, and event streaming.

Capabilities:
- Status check, login, logout
- Workspace directory selection and retrieval
- Snapshot read
- File read, write, delete
- Run prompt with canonical request support
- Abort active run
- Replay completed or interrupted runs

Serialization and validation:
- Canonical request is serialized into a single argument passed to the CLI.
- Relative paths are validated and resolved safely within the granted workspace directory.
- Secret workspace paths are rejected during continuation operations.

Event-driven communication:
- The main process spawns the CLI process and listens to stdout and stderr.
- JSON lines are parsed and normalized into adapter execution events.
- Progress, thinking, tool start/completion, chunk text, logs, and completion reports are emitted to the renderer via `codeart:codex:event`.

Timeout and resource cleanup:
- Child process execution has optional timeouts.
- Heartbeat timer emits periodic ping events.
- Abort cancels the active process and emits a done event with exit code indicating cancellation.
- Journal persistence uses atomic temp files and queued writes to prevent corruption.

```mermaid
sequenceDiagram
participant Renderer as "Renderer UI"
participant Preload as "Preload Bridge"
participant Main as "Main IPC Handler"
participant Bridge as "Codex Bridge"
participant CLI as "Codex CLI"
Renderer->>Preload : codeartDesktop.codex.runPrompt(payload)
Preload->>Main : invoke("codeart : codex : run", payload)
Main->>Main : requireTrustedDesktopSender()
Main->>Main : getGrantedWorkspaceDir()
Main->>Bridge : spawnCodexExec(requestId, workspaceDir, prompt, canonicalRequest, ...)
Bridge->>CLI : spawn codex exec args
CLI-->>Bridge : stdout JSON lines
Bridge->>Bridge : extractTextFromCodexJsonLine()
Bridge->>Bridge : normalizeAdapterExecutionEvent()
Bridge-->>Main : normalized event
Main-->>Renderer : send("codeart : codex : event", event)
Renderer->>Main : invoke("codeart : codex : abort", requestId)
Main->>Bridge : abortCodexExec(requestId)
Bridge-->>Main : cancel child process
Main-->>Renderer : event done(exitCode=130)
```

**Diagram sources**
- [electron/preload/index.ts:47-88](file://electron/preload/index.ts#L47-L88)
- [electron/main/index.ts:364-459](file://electron/main/index.ts#L364-L459)
- [electron/main/utils/codex-bridge.ts:772-1122](file://electron/main/utils/codex-bridge.ts#L772-L1122)

**Section sources**
- [electron/main/index.ts:178-459](file://electron/main/index.ts#L178-L459)
- [electron/main/utils/codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [electron/main/utils/codex-bridge.ts:322-542](file://electron/main/utils/codex-bridge.ts#L322-L542)
- [electron/main/utils/codex-bridge.ts:772-1122](file://electron/main/utils/codex-bridge.ts#L772-L1122)

### Continuation Channel
The continuation channel implements bidirectional workspace synchronization:
- Reads local manifest and files
- Fetches server snapshot
- Plans changes based on base, local, and server manifests
- Detects conflicts and returns them without side effects
- Pushes local-only changes to server
- Applies server-only changes locally
- Persists binding metadata after convergence

Data model:
- Manifest includes version, completeness flag, and sorted file revisions.
- Conflict classification distinguishes both-modified and delete-modify scenarios.
- Secret path filtering prevents sensitive files from being included in snapshots.

Validation and safety:
- Workspace ID length and format are validated.
- Remote server must be authenticated.
- Safe path resolution prevents traversal outside the granted workspace.
- Atomic file writes and rollback backups protect partial updates.

```mermaid
flowchart TD
Start(["Sync Request"]) --> ValidateId["Validate workspaceId"]
ValidateId --> GetLocal["readLocalWorkspaceContinuationSnapshot()"]
GetLocal --> GetBinding["Load existing binding"]
GetBinding --> FetchServer["GET /api/runtime/workspace?continuation=1"]
FetchServer --> Plan["planWorkspaceContinuation(base, local, server)"]
Plan --> Conflicts{"Conflicts?"}
Conflicts --> |Yes| ReturnConflicts["Return appliedCount=0, conflicts, deletePaths=[]"]
Conflicts --> |No| PushLocal["POST /api/runtime/workspace (continue-push)"]
PushLocal --> PushOk{"Push OK?"}
PushOk --> |No| HandleError["Throw Sync Error"]
PushOk --> ApplyLocal["applyLocalWorkspaceContinuation(files, deletePaths)"]
ApplyLocal --> Converge["Re-plan with finalSnapshot"]
Converge --> Converged{"Converged?"}
Converged --> |No| ThrowInconvergence["Throw Inconvergence Error"]
Converged --> |Yes| SaveBinding["Persist binding metadata"]
SaveBinding --> ReturnSuccess["Return appliedCount, conflicts=[], deletePaths"]
```

**Diagram sources**
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [shared/workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [electron/main/utils/codex-bridge.ts:426-542](file://electron/main/utils/codex-bridge.ts#L426-L542)

**Section sources**
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [electron/main/utils/codex-bridge.ts:426-542](file://electron/main/utils/codex-bridge.ts#L426-L542)

## Dependency Analysis
The IPC system depends on shared contracts and utility modules:
- Workspace continuation contract defines types, normalization, conflict planning, and secret path detection.
- Codex bridge depends on canonical request serialization, permission policy arguments, execution product contract utilities, and workspace continuation utilities.
- Main handlers depend on store, safe-vault, cookie utilities, and Electron APIs.

```mermaid
graph LR
Preload["preload/index.ts"] --> MainIndex["main/index.ts"]
MainIndex --> CodexBridge["utils/codex-bridge.ts"]
MainIndex --> SafeVault["utils/safe-vault.ts"]
MainIndex --> Store["utils/store.ts"]
CodexBridge --> Contract["shared/workspace-continuation-contract.ts"]
CodexBridge --> ExecContract["shared/execution-product-contract.ts"]
CodexBridge --> PermPolicy["shared/codex-permission-policy.ts"]
CodexBridge --> Canonical["shared/canonical-request.ts"]
```

**Diagram sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/utils/codex-bridge.ts:1-27](file://electron/main/utils/codex-bridge.ts#L1-L27)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)

**Section sources**
- [electron/main/utils/codex-bridge.ts:1-27](file://electron/main/utils/codex-bridge.ts#L1-L27)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)

## Performance Considerations
- Snapshot scanning limits file count and total bytes to avoid large payloads.
- Binary detection uses zero-byte presence checks; binary content is base64-encoded.
- Continuation plans operate on revision maps and sorted paths for predictable behavior.
- Codex event parsing buffers lines and splits on newline boundaries to handle streaming chunks.
- Journal writes are queued per target path to serialize concurrent appends.
- Heartbeat timers provide liveness signals without excessive network usage.

Optimization opportunities:
- Consider streaming large files instead of base64 encoding when bandwidth permits.
- Cache workspace manifests for repeated sync operations.
- Debounce rapid file change events before triggering full resync.
- Use incremental diffing for large workspaces to reduce memory pressure.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and diagnostics:
- Unauthorized IPC calls: Ensure the caller originates from the main renderer frame. The trusted sender check rejects other frames.
- Missing workspace grant: Select a project folder through the workspace dialog before running Codex or syncing.
- Authentication failures: Verify server URL is HTTPS or loopback HTTP; check credentials and token storage.
- CLI not installed or logged in: Use status check and browser login flow; verify environment variables for API key fallback.
- Event stream stalls: Monitor heartbeat pings; check child process stderr for CLI errors; inspect journal files for incomplete runs.
- Sync conflicts: Review returned conflict paths; resolve divergent edits before retrying sync.
- Timeout behavior: Child process commands have optional timeouts; long-running tasks should emit progress events.

Monitoring message flow:
- Subscribe to `codeart:codex:event` in the renderer to observe chunk, log, thinking, tool, and completion events.
- Log IPC invocations and responses in the preload bridge for debugging.
- Inspect Electron main logs for unhandled exceptions and rejections.

Rate limiting and timeouts:
- CLI status queries use bounded timeouts for network calls.
- Stream recovery utilities provide configurable retries and timeouts for upstream services.
- API error classes distinguish timeout, aborted, and payload-too-large conditions.

Resource cleanup:
- Abort handler removes active process entry and kills child process tree on Windows.
- Journal persistence uses temporary files and atomic rename to avoid partial writes.
- Vault disconnect attempts remote logout but ignores network errors to ensure clean state.

**Section sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/index.ts:115-176](file://electron/main/index.ts#L115-L176)
- [electron/main/index.ts:178-459](file://electron/main/index.ts#L178-L459)
- [electron/main/utils/codex-bridge.ts:73-133](file://electron/main/utils/codex-bridge.ts#L73-L133)
- [electron/main/utils/codex-bridge.ts:1098-1122](file://electron/main/utils/codex-bridge.ts#L1098-L1122)
- [app/lib/.server/api/errors.ts:83-112](file://app/lib/.server/api/errors.ts#L83-L112)
- [app/lib/.server/llm/stream-recovery.ts:1-61](file://app/lib/.server/llm/stream-recovery.ts#L1-L61)

## Conclusion
The IPC system provides a secure, validated, and observable bridge between the renderer and privileged main-process capabilities. Vault operations keep secrets out of renderer state. Codex integration executes CLI tools with canonical requests, streams structured events, and persists durable journals. Continuation synchronization uses revisioned manifests to detect conflicts and apply safe, atomic changes. Debugging relies on event subscriptions, IPC logging, and journal inspection. Performance is managed through bounded scans, buffered line parsing, and queued writes. Rate limiting and timeouts protect external calls, while cleanup routines ensure resources are released reliably.