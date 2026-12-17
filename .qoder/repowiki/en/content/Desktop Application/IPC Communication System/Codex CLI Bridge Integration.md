# Codex CLI Bridge Integration

<cite>
**Referenced Files in This Document**
- [codex-bridge.ts](file://electron/main/utils/codex-bridge.ts)
- [workspace-continuation.ts](file://app/lib/.server/runtime/workspace-continuation.ts)
- [index.ts](file://electron/main/index.ts)
- [api.codex.ts](file://app/routes/api.codex.ts)
- [codex-client.ts](file://app/lib/desktop/codex-client.ts)
- [phase5-workspace-continuation-server.spec.ts](file://tests/unit/phase5-workspace-continuation-server.spec.ts)
- [direct-visual-edit.spec.ts](file://app/lib/visual-editor/direct-visual-edit.spec.ts)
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
This document explains the Codex CLI bridge integration used by the desktop and server runtime. It covers how the Electron main process bridges to the local `codex` command, how workspace snapshots are captured and synchronized between local and remote environments, how file operations are safely applied, and how real-time execution events are streamed back to the renderer. It also documents health checks, login/logout flows, image handling for audit trails, journal directory management, and conflict resolution during workspace continuation.

## Project Structure
The relevant implementation spans three layers:
- Electron main process bridge: spawns and manages the `codex` CLI, persists run journals, and exposes safe IPC handlers.
- Server-side workspace continuation: validates, plans, and applies bidirectional synchronization with conflict detection.
- Desktop client and routes: expose status, login/logout, and event streaming to the UI.

```mermaid
graph TB
subgraph "Electron Main Process"
BR["codex-bridge.ts"]
IDX["main/index.ts"]
end
subgraph "Server Runtime"
WC["runtime/workspace-continuation.ts"]
end
subgraph "App Routes and Desktop Client"
API["routes/api.codex.ts"]
DC["desktop/codex-client.ts"]
end
IDX --> BR
BR --> WC
API --> DC
DC --> IDX
```

**Diagram sources**
- [codex-bridge.ts:772-900](file://electron/main/utils/codex-bridge.ts#L772-L900)
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)
- [api.codex.ts:39-80](file://app/routes/api.codex.ts#L39-L80)
- [codex-client.ts:725-736](file://app/lib/desktop/codex-client.ts#L725-L736)

**Section sources**
- [codex-bridge.ts:1-1122](file://electron/main/utils/codex-bridge.ts#L1-L1122)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)
- [api.codex.ts:39-80](file://app/routes/api.codex.ts#L39-L80)
- [codex-client.ts:725-736](file://app/lib/desktop/codex-client.ts#L725-L736)

## Core Components
- CLI execution bridge: `spawnCodexExec`, `buildCodexExecArgs`, `extractTextFromCodexJsonLine`, `abortCodexExec`.
- Health and authentication: `checkCodexCliStatus`, `loginCodexCliWithBrowser`, `logoutCodexCli`.
- Workspace snapshot and continuation: `readLocalWorkspaceSnapshot`, `readLocalWorkspaceContinuationSnapshot`, `applyLocalWorkspaceContinuation`, plus server-side validation and push logic.
- Journaling and replay: `persistDesktopRun`, `loadDesktopRun`, `replayDesktopCodexRun`.
- Image processing: `--image` argument injection for audit screenshots.
- IPC exposure: read snapshot, read file, and workspace sync binding.

**Section sources**
- [codex-bridge.ts:73-320](file://electron/main/utils/codex-bridge.ts#L73-L320)
- [codex-bridge.ts:362-542](file://electron/main/utils/codex-bridge.ts#L362-L542)
- [codex-bridge.ts:544-588](file://electron/main/utils/codex-bridge.ts#L544-L588)
- [codex-bridge.ts:684-770](file://electron/main/utils/codex-bridge.ts#L684-L770)
- [codex-bridge.ts:772-900](file://electron/main/utils/codex-bridge.ts#L772-L900)
- [codex-bridge.ts:1098-1121](file://electron/main/utils/codex-bridge.ts#L1098-L1121)
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)

## Architecture Overview
The bridge integrates three concerns:
- Executing the `codex` CLI with a canonical request or stdin prompt.
- Streaming structured JSON events from the child process into an in-memory snapshot and on-disk journal.
- Synchronizing workspace state through validated snapshots and manifests, with conflict detection before any write.

```mermaid
sequenceDiagram
participant UI as "Renderer / Desktop Client"
participant Main as "Electron Main (index.ts)"
participant Bridge as "codex-bridge.ts"
participant CLI as "codex CLI"
participant Journal as "Journal Directory"
participant Server as "Server Continuation"
UI->>Main : Request start Codex run
Main->>Bridge : spawnCodexExec(requestId, workspaceDir, prompt, journalDir, onEvent)
Bridge->>CLI : Spawn with buildCodexExecArgs
CLI-->>Bridge : stdout JSON lines
Bridge->>Bridge : normalizeAdapterExecutionEvent + appendExecutionEvent
Bridge->>Journal : persistDesktopRun(snapshot)
Bridge-->>UI : onEvent(progress, text, files, completion)
UI->>Main : Read snapshot / apply continuation
Main->>Server : Fetch server snapshot and plan
Server-->>Main : Plan with conflicts or changes
Main->>Bridge : applyLocalWorkspaceContinuation(files, deletePaths)
Bridge-->>Main : Applied paths
```

**Diagram sources**
- [codex-bridge.ts:772-900](file://electron/main/utils/codex-bridge.ts#L772-L900)
- [codex-bridge.ts:684-770](file://electron/main/utils/codex-bridge.ts#L684-L770)
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)

## Detailed Component Analysis

### CLI Execution and Event Streaming
`spawnCodexExec` builds arguments via `buildCodexExecArgs`, spawns the `codex` process, and streams its JSON output line-by-line. Each line is normalized into a shared execution event contract, appended to an in-memory snapshot, persisted atomically to a per-run journal file, and emitted to the caller through `onEvent`. A heartbeat ping is sent every 10 seconds, and capability restrictions are enforced early.

Key behaviors:
- Canonical request or stdin mode.
- Model selection and chat mode flags.
- Image path injection for visual audits.
- Permission policy args appended based on mode.
- Completion signals (`agent_plan`, `agent_complete`) parsed from structured output.
- Abort support via `abortCodexExec`.

```mermaid
flowchart TD
Start(["spawnCodexExec Entry"]) --> BuildArgs["Build CLI Args<br/>model, mode, images, permissions"]
BuildArgs --> Spawn["Spawn codex ChildProcess"]
Spawn --> Stream["Stream stdout lines"]
Stream --> Parse["Parse JSON / extract text/command/file/status"]
Parse --> Normalize["Normalize to AdapterExecutionEvent"]
Normalize --> Append["Append to ExecutionRunSnapshot"]
Append --> Persist["Persist to Journal File"]
Persist --> Emit["Emit onEvent to Renderer"]
Emit --> Heartbeat["Heartbeat ping every 10s"]
Heartbeat --> Done{"Terminal or Error?"}
Done --> |No| Stream
Done --> |Yes| Complete["Emit completion report"]
```

**Diagram sources**
- [codex-bridge.ts:544-588](file://electron/main/utils/codex-bridge.ts#L544-L588)
- [codex-bridge.ts:590-682](file://electron/main/utils/codex-bridge.ts#L590-L682)
- [codex-bridge.ts:684-770](file://electron/main/utils/codex-bridge.ts#L684-L770)
- [codex-bridge.ts:772-900](file://electron/main/utils/codex-bridge.ts#L772-L900)
- [codex-bridge.ts:1098-1121](file://electron/main/utils/codex-bridge.ts#L1098-L1121)

**Section sources**
- [codex-bridge.ts:544-588](file://electron/main/utils/codex-bridge.ts#L544-L588)
- [codex-bridge.ts:590-682](file://electron/main/utils/codex-bridge.ts#L590-L682)
- [codex-bridge.ts:684-770](file://electron/main/utils/codex-bridge.ts#L684-L770)
- [codex-bridge.ts:772-900](file://electron/main/utils/codex-bridge.ts#L772-L900)
- [codex-bridge.ts:1098-1121](file://electron/main/utils/codex-bridge.ts#L1098-L1121)

### Health Checks and Authentication
`checkCodexCliStatus` verifies installation, resolves the command path, checks login status via `codex login status`, inspects `~/.codex/auth.json`, and falls back to `OPENAI_API_KEY`. When authenticated, it fetches quota and model metadata from backend endpoints. Login and logout are exposed through `loginCodexCliWithBrowser` and `logoutCodexCli`, which invoke the CLI and refresh status.

```mermaid
flowchart TD
CheckStart["checkCodexCliStatus"] --> Version["Run 'codex --version'"]
Version --> Installed{"Exit code 0?"}
Installed --> |No| NotInstalled["Return not installed hint"]
Installed --> |Yes| Which["Resolve command path"]
Which --> LoginStatus["Run 'codex login status'"]
LoginStatus --> AuthCheck["Inspect ~/.codex/auth.json"]
AuthCheck --> EnvCheck["Check OPENAI_API_KEY"]
EnvCheck --> QuotaModels["Fetch quota and models if logged in"]
QuotaModels --> Status["Return status info"]
```

**Diagram sources**
- [codex-bridge.ts:73-133](file://electron/main/utils/codex-bridge.ts#L73-L133)
- [codex-bridge.ts:135-310](file://electron/main/utils/codex-bridge.ts#L135-L310)
- [codex-bridge.ts:312-320](file://electron/main/utils/codex-bridge.ts#L312-L320)

**Section sources**
- [codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [api.codex.ts:39-80](file://app/routes/api.codex.ts#L39-L80)
- [codex-client.ts:725-736](file://app/lib/desktop/codex-client.ts#L725-L736)

### Workspace Snapshot and Continuation
Two snapshot modes exist:
- Simple snapshot: `readLocalWorkspaceSnapshot` returns up to a bounded number of files with content and binary flags.
- Continuation snapshot: `readLocalWorkspaceContinuationSnapshot` computes SHA-256 revisions, enforces size limits, ignores secrets and large files, and produces a manifest indicating completeness.

Server-side continuation:
- `validateContinuationSnapshot` normalizes paths, rejects secrets, duplicates, oversized files, and over-budget payloads.
- `pushWorkspaceContinuation` reads the current server snapshot, plans changes against the base manifest, detects conflicts, preflights projected size, writes files atomically using temp files, and rolls back on failure.

```mermaid
flowchart TD
LocalSnap["readLocalWorkspaceContinuationSnapshot"] --> Revisions["Compute SHA-256 revisions"]
Revisions --> Manifest["Create manifest with complete flag"]
Manifest --> Validate["validateContinuationSnapshot"]
Validate --> Plan["planWorkspaceContinuation(base, local, server)"]
Plan --> Conflicts{"Conflicts?"}
Conflicts --> |Yes| ThrowConflict["Throw WORKSPACE_CONFLICT"]
Conflicts --> |No| Preflight["Preflight projected size"]
Preflight --> Apply["Write files atomically"]
Apply --> Rollback{"Error?"}
Rollback --> |Yes| Restore["Restore backups"]
Rollback --> |No| Result["Return new snapshot and appliedPaths"]
```

**Diagram sources**
- [codex-bridge.ts:426-490](file://electron/main/utils/codex-bridge.ts#L426-L490)
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)

**Section sources**
- [codex-bridge.ts:362-542](file://electron/main/utils/codex-bridge.ts#L362-L542)
- [workspace-continuation.ts:25-217](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L217)
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)
- [phase5-workspace-continuation-server.spec.ts:37-68](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L37-L68)

### IPC Exposure and Safe Path Handling
The main process exposes typed IPC handlers:
- Read local snapshot for the granted workspace.
- Read a single file within the granted workspace.
- Bind local and server workspaces, compute convergence, and persist a versioned binding with a common base manifest.

Path safety:
- `resolveSafeLocalPath` prevents traversal outside the granted root and validates symlink resolution.
- Secret path filtering and normalization ensure only allowed workspace paths are touched.

**Section sources**
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)
- [codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [codex-bridge.ts:492-542](file://electron/main/utils/codex-bridge.ts#L492-L542)

### Image Processing for Audit Trails
Image paths can be injected into the CLI invocation via `buildCodexExecArgs`. Tests confirm that image flags are attached when provided, enabling visual self-heal and audit workflows without overriding model selection.

**Section sources**
- [codex-bridge.ts:544-588](file://electron/main/utils/codex-bridge.ts#L544-L588)
- [direct-visual-edit.spec.ts:87-99](file://app/lib/visual-editor/direct-visual-edit.spec.ts#L87-L99)

### Journal Directory Management and Replay
Each desktop run persists a JSON snapshot under a per-run journal directory. Writes are serialized per target path and use atomic temp-file replacement. On restart, `replayDesktopCodexRun` loads the snapshot, marks interrupted runs appropriately, and replays events after a given sequence cursor.

**Section sources**
- [codex-bridge.ts:684-770](file://electron/main/utils/codex-bridge.ts#L684-L770)

## Dependency Analysis
The bridge depends on:
- Node child process spawning and filesystem utilities.
- Shared contracts for execution events and workspace continuation.
- Permission policy helpers for safe CLI argument construction.
- IPC layer for exposing capabilities to the renderer.

```mermaid
graph LR
BR["codex-bridge.ts"] --> EC["execution-product-contract"]
BR --> WCC["workspace-continuation-contract"]
BR --> PP["codex-permission-policy"]
IDX["main/index.ts"] --> BR
API["routes/api.codex.ts"] --> DC["desktop/codex-client.ts"]
DC --> IDX
```

**Diagram sources**
- [codex-bridge.ts:1-27](file://electron/main/utils/codex-bridge.ts#L1-L27)
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)
- [api.codex.ts:39-80](file://app/routes/api.codex.ts#L39-L80)
- [codex-client.ts:725-736](file://app/lib/desktop/codex-client.ts#L725-L736)

**Section sources**
- [codex-bridge.ts:1-27](file://electron/main/utils/codex-bridge.ts#L1-L27)
- [index.ts:242-343](file://electron/main/index.ts#L242-L343)
- [api.codex.ts:39-80](file://app/routes/api.codex.ts#L39-L80)
- [codex-client.ts:725-736](file://app/lib/desktop/codex-client.ts#L725-L736)

## Performance Considerations
- Bounded snapshot scanning: both local and server snapshots enforce maximum file counts and total bytes to avoid large payloads.
- Atomic writes: temporary files and rename reduce partial writes and enable rollback.
- Serialized journal persistence: per-target-path queuing avoids concurrent writes to the same run file.
- Timeouts: child processes have timeouts to prevent hangs; heartbeat pings keep long-running sessions responsive.
- Size preflight: server-side projected size checks reject oversized synchronizations before mutation.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- CLI not installed or not logged in: `checkCodexCliStatus` returns hints; use `loginCodexCliWithBrowser` to open browser-based login.
- Quota or model fetch failures: network errors are ignored gracefully; status still reflects installation and auth state.
- Workspace conflicts: `pushWorkspaceContinuation` throws a conflict error with affected paths; inspect diffs and resolve divergent edits before retrying.
- Oversized snapshots: validation rejects files larger than limits or total payload exceeding budget; exclude large binaries or split workspaces.
- Journal corruption or missing runs: `replayDesktopCodexRun` returns null if the snapshot is invalid; clear the journal directory for that run and restart.
- Aborting runs: `abortCodexExec` cancels the active process and emits a terminal event; Windows uses taskkill for process groups.

**Section sources**
- [codex-bridge.ts:135-320](file://electron/main/utils/codex-bridge.ts#L135-L320)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)
- [codex-bridge.ts:684-770](file://electron/main/utils/codex-bridge.ts#L684-L770)
- [codex-bridge.ts:1098-1121](file://electron/main/utils/codex-bridge.ts#L1098-L1121)

## Conclusion
The Codex CLI bridge provides a secure, auditable, and resilient integration between the desktop application and the local `codex` command. It executes commands with strict permission policies, streams structured events, persists durable journals, and synchronizes workspaces with robust conflict detection and rollback. The system balances usability with safety by bounding payloads, validating inputs, and isolating privileged operations behind typed IPC handlers.

[No sources needed since this section summarizes without analyzing specific files]