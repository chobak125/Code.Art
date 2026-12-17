# Local Workspace Management

<cite>
**Referenced Files in This Document**
- [workspace-paths.ts](file://app/lib/.server/runtime/workspace-paths.ts)
- [workspace-continuation-contract.ts](file://shared/workspace-continuation-contract.ts)
- [workspace-continuation.ts](file://app/lib/.server/runtime/workspace-continuation.ts)
- [electron-main-index.ts](file://electron/main/index.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [files-store.ts](file://app/lib/stores/files.ts)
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
This document explains how local workspace management is implemented and secured in the project. It covers directory selection, path resolution, security validation, file system operations, snapshot creation, manifest generation, change tracking, remote synchronization, conflict resolution, backup and recovery, versioning, migration support, and performance considerations for large workspaces.

## Project Structure
Local workspace capabilities are split across server-side runtime utilities, shared contracts, Electron main-process IPC, and UI store logic:

- Path resolution and host binding live in a server-side runtime module.
- Continuation contracts define manifests, snapshots, conflicts, and planning algorithms.
- Server-side continuation reads, validates, plans, and applies changes safely.
- Electron main process coordinates desktop-to-server synchronization and persists bindings.
- Repository import service provides listing, rollback, and cleanup for imported workspaces.
- UI file store handles WebContainer-based read/write/delete operations with persistence helpers.

```mermaid
graph TB
A["Electron Main Process<br/>IPC & Sync"] --> B["Server Runtime<br/>Workspace Continuation"]
B --> C["Shared Contract<br/>Manifests & Planning"]
B --> D["Path Utilities<br/>Safe Resolution"]
E["Repository Import Service<br/>List/Rollback/Cleanup"] --> D
F["UI File Store<br/>WebContainer FS"] --> G["Continuation Snapshot Reader"]
G --> B
```

**Diagram sources**
- [electron-main-index.ts:230-330](file://electron/main/index.ts#L230-L330)
- [workspace-continuation.ts:25-218](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L218)
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-paths.ts:11-173](file://app/lib/.server/runtime/workspace-paths.ts#L11-L173)
- [repository-import-service.ts:460-572](file://app/lib/.server/runtime/repository-import-service.ts#L460-L572)
- [files-store.ts:830-955](file://app/lib/stores/files.ts#L830-L955)

**Section sources**
- [workspace-paths.ts:11-173](file://app/lib/.server/runtime/workspace-paths.ts#L11-L173)
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:25-218](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L218)
- [electron-main-index.ts:230-330](file://electron/main/index.ts#L230-L330)
- [repository-import-service.ts:460-572](file://app/lib/.server/runtime/repository-import-service.ts#L460-L572)
- [files-store.ts:830-955](file://app/lib/stores/files.ts#L830-L955)

## Core Components
- Workspace root and host binding: configurable root directory, sanitized owner/workspace segments, Docker bind source mapping.
- Safe path resolution: normalized input, traversal checks, symlink escape defense, container-relative path computation.
- Continuation contract: manifests, snapshots, secret-path filtering, revision maps, conflict detection, and planning.
- Snapshot lifecycle: recursive walk, size limits, binary detection, base64 encoding, manifest creation.
- Push workflow: validation, plan, projected size check, atomic writes, backups, error rollback, final snapshot.
- Desktop sync: local snapshot, server snapshot, plan, push, apply server-only changes, convergence verification, binding persistence.
- Repository import: manifest reading, listing summaries, rollback via swap directories, cleanup.
- UI file operations: create folder/file, delete file/folder, deleted-path persistence.

**Section sources**
- [workspace-paths.ts:11-173](file://app/lib/.server/runtime/workspace-paths.ts#L11-L173)
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:25-218](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L218)
- [electron-main-index.ts:230-330](file://electron/main/index.ts#L230-L330)
- [repository-import-service.ts:460-572](file://app/lib/.server/runtime/repository-import-service.ts#L460-L572)
- [files-store.ts:830-955](file://app/lib/stores/files.ts#L830-L955)

## Architecture Overview
The workspace system separates concerns into safe path handling, content-hashed manifests, conflict-aware planning, and guarded application of changes. The Electron main process orchestrates desktop-to-server synchronization while preserving secrets and enforcing size limits.

```mermaid
sequenceDiagram
participant UI as "UI / Renderer"
participant Main as "Electron Main"
participant Server as "Server Runtime"
participant FS as "File System"
participant Contract as "Shared Contract"
UI->>Main : Request workspace sync
Main->>FS : Read local snapshot
Main->>Server : GET server snapshot
Server-->>Main : Server snapshot
Main->>Contract : Plan(base, local, server)
Contract-->>Main : Plan(conflicts, localChanged, serverChanged)
alt Conflicts exist
Main-->>UI : Return conflicts
else No conflicts
Main->>Server : POST continue-push(localSnapshot, base)
Server->>Contract : Validate + Plan
Server->>FS : Atomic write + backups
Server-->>Main : Applied paths + final snapshot
Main->>FS : Apply server-only files/deletes
Main->>Main : Verify convergence
Main->>Main : Persist binding
Main-->>UI : Success summary
end
```

**Diagram sources**
- [electron-main-index.ts:230-330](file://electron/main/index.ts#L230-L330)
- [workspace-continuation.ts:133-218](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L218)
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

## Detailed Component Analysis

### Directory Selection, Path Resolution, and Security Validation
- Root directory selection:
  - Configurable via environment variable; defaults to a data/workspaces directory under the current working directory.
  - Owner and workspace identifiers are sanitized to safe filesystem segments.
- Host binding:
  - When running inside a container, an explicit host root can be provided; otherwise, the resolved host path is used directly.
- Safe path resolution:
  - Normalizes backslashes, null bytes, leading slashes, and container workdir prefixes.
  - Enforces that the resolved host path remains strictly within the workspace root.
  - Performs symlink escape defense by resolving realpaths of existing ancestors and rejecting escapes outside the workspace root.
  - Returns host path, POSIX relative path, and container path for downstream use.

```mermaid
flowchart TD
Start(["Input requested path"]) --> Normalize["Normalize path<br/>strip null bytes, backslashes, leading slashes"]
Normalize --> StripWorkdir{"Starts with container workdir?"}
StripWorkdir --> |Yes| RemovePrefix["Remove prefix"]
StripWorkdir --> |No| KeepRel["Keep relative path"]
RemovePrefix --> ResolveRoot["Resolve workspace root"]
KeepRel --> ResolveRoot
ResolveRoot --> ComputeHost["Compute host path"]
ComputeHost --> CheckInside{"Inside workspace root?"}
CheckInside --> |No| Reject["Reject: out-of-scope access"]
CheckInside --> |Yes| SymlinkCheck["Resolve realpath ancestors"]
SymlinkCheck --> EscapeFound{"Escape detected?"}
EscapeFound --> |Yes| RejectSymlink["Reject: symlink escape"]
EscapeFound --> |No| ReturnPaths["Return hostPath, relativePosix, containerPath"]
```

**Diagram sources**
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)

**Section sources**
- [workspace-paths.ts:11-173](file://app/lib/.server/runtime/workspace-paths.ts#L11-L173)

### File System Operations with Safety Checks
- Create folder/file:
  - Computes relative path from the WebContainer workdir and creates recursively.
  - Updates in-memory file map and logs success.
- Delete file/folder:
  - Removes file or recursively removes folder.
  - Tracks deleted paths, updates file map, clears modified state, and persists deletions.
- Error handling:
  - Each operation catches errors, logs them, and rethrows for caller handling.

```mermaid
flowchart TD
OpStart(["Operation start"]) --> RelPath["Compute relative path"]
RelPath --> Valid{"Valid relative path?"}
Valid --> |No| ThrowError["Throw invalid path error"]
Valid --> |Yes| DoOp["Create/Delete via WebContainer FS"]
DoOp --> UpdateMap["Update file map"]
UpdateMap --> TrackDeleted{"Delete operation?"}
TrackDeleted --> |Yes| AddToSet["Add to deleted paths set"]
TrackDeleted --> |No| SkipTrack["Skip"]
AddToSet --> Persist["Persist deleted paths"]
SkipTrack --> LogSuccess["Log success"]
Persist --> LogSuccess
LogSuccess --> OpEnd(["Operation end"])
```

**Diagram sources**
- [files-store.ts:830-955](file://app/lib/stores/files.ts#L830-L955)

**Section sources**
- [files-store.ts:830-955](file://app/lib/stores/files.ts#L830-L955)

### Workspace Snapshot Creation, Manifest Generation, and Change Tracking
- Snapshot creation:
  - Recursively walks the workspace directory.
  - Ignores symlinks and build/dependency directories.
  - Skips secret paths (e.g., `.env`, `.env.*`, certificate extensions, continuation metadata).
  - Reads file contents, detects binary via zero-byte presence, encodes binary as base64.
  - Computes per-file SHA-256 revisions and tracks total bytes.
  - Marks manifest incomplete when exceeding file count or total byte limits.
- Manifest generation:
  - Filters entries without valid relative paths or revisions.
  - Sorts files lexicographically for deterministic ordering.
- Change tracking:
  - Revision maps compare base/local/server states.
  - Detects one-sided changes and both-modified or delete/modify races.

```mermaid
flowchart TD
WalkStart(["Walk workspace root"]) --> EntryLoop["For each entry"]
EntryLoop --> SkipChecks{"Symlink or ignored dir?"}
SkipChecks --> |Yes| NextEntry["Skip entry"]
SkipChecks --> |No| TypeCheck{"Directory or file?"}
TypeCheck --> |Directory| Recurse["Recurse into directory"]
TypeCheck --> |File| SecretCheck{"Secret path?"}
SecretCheck --> |Yes| NextEntry
SecretCheck --> |No| SizeCheck{"Exceeds limits?"}
SizeCheck --> |Yes| MarkIncomplete["Mark manifest incomplete"]
SizeCheck --> |No| ReadFile["Read file buffer"]
ReadFile --> BinaryDetect["Detect binary"]
BinaryDetect --> EncodeContent["Encode content"]
EncodeContent --> AddRevision["Add revision and size"]
AddRevision --> NextEntry
Recurse --> NextEntry
NextEntry --> End(["Build manifest"])
```

**Diagram sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation-contract.ts:73-81](file://shared/workspace-continuation-contract.ts#L73-L81)

**Section sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation-contract.ts:73-81](file://shared/workspace-continuation-contract.ts#L73-L81)

### Workspace Continuation Synchronization, Conflict Resolution, and Merge Strategies
- Planning algorithm:
  - Builds revision maps for base, local, and server manifests.
  - Iterates all unique paths and determines whether local or server changed relative to base.
  - Records conflicts when both sides changed and differ, including delete/modify races.
- Push workflow:
  - Validates incoming snapshot paths and sizes.
  - Re-reads server snapshot and replans before writing.
  - Projects final workspace size using directory size computation and rejects if over limit.
  - Writes files atomically using temporary files and renames; deletes only when manifest is complete.
  - Backs up existing files and restores on failure.
- Desktop synchronization:
  - Fetches server snapshot, plans, pushes local snapshot, receives final snapshot.
  - Applies server-only changes locally and computes delete paths based on completeness.
  - Verifies convergence and persists binding with updated base manifest.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "Server Runtime"
participant Planner as "Planning Algorithm"
participant FS as "File System"
Client->>Server : pushWorkspaceContinuation(localSnapshot, baseManifest)
Server->>Server : validateContinuationSnapshot()
Server->>FS : readWorkspaceContinuationSnapshot()
Server->>Planner : planWorkspaceContinuation(base, local, server)
Planner-->>Server : conflicts, localChanged, serverChanged
alt Conflicts
Server-->>Client : Error with code WORKSPACE_CONFLICT
else No conflicts
Server->>FS : computeDirectorySizeBytes()
Server->>FS : atomic write + backups
Server-->>Client : appliedPaths + final snapshot
end
```

**Diagram sources**
- [workspace-continuation.ts:133-218](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L218)
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

**Section sources**
- [workspace-continuation.ts:133-218](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L218)
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [electron-main-index.ts:230-330](file://electron/main/index.ts#L230-L330)

### Backup and Recovery Procedures, Version Management, and Migration Support
- Repository import workspace management:
  - Reads manifest per workspace and lists summaries including file counts, total bytes, and manifest revision.
  - Rollback procedure:
    - Finds previous rollback directory candidates sorted newest first.
    - Swaps active workspace directory with a temporary swap directory.
    - Renames previous directory to active location and cleans up swap.
    - On failure, attempts to restore original directory.
  - Cleanup removes both active workspace and associated rollback directory.
- Continuation binding:
  - Stores local workspace directory, server workspace ID, base manifest, and update timestamp.
  - Uses base manifest to detect true divergence on subsequent syncs.

```mermaid
flowchart TD
RollbackStart(["Rollback request"]) --> FindPrev["Find previous rollback directory"]
FindPrev --> Exists{"Previous exists?"}
Exists --> |No| Fail["Throw no previous version error"]
Exists --> |Yes| SwapActive["Rename active workspace to swap"]
SwapActive --> RenamePrev["Rename previous to active"]
RenamePrev --> CleanSwap["Remove swap directory"]
CleanSwap --> ReadManifest["Read rollback manifest"]
ReadManifest --> RollbackEnd(["Rollback complete"])
```

**Diagram sources**
- [repository-import-service.ts:516-555](file://app/lib/.server/runtime/repository-import-service.ts#L516-L555)

**Section sources**
- [repository-import-service.ts:460-572](file://app/lib/.server/runtime/repository-import-service.ts#L460-L572)
- [electron-main-index.ts:317-323](file://electron/main/index.ts#L317-L323)

### Large Workspace Handling, Performance Optimization, and Memory Management
- Limits:
  - Maximum number of files included in a snapshot.
  - Maximum total bytes across all files.
  - Maximum per-file size.
- Streaming and early exit:
  - Walk stops adding files once limits are reached and marks manifest incomplete.
  - Directory size computation supports early termination when exceeding a threshold.
- Binary handling:
  - Detects binary content and encodes as base64 to avoid corruption.
- Memory safety:
  - Validates incoming snapshots and rejects oversized or duplicate paths.
  - Computes projected size before applying changes to prevent unbounded growth.

```mermaid
flowchart TD
Start(["Snapshot creation"]) --> Init["Initialize totals and flags"]
Init --> Loop["Iterate entries"]
Loop --> LimitCheck{"Files or bytes exceeded?"}
LimitCheck --> |Yes| Incomplete["Mark incomplete and stop adding"]
LimitCheck --> |No| Process["Process file"]
Process --> SizeLimit{"Per-file size OK?"}
SizeLimit --> |No| Skip["Skip and mark incomplete"]
SizeLimit --> |Yes| Add["Add to files and revisions"]
Add --> Loop
Incomplete --> Loop
Skip --> Loop
Loop --> Done(["Return snapshot and manifest"])
```

**Diagram sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-paths.ts:137-173](file://app/lib/.server/runtime/workspace-paths.ts#L137-L173)

**Section sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-paths.ts:137-173](file://app/lib/.server/runtime/workspace-paths.ts#L137-L173)

## Dependency Analysis
Key dependencies and relationships:

- Path utilities depend on Node `fs` and `path`.
- Continuation runtime depends on path utilities and shared contract.
- Electron main process depends on continuation runtime and shared contract for planning.
- Repository import service depends on path utilities and Node `fs`.
- UI file store depends on WebContainer FS and logging utilities.

```mermaid
graph LR
Paths["workspace-paths.ts"] --> Continuation["workspace-continuation.ts"]
Contract["workspace-continuation-contract.ts"] --> Continuation
Continuation --> ElectronMain["electron/main/index.ts"]
RepoImport["repository-import-service.ts"] --> Paths
FilesStore["app/lib/stores/files.ts"] --> Continuation
```

**Diagram sources**
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [electron-main-index.ts:230-330](file://electron/main/index.ts#L230-L330)
- [repository-import-service.ts:460-572](file://app/lib/.server/runtime/repository-import-service.ts#L460-L572)
- [files-store.ts:830-955](file://app/lib/stores/files.ts#L830-L955)

**Section sources**
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [electron-main-index.ts:230-330](file://electron/main/index.ts#L230-L330)
- [repository-import-service.ts:460-572](file://app/lib/.server/runtime/repository-import-service.ts#L460-L572)
- [files-store.ts:830-955](file://app/lib/stores/files.ts#L830-L955)

## Performance Considerations
- Enforce strict limits on snapshot size and file count to prevent memory spikes.
- Use binary detection and base64 encoding to avoid corrupting non-text files.
- Perform projected size calculations before applying changes to avoid unbounded disk growth.
- Skip ignored directories and symlinks during snapshot walks to reduce I/O overhead.
- Use atomic writes and temporary files to minimize partial writes and improve reliability.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and diagnostics:

- Out-of-scope path access:
  - Ensure requested paths resolve strictly within the workspace root.
- Symlink escape detected:
  - Verify symlink targets remain inside the workspace root.
- Secret file inclusion:
  - Confirm `.env`, `.env.*`, certificate files, and continuation metadata are excluded.
- Oversized snapshot:
  - Reduce file count or total bytes; ensure per-file sizes are within limits.
- Duplicate paths in snapshot:
  - Normalize and deduplicate relative paths before sending.
- Workspace conflict:
  - Review base/local/server revisions; resolve divergent edits or delete/modify races before syncing.
- Rollback failures:
  - Check availability of previous rollback directories and ensure swap directory operations succeed.

**Section sources**
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:133-218](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L218)
- [phase5-workspace-continuation.spec.ts:1-40](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L40)
- [phase5-workspace-continuation-server.spec.ts:1-85](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L1-L85)

## Conclusion
Local workspace management in this project emphasizes secure path resolution, strict validation, and conflict-aware synchronization. Snapshots are bounded and validated, manifests are content-hashed for reliable change detection, and the push workflow ensures atomicity and rollback safety. Desktop synchronization integrates with server-side planning to converge local and remote states while protecting secrets and respecting size limits. Repository import workflows provide robust listing, rollback, and cleanup capabilities. For large workspaces, limits and early-exit strategies help maintain performance and memory stability.

[No sources needed since this section summarizes without analyzing specific files]