# Workspace Snapshots & Manifests

<cite>
**Referenced Files in This Document**
- [workspace-continuation-contract.ts](file://shared/workspace-continuation-contract.ts)
- [workspace-continuation.ts](file://app/lib/.server/runtime/workspace-continuation.ts)
- [workspace-paths.ts](file://app/lib/.server/runtime/workspace-paths.ts)
- [chat-snapshot.ts](file://app/lib/persistence/chat-snapshot.ts)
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
This document explains how workspace snapshots are created, how manifests are generated, and how changes are compared and applied safely. It covers:
- Workspace scanning algorithms and file enumeration
- Metadata collection including revisions, sizes, and binary detection
- Manifest structure and versioning
- Snapshot comparison, diff calculation, and conflict detection
- State serialization, backup creation, and recovery procedures
- Incremental updates and storage optimization
- Examples of manifest formats and integration patterns with the continuation system

## Project Structure
The snapshot and manifest logic is split between a shared contract (types and algorithms), server-side runtime (scanning, validation, application), path utilities (safe resolution and size computation), and persistence helpers for chat snapshots and tree building.

```mermaid
graph TB
subgraph "Shared Contract"
A["workspace-continuation-contract.ts"]
end
subgraph "Server Runtime"
B["workspace-continuation.ts"]
C["workspace-paths.ts"]
end
subgraph "Persistence"
D["chat-snapshot.ts"]
end
subgraph "Tests"
E["phase5-workspace-continuation.spec.ts"]
F["phase5-workspace-continuation-server.spec.ts"]
end
A --> B
C --> B
B --> D
E --> A
F --> B
```

**Diagram sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [chat-snapshot.ts:1-168](file://app/lib/persistence/chat-snapshot.ts#L1-L168)
- [phase5-workspace-continuation.spec.ts:1-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L57)
- [phase5-workspace-continuation-server.spec.ts:70-85](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L70-L85)

**Section sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [chat-snapshot.ts:1-168](file://app/lib/persistence/chat-snapshot.ts#L1-L168)

## Core Components
- Shared contract defines types and core algorithms for manifests, normalization, secret filtering, and continuation planning.
- Server runtime implements scanning, validation, and safe application of snapshots to the workspace.
- Path utilities provide safe path resolution and directory size computation.
- Persistence helpers build filesystem trees from serialized snapshots and manage chat-related snapshots.

Key responsibilities:
- Scanning: recursive traversal with limits and filters
- Metadata: SHA-256 revision, size, binary flag
- Manifest: versioned, sorted, complete/incomplete marker
- Comparison: base/local/server revision maps to detect conflicts
- Application: atomic writes with rollback on failure

**Section sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [chat-snapshot.ts:1-168](file://app/lib/persistence/chat-snapshot.ts#L1-L168)

## Architecture Overview
The snapshot lifecycle consists of:
1. Scanning the workspace to enumerate files and compute metadata
2. Building a manifest that records each file’s relative path, revision hash, size, and binary flag
3. Validating incoming snapshots for safety and size constraints
4. Planning an incremental update by comparing base, local, and server manifests
5. Applying only changed files atomically with backups and rollback support

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "workspace-continuation.ts"
participant Paths as "workspace-paths.ts"
participant FS as "Filesystem"
participant Contract as "workspace-continuation-contract.ts"
Client->>Server : readWorkspaceContinuationSnapshot(workspaceDir)
Server->>FS : readdir + stat + readFile
Server->>Contract : createWorkspaceManifest(revisions, complete)
Server-->>Client : {manifest, files}
Client->>Server : pushWorkspaceContinuation({baseManifest, localSnapshot})
Server->>Contract : planWorkspaceContinuation({base, local, server})
Server->>Paths : resolveSafeWorkspacePath()
Server->>FS : write temp + rename (atomic)
Server-->>Client : {snapshot, appliedPaths}
```

**Diagram sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [workspace-continuation-contract.ts:73-123](file://shared/workspace-continuation-contract.ts#L73-L123)

## Detailed Component Analysis

### Manifest Structure and Versioning
- Manifest fields:
  - version: fixed constant indicating schema version
  - complete: boolean indicating whether the scan was fully completed or truncated due to limits
  - files: array of file entries sorted by relative path
- File entry fields:
  - relativePath: normalized POSIX path without leading slashes or backslashes
  - revision: SHA-256 hex digest of file contents
  - size: byte length of file content
  - isBinary: true if file contains null bytes

Versioning ensures forward compatibility; clients can ignore unknown fields while older servers can still process known fields.

```mermaid
classDiagram
class WorkspaceManifest {
+number version
+boolean complete
+WorkspaceFileRevision[] files
}
class WorkspaceFileRevision {
+string relativePath
+string revision
+number size
+boolean isBinary
}
WorkspaceManifest "1" o--> "*" WorkspaceFileRevision : "files"
```

**Diagram sources**
- [workspace-continuation-contract.ts:1-14](file://shared/workspace-continuation-contract.ts#L1-L14)
- [workspace-continuation-contract.ts:73-81](file://shared/workspace-continuation-contract.ts#L73-L81)

**Section sources**
- [workspace-continuation-contract.ts:1-14](file://shared/workspace-continuation-contract.ts#L1-L14)
- [workspace-continuation-contract.ts:73-81](file://shared/workspace-continuation-contract.ts#L73-L81)

### Workspace Scanning Algorithm and File Enumeration
Scanning walks the workspace root recursively:
- Ignores symbolic links and configured directories (e.g., node_modules, .git, dist)
- Skips secret paths (e.g., .env, *.pem, *.key, *.p12, *.pfx, internal continuation files)
- Enforces per-file and total size limits; sets complete=false when limits are hit
- Detects binary files by presence of null bytes
- Computes SHA-256 revision for each file and accumulates size metadata

```mermaid
flowchart TD
Start(["Start walk(root)"]) --> ReadDir["Read directory entries"]
ReadDir --> ForEach{"For each entry"}
ForEach --> |Link or ignored| NextEntry["Skip entry"] --> ForEach
ForEach --> |Directory| Recurse["Recurse into directory"] --> ForEach
ForEach --> |File| CheckSecret{"Is secret path?"}
CheckSecret --> |Yes| NextEntry
CheckSecret --> |No| Stat["Stat file"]
Stat --> SizeOK{"Size within limits?"}
SizeOK --> |No| MarkIncomplete["Set complete=false"] --> NextEntry
SizeOK --> |Yes| Read["Read file buffer"]
Read --> Binary["Detect binary via null bytes"]
Binary --> Collect["Collect content + revision + size"]
Collect --> NextEntry
NextEntry --> End(["End walk"])
```

**Diagram sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation-contract.ts:125-142](file://shared/workspace-continuation-contract.ts#L125-L142)

**Section sources**
- [workspace-continuation.ts:25-89](file://app/lib/.server/runtime/workspace-continuation.ts#L25-L89)
- [workspace-continuation-contract.ts:125-142](file://shared/workspace-continuation-contract.ts#L125-L142)

### Metadata Collection and Revision Hashing
- Each file’s content is hashed using SHA-256 to produce a stable revision string
- Size is recorded in bytes
- Binary detection uses null-byte presence
- Manifest files are filtered to ensure both relativePath and revision exist, then sorted lexicographically by relativePath

```mermaid
flowchart TD
Buffer["Buffer from file"] --> Hash["SHA-256(buffer) -> hex"]
Buffer --> Size["buffer.byteLength"]
Buffer --> Binary{"Contains 0x00?"}
Binary --> |Yes| SetBinary["isBinary = true"]
Binary --> |No| SetText["isBinary = false"]
Hash --> Entry["{relativePath, revision, size, isBinary}"]
Size --> Entry
SetBinary --> Entry
SetText --> Entry
```

**Diagram sources**
- [workspace-continuation.ts:21-23](file://app/lib/.server/runtime/workspace-continuation.ts#L21-L23)
- [workspace-continuation.ts:69-82](file://app/lib/.server/runtime/workspace-continuation.ts#L69-L82)
- [workspace-continuation-contract.ts:73-81](file://shared/workspace-continuation-contract.ts#L73-L81)

**Section sources**
- [workspace-continuation.ts:21-23](file://app/lib/.server/runtime/workspace-continuation.ts#L21-L23)
- [workspace-continuation.ts:69-82](file://app/lib/.server/runtime/workspace-continuation.ts#L69-L82)
- [workspace-continuation-contract.ts:73-81](file://shared/workspace-continuation-contract.ts#L73-L81)

### Snapshot Comparison, Diff Calculation, and Conflict Detection
Comparison uses three manifests:
- base: previous authoritative state
- local: client’s proposed state
- server: current server state

Algorithm:
- Build revision maps for base, local, server
- Iterate over union of all paths
- Determine if local or server changed relative to base
- If both changed and revisions differ, record a conflict
- Classify conflict reason:
  - delete-modify: one side deleted while other modified
  - both-modified: both sides edited with different revisions

```mermaid
flowchart TD
Start(["planWorkspaceContinuation"]) --> Maps["Build revision maps"]
Maps --> Union["Union of all paths"]
Union --> Loop{"For each path"}
Loop --> BaseRev["base.get(path)"]
Loop --> LocalRev["local.get(path)"]
Loop --> ServerRev["server.get(path)"]
BaseRev --> Changed{"Local changed?"}
LocalRev --> Changed
ServerRev --> Changed
Changed --> |Yes| AddLocal["Add to localChanged"]
Changed --> |No| SkipLocal["Skip"]
Changed --> |Yes| SrvChanged{"Server changed?"}
SrvChanged --> |Yes| Both["Both changed"]
SrvChanged --> |No| SkipSrv["Skip"]
Both --> Conflict{"Revisions differ?"}
Conflict --> |Yes| Record["Record conflict with reason"]
Conflict --> |No| Done["No conflict"]
Record --> Next["Next path"]
Done --> Next
SkipLocal --> Next
SkipSrv --> Next
Next --> End(["Return plan"])
```

**Diagram sources**
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

**Section sources**
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [phase5-workspace-continuation.spec.ts:14-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L14-L57)

### Snapshot Validation and Secret Filtering
Validation ensures:
- Relative paths are normalized and valid
- No duplicate paths
- Secrets are excluded (.env*, *.pem, *.key, *.p12, *.pfx, internal continuation.json)
- Per-file size limit enforced
- Total size limit enforced
- Revisions recomputed from provided content

```mermaid
flowchart TD
Input["Incoming snapshot.files"] --> Normalize["normalizeWorkspaceRelativePath"]
Normalize --> Secret{"isSecretWorkspacePath?"}
Secret --> |Yes| Reject["Throw error"]
Secret --> |No| Seen{"Seen path?"}
Seen --> |Yes| RejectDup["Throw duplicate error"]
Seen --> |No| Decode["Decode content (base64 or utf8)"]
Decode --> SizeCheck{"Per-file size OK?"}
SizeCheck --> |No| RejectSize["Throw size error"]
SizeCheck --> |Yes| Rev["Compute revision + size"]
Rev --> Accumulate["Accumulate revisions"]
Accumulate --> Total["Sum total bytes"]
Total --> Limit{"Total size OK?"}
Limit --> |No| RejectTotal["Throw total size error"]
Limit --> |Yes| Output["Return validated snapshot + manifest"]
```

**Diagram sources**
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [workspace-continuation-contract.ts:125-142](file://shared/workspace-continuation-contract.ts#L125-L142)

**Section sources**
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [workspace-continuation-contract.ts:125-142](file://shared/workspace-continuation-contract.ts#L125-L142)

### Safe Path Resolution and Directory Size Computation
- resolveSafeWorkspacePath normalizes input, strips container workdir prefix, resolves host path, and enforces containment within workspace root
- Symlink escape defense checks realpath ancestors to prevent escaping via symlinks
- computeDirectorySizeBytes recursively sums file sizes, skipping symlinks, and supports early stop at a byte threshold

```mermaid
flowchart TD
Input["requestedPath"] --> Normalize["Normalize and strip prefixes"]
Normalize --> Resolve["Resolve hostPath under workspaceRoot"]
Resolve --> Contain{"hostPath inside root?"}
Contain --> |No| Error["Throw out-of-range error"]
Contain --> |Yes| Realpath["realpathSync(rootResolved)"]
Realpath --> Probe["Probe ancestor realpaths"]
Probe --> Escape{"Any ancestor escapes root?"}
Escape --> |Yes| SymlinkError["Throw symlink escape error"]
Escape --> |No| Return["Return {hostPath, relativePosix, containerPath}"]
```

**Diagram sources**
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [workspace-paths.ts:137-172](file://app/lib/.server/runtime/workspace-paths.ts#L137-L172)

**Section sources**
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [workspace-paths.ts:137-172](file://app/lib/.server/runtime/workspace-paths.ts#L137-L172)

### Snapshot Application with Backups and Recovery
Application flow:
- Validate local snapshot
- Read current server snapshot
- Plan incremental changes
- Compute projected workspace size before applying
- Create backups of existing files
- Write new files atomically using temp files and rename
- On failure, restore backups and throw error
- Return updated snapshot and list of applied paths

```mermaid
sequenceDiagram
participant Caller as "Caller"
participant Apply as "pushWorkspaceContinuation"
participant Validate as "validateContinuationSnapshot"
participant Plan as "planWorkspaceContinuation"
participant Paths as "resolveSafeWorkspacePath"
participant FS as "Filesystem"
Caller->>Apply : {workspaceDir, baseManifest, localSnapshot}
Apply->>Validate : validate(localSnapshot)
Validate-->>Apply : validated snapshot
Apply->>Plan : plan(base, local, server)
Plan-->>Apply : plan.localChanged
Apply->>Paths : resolveSafeWorkspacePath()
Apply->>FS : read existing files (backups)
Apply->>FS : write temp + rename (atomic)
FS-->>Apply : success or error
Apply->>FS : on error, restore backups
Apply-->>Caller : {snapshot, appliedPaths}
```

**Diagram sources**
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

**Section sources**
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)
- [phase5-workspace-continuation-server.spec.ts:70-85](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L70-L85)

### Chat Snapshot Tree Building and Restoration
- buildSnapshotTree converts a flat map of file entries into a nested FileSystemTree suitable for virtual environments
- Handles folder markers and decodes binary content from base64
- Validates paths to prevent traversal attacks
- Returns restoredFiles mapping for further processing

```mermaid
flowchart TD
Entries["entries: [filePath, value]"] --> Split["Split relativePath into segments"]
Split --> Traverse["Traverse/create directory nodes"]
Traverse --> Type{"value.type == 'folder'?"}
Type --> |Yes| Folder["Create directory node"]
Type --> |No| File["Create file node with contents"]
File --> Restore["Map to restoredFiles[workdirPrefix + path]"]
Folder --> Restore
Restore --> Result["{tree, restoredFiles}"]
```

**Diagram sources**
- [chat-snapshot.ts:117-167](file://app/lib/persistence/chat-snapshot.ts#L117-L167)

**Section sources**
- [chat-snapshot.ts:117-167](file://app/lib/persistence/chat-snapshot.ts#L117-L167)

## Dependency Analysis
- workspace-continuation.ts depends on:
  - workspace-continuation-contract.ts for types and algorithms
  - workspace-paths.ts for safe path resolution and size computation
- Tests depend on shared contract functions and server runtime behavior

```mermaid
graph LR
Contract["workspace-continuation-contract.ts"] --> Runtime["workspace-continuation.ts"]
Paths["workspace-paths.ts"] --> Runtime
Runtime --> Persistence["chat-snapshot.ts"]
Tests["phase5-workspace-continuation.spec.ts"] --> Contract
ServerTests["phase5-workspace-continuation-server.spec.ts"] --> Runtime
```

**Diagram sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [chat-snapshot.ts:1-168](file://app/lib/persistence/chat-snapshot.ts#L1-L168)
- [phase5-workspace-continuation.spec.ts:1-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L57)
- [phase5-workspace-continuation-server.spec.ts:70-85](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L70-L85)

**Section sources**
- [workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [workspace-continuation.ts:1-218](file://app/lib/.server/runtime/workspace-continuation.ts#L1-L218)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [chat-snapshot.ts:1-168](file://app/lib/persistence/chat-snapshot.ts#L1-L168)
- [phase5-workspace-continuation.spec.ts:1-57](file://tests/unit/phase5-workspace-continuation.spec.ts#L1-L57)
- [phase5-workspace-continuation-server.spec.ts:70-85](file://tests/unit/phase5-workspace-continuation-server.spec.ts#L70-L85)

## Performance Considerations
- Limits protect against large payloads:
  - MAX_FILES caps number of files
  - MAX_TOTAL_BYTES caps total bytes
  - MAX_FILE_BYTES caps individual file size
- Binary detection avoids expensive encoding decisions by checking for null bytes
- Atomic writes reduce risk of partial states
- Early termination during scanning and size computation prevents unnecessary I/O
- Sorting manifest files ensures deterministic output for caching and diffs

Recommendations:
- Keep workspace clean of large binaries to stay within limits
- Use incremental updates to minimize transfer size
- Monitor complete flag to handle truncated scans gracefully

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Conflicts detected:
  - Both sides modified or delete/modify race conditions
  - Review plan.conflicts and reconcile changes manually
- Snapshot rejected due to secrets:
  - Ensure no .env, *.pem, *.key, *.p12, *.pfx, or internal continuation files are included
- Duplicate paths or invalid paths:
  - Normalize paths and remove duplicates before sending
- Size exceeded:
  - Reduce file count or total bytes; consider excluding large assets
- Path traversal or symlink escape:
  - Ensure requested paths are within workspace root and do not escape via symlinks

Operational tips:
- Always pass baseManifest to enable accurate change detection
- Inspect appliedPaths to confirm which files were written
- On errors, backups are automatically restored; verify workspace integrity afterward

**Section sources**
- [workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [workspace-continuation.ts:91-131](file://app/lib/.server/runtime/workspace-continuation.ts#L91-L131)
- [workspace-continuation.ts:133-217](file://app/lib/.server/runtime/workspace-continuation.ts#L133-L217)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)

## Conclusion
The workspace snapshot and manifest system provides a robust, secure, and efficient mechanism for enumerating files, computing stable revisions, validating inputs, planning incremental updates, and applying changes atomically. The design emphasizes safety through secret filtering, path containment, size limits, and conflict detection, while supporting versioned manifests and deterministic ordering for reliable comparisons and integrations.

[No sources needed since this section summarizes without analyzing specific files]