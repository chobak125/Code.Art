# IPC Channels and Communication Patterns

<cite>
**Referenced Files in This Document**
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/preload/index.ts](file://electron/preload/index.ts)
- [electron/main/utils/codex-bridge.ts](file://electron/main/utils/codex-bridge.ts)
- [shared/workspace-continuation-contract.ts](file://shared/workspace-continuation-contract.ts)
- [app/components/desktop/DesktopAccountModal.tsx](file://app/components/desktop/DesktopAccountModal.tsx)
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
This document explains the desktop IPC channels used by CodeArt to communicate between the Electron main process, the preload bridge, and the renderer process. It covers:

- Vault operations for API keys and desktop authentication.
- Codex CLI operations for status, login, logout, workspace access, file operations, execution, abort, and replay.
- Workspace continuation synchronization with the server.
- The request/response pattern using `ipcMain.handle()` and `ipcRenderer.invoke()`.
- Event-driven communication through `win.webContents.send('codeart:codex:event', ...)`.
- Security validation via `requireTrustedDesktopSender`.
- Message serialization, error handling, and timeout behavior.
- Examples of calling these channels from the renderer process and handling responses and errors.

## Project Structure
The IPC surface is defined in three layers:

- Main process: registers privileged handlers and performs secure filesystem, network, and child-process operations.
- Preload bridge: exposes a typed `codeartDesktop` API to the renderer without granting direct `ipcRenderer` access.
- Renderer: calls `window.codeartDesktop.*` methods and listens for event channels.

```mermaid
graph TB
Renderer["Renderer Process<br/>React UI"] --> Preload["Preload Bridge<br/>contextBridge codeartDesktop"]
Preload --> Main["Electron Main Process<br/>ipcMain handlers"]
Main --> Vault["OS Encrypted Vault<br/>API keys and tokens"]
Main --> Store["App Store<br/>workspaceDir, serverUrl, binding"]
Main --> FS["Local Filesystem<br/>Workspace files"]
Main --> Codex["Codex CLI Child Process"]
Main --> Server["Remote CodeArt Server<br/>HTTPS or loopback HTTP"]
Main --> Events["Event Channel<br/>codeart:codex:event"]
Events --> Renderer
```

**Diagram sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)
- [electron/preload/index.ts:18-100](file://electron/preload/index.ts#L18-L100)

**Section sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

## Core Components
- Vault channel group:
  - `codeart:vault:get-api-keys`
  - `codeart:vault:save-api-keys`
  - `codeart:vault:get-auth`
  - `codeart:vault:connect`
  - `codeart:vault:disconnect`
- Codex channel group:
  - `codeart:codex:status`
  - `codeart:codex:login`
  - `codeart:codex:logout`
  - `codeart:codex:get-workspace-dir`
  - `codeart:codex:select-workspace-dir`
  - `codeart:codex:read-snapshot`
  - `codeart:codex:read-file`
  - `codeart:codex:write-file`
  - `codeart:codex:delete-file`
  - `codeart:codex:run`
  - `codeart:codex:abort`
  - `codeart:codex:replay`
- Continuation channel:
  - `codeart:continuation:sync`

All handlers validate the sender with `requireTrustedDesktopSender`, which rejects requests that do not originate from the trusted main frame of the active main window.

**Section sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)
- [electron/preload/index.ts:18-100](file://electron/preload/index.ts#L18-L100)

## Architecture Overview
The application uses two IPC patterns:

1. Request/response via `ipcMain.handle()` and `ipcRenderer.invoke()`:
   - The renderer calls `codeartDesktop.vault.*`, `codeartDesktop.codex.*`, or `codeartDesktop.continuation.*`.
   - The preload bridge forwards the call to the matching main handler.
   - The main handler validates the sender, performs privileged work, and returns a Promise result.

2. Event-driven streaming via `win.webContents.send()`:
   - Long-running Codex runs emit events on `codeart:codex:event`.
   - The renderer subscribes with `codeartDesktop.codex.onEvent(...)`.

```mermaid
sequenceDiagram
participant R as "Renderer"
participant P as "Preload Bridge"
participant M as "Main Handler"
participant S as "Server"
participant F as "Filesystem"
participant C as "Codex CLI"
R->>P : "codeartDesktop.codex.run(payload)"
P->>M : "ipcRenderer.invoke('codeart : codex : run')"
M->>M : "requireTrustedDesktopSender()"
M->>F : "validate workspace dir and save images"
M->>C : "spawnCodexExec(...)"
M-->>R : "{ started : true }"
C-->>M : "stdout/stderr events"
M->>R : "webContents.send('codeart : codex : event', evt)"
R->>P : "codeartDesktop.codex.abort(requestId)"
P->>M : "ipcRenderer.invoke('codeart : codex : abort')"
M-->>R : "boolean"
R->>P : "codeartDesktop.codex.replay(runId, afterSequence)"
P->>M : "ipcRenderer.invoke('codeart : codex : replay')"
M-->>R : "{ run, events }"
```

**Diagram sources**
- [electron/main/index.ts:364-458](file://electron/main/index.ts#L364-L458)
- [electron/preload/index.ts:34-89](file://electron/preload/index.ts#L34-L89)

## Detailed Component Analysis

### Vault Channels
These channels manage local API keys and the desktop-to-server connection token.

- `codeart:vault:get-api-keys`
  - Returns locally stored API keys.
- `codeart:vault:save-api-keys`
  - Persists provided key-value pairs.
- `codeart:vault:get-auth`
  - Returns configured server URL and whether a desktop token exists.
- `codeart:vault:connect`
  - Validates server URL (HTTPS required; HTTP allowed only for loopback).
  - Exchanges email and password for a desktop token.
  - Stores token and server URL securely.
- `codeart:vault:disconnect`
  - Attempts server logout if configured.
  - Clears the stored desktop token.

```mermaid
flowchart TD
Start(["Vault connect"]) --> Validate["Validate server URL"]
Validate --> Auth{"HTTPS or loopback HTTP?"}
Auth --> |No| ErrorURL["Throw invalid server URL"]
Auth --> |Yes| Login["POST /api/auth/desktop-token"]
Login --> TokenOK{"Token received?"}
TokenOK --> |No| ErrorAuth["Throw auth error"]
TokenOK --> |Yes| Save["Save token and server URL"]
Save --> Done(["Return connected"])
```

**Diagram sources**
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)
- [electron/main/index.ts:134-176](file://electron/main/index.ts#L134-L176)

Renderer usage example:
- Call `window.codeartDesktop.vault.connect({ serverUrl, email, password })`.
- Handle success with `{ connected: true }`.
- Catch errors such as invalid server URL or failed authentication.

**Section sources**
- [electron/main/index.ts:115-176](file://electron/main/index.ts#L115-L176)
- [electron/preload/index.ts:22-30](file://electron/preload/index.ts#L22-L30)
- [app/components/desktop/DesktopAccountModal.tsx:90-125](file://app/components/desktop/DesktopAccountModal.tsx#L90-L125)

### Codex Channels
These channels control the Codex CLI lifecycle, workspace access, file operations, execution, abort, and replay.

- `codeart:codex:status`
  - Checks installation, command path, login state, optional quota, and available models.
- `codeart:codex:login`
  - Opens browser-based login flow and refreshes status.
- `codeart:codex:logout`
  - Logs out and refreshes status.
- `codeart:codex:get-workspace-dir`
  - Returns the user-selected local project directory.
- `codeart:codex:select-workspace-dir`
  - Prompts the user to select a directory and persists it.
- `codeart:codex:read-snapshot`
  - Reads a bounded snapshot of the selected workspace.
- `codeart:codex:read-file`
  - Reads a single file within the selected workspace.
- `codeart:codex:write-file`
  - Writes content into the selected workspace.
- `codeart:codex:delete-file`
  - Deletes a file inside the selected workspace.
- `codeart:codex:run`
  - Starts a long-running Codex execution.
  - Saves up to four base64 image attachments under `.codeart/audit`.
  - Emits streaming events on `codeart:codex:event`.
- `codeart:codex:abort`
  - Cancels an active execution by request ID.
- `codeart:codex:replay`
  - Loads persisted run snapshots and replays events after a sequence cursor.

```mermaid
flowchart TD
RunStart(["codeart:codex:run"]) --> Validate["Validate requestId and prompt"]
Validate --> Workspace["Resolve granted workspace dir"]
Workspace --> Images{"Images present?"}
Images --> |Yes| Audit["Save base64 images to .codeart/audit"]
Images --> |No| Spawn["spawnCodexExec(...)"]
Audit --> Spawn
Spawn --> Stream["Stream stdout/stderr"]
Stream --> Emit["Send 'codeart:codex:event'"]
Emit --> Done(["Return { started: true }"])
```

**Diagram sources**
- [electron/main/index.ts:364-444](file://electron/main/index.ts#L364-L444)
- [electron/main/utils/codex-bridge.ts:772-925](file://electron/main/utils/codex-bridge.ts#L772-L925)

Renderer usage example:
- Subscribe first: `window.codeartDesktop.codex.onEvent((event) => {...})`.
- Start execution: `await window.codeartDesktop.codex.runPrompt(payload)`.
- Abort: `await window.codeartDesktop.codex.abort(requestId)`.
- Replay: `await window.codeartDesktop.codex.replay(runId, afterSequence)`.
- Always handle errors thrown by `invoke()` and unexpected event shapes.

**Section sources**
- [electron/main/index.ts:178-191](file://electron/main/index.ts#L178-L191)
- [electron/main/index.ts:193-221](file://electron/main/index.ts#L193-L221)
- [electron/main/index.ts:332-362](file://electron/main/index.ts#L332-L362)
- [electron/main/index.ts:364-458](file://electron/main/index.ts#L364-L458)
- [electron/preload/index.ts:34-89](file://electron/preload/index.ts#L34-L89)
- [electron/main/utils/codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/utils/codex-bridge.ts:362-424](file://electron/main/utils/codex-bridge.ts#L362-L424)
- [electron/main/utils/codex-bridge.ts:426-542](file://electron/main/utils/codex-bridge.ts#L426-L542)
- [electron/main/utils/codex-bridge.ts:744-770](file://electron/main/utils/codex-bridge.ts#L744-L770)

### Continuation Channel
`codeart:continuation:sync(workspaceId)` synchronizes the selected local workspace with a remote server workspace using a versioned manifest and conflict detection.

Key behaviors:
- Requires a previously selected local workspace directory.
- Requires an authenticated desktop token.
- Fetches the server snapshot.
- Computes a plan comparing base, local, and server manifests.
- Returns conflicts when both sides changed differently.
- Pushes local-only changes and applies server-only changes.
- Persists a binding containing the converged base manifest.

```mermaid
flowchart TD
SyncStart(["codeart:continuation:sync"]) --> Validate["Validate workspaceId length"]
Validate --> LocalDir["Get granted workspace dir"]
LocalDir --> AuthCheck{"Desktop token present?"}
AuthCheck --> |No| ErrorAuth["Throw missing token"]
AuthCheck --> |Yes| LocalSnap["Read local snapshot"]
LocalSnap --> ServerSnap["Fetch server snapshot"]
ServerSnap --> Plan["planWorkspaceContinuation(base, local, server)"]
Plan --> Conflicts{"Conflicts?"}
Conflicts --> |Yes| ReturnConflicts["Return appliedCount=0 and conflicts"]
Conflicts --> |No| Push["POST continue-push"]
Push --> PushOK{"Push OK?"}
PushOK --> |No| ThrowError["Throw sync error"]
PushOK --> Apply["Apply server-only files and deletes"]
Apply --> Converge["Recompute convergence"]
Converge --> Persist["Persist binding"]
Persist --> ReturnSuccess(["Return appliedCount and deletePaths"])
```

**Diagram sources**
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [shared/workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

Renderer usage example:
- Call `window.codeartDesktop.continuation.sync(workspaceId)`.
- If returned `conflicts` are non-empty, resolve them before retrying.
- On success, use `appliedCount` and `deletePaths` to update UI state.

**Section sources**
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)

### Security Validation: requireTrustedDesktopSender
Every privileged handler begins with `requireTrustedDesktopSender(event, getMainWindow)`. It throws if:

- No main window exists or is destroyed.
- The sender is not the current main window’s web contents.
- The sender frame is not the main frame.

This prevents arbitrary frames or injected scripts from invoking privileged IPC.

```mermaid
flowchart TD
Handler(["IPC Handler Entry"]) --> CheckWin["Active main window exists?"]
CheckWin --> |No| Reject["Throw untrusted sender"]
CheckWin --> |Yes| CheckSender["event.sender === win.webContents"]
CheckSender --> |No| Reject
CheckSender --> CheckFrame["event.senderFrame === mainFrame"]
CheckFrame --> |No| Reject
CheckFrame --> |Yes| Proceed["Execute handler"]
```

**Diagram sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)

**Section sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)

### Message Serialization and Payloads
- All request/response payloads are serialized as JSON through `ipcRenderer.invoke()` and `ipcMain.handle()`.
- Large binary data is avoided over IPC:
  - Snapshot reads return bounded results.
  - Image attachments are saved to disk and referenced by path rather than sent directly.
- Workspace paths are validated and normalized:
  - Relative paths are sanitized.
  - Symlink traversal is rejected.
  - Secret files are excluded from continuation snapshots.

**Section sources**
- [electron/main/index.ts:337-362](file://electron/main/index.ts#L337-L362)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/utils/codex-bridge.ts:362-424](file://electron/main/utils/codex-bridge.ts#L362-L424)
- [shared/workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [shared/workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)

### Error Handling Strategies
- Immediate validation errors throw exceptions in the main handler, which become rejected promises in the renderer.
- Network failures during vault connect or continuation push throw descriptive errors.
- Codex CLI commands have explicit timeouts:
  - Status checks use short timeouts.
  - Browser login has a longer timeout.
  - Child process execution emits terminal completion events even on interruption.
- Workspace operations reject unsafe paths and secret files.
- Continuation sync returns structured conflicts instead of mutating state.

**Section sources**
- [electron/main/index.ts:134-176](file://electron/main/index.ts#L134-L176)
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [electron/main/utils/codex-bridge.ts:73-133](file://electron/main/utils/codex-bridge.ts#L73-L133)
- [electron/main/utils/codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [electron/main/utils/codex-bridge.ts:492-542](file://electron/main/utils/codex-bridge.ts#L492-L542)

### Timeout Management
- `execCaptured` wraps external commands with optional `timeoutMs`.
- Status checks use small timeouts to avoid blocking startup.
- Browser login allows extended time for interactive OAuth.
- Codex child processes emit completion events and can be aborted by request ID.
- Remote fetches for quota and model lists use `AbortSignal.timeout`.

**Section sources**
- [electron/main/utils/codex-bridge.ts:73-133](file://electron/main/utils/codex-bridge.ts#L73-L133)
- [electron/main/utils/codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [electron/main/index.ts:364-458](file://electron/main/index.ts#L364-L458)

## Dependency Analysis
The IPC layer depends on shared contracts and utility modules:

```mermaid
graph LR
Main["electron/main/index.ts"] --> CodexBridge["electron/main/utils/codex-bridge.ts"]
Main --> ContinuationContract["shared/workspace-continuation-contract.ts"]
Main --> Vault["safe-vault helpers"]
Main --> Store["store helpers"]
Preload["electron/preload/index.ts"] --> Main
Renderer["Renderer UI"] --> Preload
```

**Diagram sources**
- [electron/main/index.ts:1-31](file://electron/main/index.ts#L1-L31)
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

**Section sources**
- [electron/main/index.ts:1-31](file://electron/main/index.ts#L1-L31)
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

## Performance Considerations
- Bounded snapshot reads prevent large JSON payloads over IPC.
- Binary files are either skipped or encoded conservatively.
- Continuation snapshots limit total bytes and file count.
- Codex child process output is streamed and emitted incrementally.
- Journal writes for Codex runs are queued per run ID to serialize disk access.
- Remote quota/model fetches use parallel settlement with timeouts.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and where they originate:

- Untrusted IPC sender:
  - Cause: request did not come from the main frame of the active main window.
  - Location: `requireTrustedDesktopSender`.
- Invalid workspace path:
  - Cause: relative path escapes the selected directory or follows symlinks outside the root.
  - Location: `resolveSafeLocalPath`.
- Missing desktop token:
  - Cause: vault disconnect or no successful connect.
  - Location: continuation sync and vault disconnect logic.
- Server URL validation failure:
  - Cause: non-HTTPS URL without loopback exception.
  - Location: `normalizeDesktopServerUrl`.
- Codex CLI not installed or not logged in:
  - Cause: `codex --version` or login status check fails.
  - Location: `checkCodexCliStatus`.
- Continuation conflicts:
  - Cause: both local and server modified the same path differently.
  - Location: `planWorkspaceContinuation`.

**Section sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)
- [electron/main/index.ts:88-96](file://electron/main/index.ts#L88-L96)
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [electron/main/utils/codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [shared/workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

## Conclusion
CodeArt’s desktop IPC design separates privileged operations into the main process, enforces strict sender validation, and exposes a minimal typed API through the preload bridge. Vault operations keep credentials out of renderer state. Codex operations provide safe workspace scoping, bounded snapshots, streaming events, and durable replay. Continuation sync uses versioned manifests and conflict detection to converge local and server state safely. Renderer code should always subscribe to events before starting long-running operations, handle rejected promises from `invoke()`, and treat returned conflict arrays as signals to resolve differences before retrying.

[No sources needed since this section summarizes without analyzing specific files]