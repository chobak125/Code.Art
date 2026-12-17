# Workspace Synchronization

<cite>
**Referenced Files in This Document**
- [workspace-continuation-contract.ts](file://shared/workspace-continuation-contract.ts)
- [workspace-continuation.ts](file://app/lib/.server/runtime/workspace-continuation.ts)
- [workspace-paths.ts](file://app/lib/.server/runtime/workspace-paths.ts)
- [codex-client.ts](file://app/lib/desktop/codex-client.ts)
- [electron-main-index.ts](file://electron/main/index.ts)
- [phase5-workspace-continuation.spec.ts](file://tests/unit/phase5-workspace-continuation.spec.ts)
- [phase5-workspace-continuation-server.spec.ts](file://tests/unit/phase5-workspace-continuation-server.spec.ts)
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
This document explains workspace synchronization between local and remote environments, focusing on continuation planning algorithms, change detection, merge strategies, conflict resolution, automatic merging, manual intervention workflows, bidirectional sync operations, real-time updates, network error handling, workspace state validation, integrity checks, rollback procedures, large workspace handling, chunked transfers, bandwidth optimization, configuration examples, error scenarios, and troubleshooting.

The implementation uses a manifest-based approach to detect changes, plan safe merges, and apply only the necessary file updates while preserving server-only files and protecting secrets.

## Project Structure
Workspace synchronization spans shared contracts, runtime utilities, desktop integration, and tests:

- Shared contract defines data models and core algorithms for manifests, conflicts, and planning.
- Runtime module implements snapshot reading, validation, push application, and safety checks.
- Path utilities provide secure path resolution and directory size computation.
- Desktop client orchestrates end-to-end sync between local editor and remote server.
- Electron main process bridges API calls and applies server changes locally.
- Unit tests validate planning logic, conflict detection, secret exclusion, and server-side behavior.

```mermaid
graph TB
subgraph "Shared Contract"
A["workspace-continuation-contract.ts"]
end
subgraph "Runtime"
B["workspace-continuation.ts"]
C["workspace-paths.ts"]
end
subgraph "Desktop Integration"
D["codex-client.ts"]
E["electron/main/index.ts"]
end
subgraph "Tests"
F["phase5-workspace-continuation.spec.ts"]
G["phase5-workspace-continuation-server.spec.ts"]
end
A --> B
C --> B
B --> D
D --> E
A --> F
B --> G
```

**Diagram sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [codex-client.ts:448-574](file://app/lib/desktop/codex-client.ts#L448-L574)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)
- [phase5-workspace-continuation.spec.ts:1-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L57)
- [phase5-workspace-continuation-server.spec.ts:1-86](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L1-L86)

**Section sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [codex-client.ts:448-574](file://app/lib/desktop/codex-client.ts#L448-L574)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)
- [phase5-workspace-continuation.spec.ts:1-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L57)
- [phase5-workspace-continuation-server.spec.ts:1-86](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L1-L86)

## Core Components
- Manifests and Revisions: Represent workspace state with versioning, completeness flags, and per-file revisions.
- Planning Algorithm: Computes conflicts, local changes, and server changes based on base, local, and server manifests.
- Snapshot Reading: Walks directories, computes SHA-256 revisions, filters secrets, and enforces size limits.
- Validation: Normalizes paths, rejects duplicates, validates sizes, and ensures no secrets are included.
- Push Application: Applies only local changes, preserves server-only files, performs atomic writes, and supports rollback.
- Path Safety: Resolves host/container paths securely, prevents traversal and symlink escapes.
- Desktop Orchestration: Coordinates fetches, plans, pushes, and local editor updates.

Key responsibilities:
- Change detection via revision comparison.
- Conflict detection for both-modified and delete-modify races.
- Automatic merging when no conflicts exist.
- Manual intervention when conflicts occur.
- Bidirectional sync by applying server changes locally after successful push.

**Section sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [codex-client.ts:448-574](file://app/lib/desktop/codex-client.ts#L448-L574)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)

## Architecture Overview
The synchronization flow is designed around three phases: planning, pushing, and applying.

```mermaid
sequenceDiagram
participant Local as "Local Editor/Desktop"
participant Bridge as "Electron Main Process"
participant Server as "Server Runtime"
participant FS as "Filesystem"
Local->>Bridge : Request sync(workspaceId)
Bridge->>Server : GET /api/runtime/workspace?continuation=1
Server-->>Bridge : Server snapshot (manifest + files)
Bridge->>Bridge : planWorkspaceContinuation(base, localManifest, serverManifest)
alt Conflicts detected
Bridge-->>Local : Return conflicts list
else No conflicts
Bridge->>Server : POST /api/runtime/workspace {action : continue-push}
Server->>FS : Validate & read server snapshot
Server->>FS : Apply local changes atomically
Server-->>Bridge : Final snapshot + appliedPaths
Bridge->>Local : Apply serverChanged files locally
Local->>Local : Update editor/WebContainer
end
```

**Diagram sources**
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)
- [workspace-continuation.ts:133-218](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L218)
- [codex-client.ts:553-574](file://app/lib/desktop/codex-client.ts#L553-L574)

## Detailed Component Analysis

### Continuation Planning Algorithm
The planning algorithm compares base, local, and server manifests to determine:
- Which files changed locally.
- Which files changed on the server.
- Whether there are conflicts due to divergent edits or delete-modify races.

It uses normalized relative paths and revision hashes to detect changes. The complete flag indicates whether the manifest represents the full workspace; partial manifests allow one-sided deletions without requiring explicit presence in the other side.

```mermaid
flowchart TD
Start(["Start Plan"]) --> BuildMaps["Build revision maps from base/local/server"]
BuildMaps --> IteratePaths["Iterate all unique paths"]
IteratePaths --> CheckLocalChange{"Local changed?"}
CheckLocalChange --> |Yes| AddLocal["Add to localChanged"]
CheckLocalChange --> |No| NextPath["Next path"]
AddLocal --> CheckServerChange{"Server changed?"}
CheckServerChange --> |Yes| AddServer["Add to serverChanged"]
CheckServerChange --> |No| NextPath
AddServer --> ConflictCheck{"Both changed and different?"}
ConflictCheck --> |Yes| RecordConflict["Record conflict with reason"]
ConflictCheck --> |No| NextPath
RecordConflict --> NextPath
NextPath --> End(["Return plan"])
```

**Diagram sources**
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

**Section sources**
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [phase5-workspace-continuation.spec.ts:14-44](file://tests/unit/phase5-workspace-continuation.spec.ts#L14-L44)

### Change Detection and Integrity Checks
Change detection relies on SHA-256 revisions computed from file contents. Snapshots include:
- Relative paths normalized to POSIX format.
- Binary detection using zero-byte presence.
- Size tracking per file and total bytes.
- Complete flag indicating full vs partial workspace representation.

Integrity checks ensure:
- Paths are canonicalized and validated.
- Secrets are excluded (.env, keys, internal continuation metadata).
- Duplicate paths are rejected.
- File size and total snapshot size limits are enforced.

```mermaid
flowchart TD
ReadFiles["Read workspace files"] --> Normalize["Normalize relative paths"]
Normalize --> SecretCheck{"Is secret?"}
SecretCheck --> |Yes| Skip["Skip file"]
SecretCheck --> |No| SizeCheck{"Within limits?"}
SizeCheck --> |No| MarkIncomplete["Mark manifest incomplete"]
SizeCheck --> |Yes| ComputeRevision["Compute SHA-256 revision"]
ComputeRevision --> Collect["Collect file entry"]
Collect --> Done(["Create manifest + files"])
```

**Diagram sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)

**Section sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)

### Merge Strategies and Conflict Resolution
Merge strategy:
- If no conflicts, automatically apply local changes to the server workspace.
- Preserve server-only files not present in the local snapshot.
- Use complete manifests to allow deletion propagation.

Conflict resolution:
- Both-modified conflicts block automatic merging.
- Delete-modify races block automatic merging.
- Clients receive conflict lists and can prompt users for manual intervention.

```mermaid
flowchart TD
Plan["Plan changes"] --> HasConflicts{"Conflicts?"}
HasConflicts --> |Yes| Block["Block automatic merge<br/>Return conflicts"]
HasConflicts --> |No| ApplyLocal["Apply local changes"]
ApplyLocal --> PreserveServer["Preserve server-only files"]
PreserveServer --> PropagateDeletes{"Complete manifest?"}
PropagateDeletes --> |Yes| DeleteMissing["Delete missing files"]
PropagateDeletes --> |No| KeepMissing["Keep missing files"]
DeleteMissing --> Done(["Sync complete"])
KeepMissing --> Done
Block --> Done
```

**Diagram sources**
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [workspace-continuation.ts:133-218](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L218)

**Section sources**
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [workspace-continuation.ts:133-218](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L218)
- [phase5-workspace-continuation.spec.ts:30-44](file://tests/unit/phase5-workspace-continuation.spec.ts#L30-L44)

### Bidirectional Sync Operations
Bidirectional sync involves:
- Fetching server snapshot.
- Planning changes.
- Pushing local changes.
- Applying server changes locally.

Real-time updates:
- After successful push, the final snapshot includes server changes.
- Local editor and WebContainer are updated with serverChanged files.
- Deleted files are removed from the editor if the manifest is complete.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Desktop as "Desktop Client"
participant Server as "Server"
participant Editor as "Editor/WebContainer"
Client->>Desktop : continueWorkspaceBetweenServerAndDesktop()
Desktop->>Server : GET workspace snapshot
Server-->>Desktop : Snapshot
Desktop->>Desktop : planWorkspaceContinuation()
alt Conflicts
Desktop-->>Client : Conflicts list
else No conflicts
Desktop->>Server : POST continue-push
Server-->>Desktop : Final snapshot + appliedPaths
Desktop->>Editor : Apply serverChanged files
Desktop->>Editor : Remove deleted files
Desktop-->>Client : Applied count + conflicts
end
```

**Diagram sources**
- [codex-client.ts:553-574](file://app/lib/desktop/codex-client.ts#L553-L574)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)

**Section sources**
- [codex-client.ts:553-574](file://app/lib/desktop/codex-client.ts#L553-L574)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)

### Network Error Handling
Network errors are handled at multiple layers:
- Desktop client wraps fetch calls and returns zero counts on failure.
- Electron main process checks HTTP status codes and throws descriptive errors.
- Server runtime validates inputs before any filesystem changes.

Common error scenarios:
- Non-OK responses from server endpoints.
- Missing snapshots or invalid payloads.
- 409 Conflict responses indicating divergent edits.

Recovery strategies:
- Retry with backoff for transient network issues.
- Prompt users to resolve conflicts manually.
- Rollback filesystem changes on errors.

**Section sources**
- [codex-client.ts:511-538](file://app/lib/desktop/codex-client.ts#L511-L538)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)

### Workspace State Validation and Rollback Procedures
Validation:
- Normalize and sanitize relative paths.
- Reject duplicate paths.
- Enforce maximum file and total snapshot sizes.
- Exclude secrets and internal continuation metadata.

Rollback:
- Back up existing files before writing.
- Write to temporary files and rename atomically.
- On error, restore backups or remove created files.

```mermaid
flowchart TD
Validate["Validate snapshot"] --> Plan["Plan changes"]
Plan --> Backup["Backup existing files"]
Backup --> WriteTemp["Write temp files"]
WriteTemp --> Rename["Rename to target"]
Rename --> Success["Success"]
Rename --> Error["Error"]
Error --> Restore["Restore backups"]
Restore --> Fail(["Fail with original state"])
```

**Diagram sources**
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:154-218](file://app/lib/.server/runtime/workspace-continuation.ts#L154-L218)

**Section sources**
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:154-218](file://app/lib/.server/runtime/workspace-continuation.ts#L154-L218)

### Large Workspace Handling, Chunked Transfers, and Bandwidth Optimization
Large workspace handling:
- Ignore common build and cache directories.
- Limit number of files and total bytes per snapshot.
- Mark manifests as incomplete when limits are exceeded.

Bandwidth optimization:
- Transfer only changed files.
- Use binary detection to choose encoding.
- Avoid transferring secrets and internal metadata.

Chunked transfers:
- Not implemented directly; clients should handle retries and partial updates.
- Use complete flag to indicate full vs partial workspace state.

**Section sources**
- [workspace-continuation.ts:16-23](file://app/lib/.server/runtime/workspace-continuation.ts#L16-L23)
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)

### Configuration Examples
Example configurations for sync behavior:
- Set workspace root directory via environment variables.
- Configure max workspace bytes to limit projected size.
- Enable complete manifests for full workspace representation.

Configuration options:
- CODEART_WORKSPACES_DIR: Root directory for workspaces.
- CODEART_WORKSPACES_HOST_DIR: Host bind source for Docker runs.
- maxWorkspaceBytes: Optional limit for projected workspace size.

**Section sources**
- [workspace-paths.ts:11-49](file://app/lib/.server/runtime/workspace-paths.ts#L11-L49)
- [workspace-continuation.ts:133-175](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L175)

### Error Scenarios and Troubleshooting Common Issues
Common errors:
- Invalid relative paths or path traversal attempts.
- Duplicate paths in snapshot.
- Oversized files or total snapshot size exceeded.
- Secret files included in snapshot.
- Divergent edits causing conflicts.

Troubleshooting steps:
- Verify path normalization and secret exclusion.
- Check file sizes and total bytes against limits.
- Review conflict reasons and resolve manually.
- Inspect network responses and retry failed requests.
- Ensure complete manifests when deleting files.

**Section sources**
- [workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [phase5-workspace-continuation-server.spec.ts:54-84](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L54-L84)

## Dependency Analysis
Dependencies between components:
- Shared contract provides types and algorithms used by runtime and tests.
- Runtime depends on path utilities for safe resolution and size computation.
- Desktop client integrates with electron main process for API calls.
- Tests validate planning logic and server-side behavior.

```mermaid
graph LR
Contract["workspace-continuation-contract.ts"] --> Runtime["workspace-continuation.ts"]
Paths["workspace-paths.ts"] --> Runtime
Runtime --> Desktop["codex-client.ts"]
Desktop --> Electron["electron/main/index.ts"]
Contract --> Tests["phase5-workspace-continuation.spec.ts"]
Runtime --> ServerTests["phase5-workspace-continuation-server.spec.ts"]
```

**Diagram sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [codex-client.ts:448-574](file://app/lib/desktop/codex-client.ts#L448-L574)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)
- [phase5-workspace-continuation.spec.ts:1-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L57)
- [phase5-workspace-continuation-server.spec.ts:1-86](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L1-L86)

**Section sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [codex-client.ts:448-574](file://app/lib/desktop/codex-client.ts#L448-L574)
- [electron-main-index.ts:242-303](file://electron/main/index.ts#L242-L303)
- [phase5-workspace-continuation.spec.ts:1-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L57)
- [phase5-workspace-continuation-server.spec.ts:1-86](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L1-L86)

## Performance Considerations
- Limit snapshot size to reduce network overhead.
- Use binary detection to optimize encoding.
- Ignore large or unnecessary directories.
- Plan changes to minimize file writes.
- Use atomic writes to prevent partial states.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Steps to diagnose synchronization issues:
- Validate input paths and exclude secrets.
- Check file sizes and total bytes.
- Review conflict reasons and resolve manually.
- Inspect network responses and retry failed requests.
- Ensure complete manifests for deletions.
- Use logs to trace planning and application steps.

**Section sources**
- [workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [phase5-workspace-continuation-server.spec.ts:54-84](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L54-L84)

## Conclusion
Workspace synchronization in this codebase uses a robust manifest-based approach to detect changes, plan safe merges, and apply updates while preserving server-only files and protecting secrets. The system handles conflicts gracefully, supports bidirectional sync, and includes comprehensive validation and rollback mechanisms. By following the guidelines and troubleshooting steps, users can effectively manage large workspaces, optimize bandwidth, and resolve synchronization issues.

[No sources needed since this section summarizes without analyzing specific files]