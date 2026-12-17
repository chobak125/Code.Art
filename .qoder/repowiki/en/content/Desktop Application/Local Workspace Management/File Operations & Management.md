# File Operations & Management

<cite>
**Referenced Files in This Document**
- [files.ts](file://app/lib/stores/files.ts)
- [docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
- [workspace-paths.ts](file://app/lib/.server/runtimeworkspace-paths.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtimedocker-orchestrator.ts)
- [useGit.ts](file://app/lib/hooks/useGit.ts)
- [file-watch-events.ts](file://app/lib/stores/file-watch-events.ts)
- [chat-snapshot.ts](file://app/lib/persistence/chat-snapshot.ts)
- [path.ts](file://app/utils/path.ts)
- [fileUtils.ts](file://app/utils/fileUtils.ts)
- [workbench.ts](file://app/lib/stores/workbench.ts)
- [projectMcp.ts](file://app/lib/runtime/projectMcp.ts)
- [diff.ts](file://app/utils/diff.ts)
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
This document explains workspace file operations and management capabilities across the client, runtime gateway, and server orchestrator layers. It covers read/write with encoding handling, binary data support, directory creation with recursive options, path validation and security checks, deletion with cleanup and state synchronization, folder workflows, path resolution, workspace boundary enforcement, change tracking, modification detection, and persistence strategies. Examples and diagrams illustrate common operations, error handling patterns, and performance optimizations for large file trees.

## Project Structure
The workspace file system is accessed through multiple layers:
- Client-side store manages UI state, watchers, and local persistence of deletions and locks.
- Runtime client bridges browser calls to a server API for filesystem operations.
- Server orchestrator enforces workspace boundaries, performs safe path resolution, and executes OS-level operations.

```mermaid
graph TB
subgraph "Client"
FS["FilesStore<br/>read/write/mkdir/rm"]
WCE["DockerWorkspaceClient<br/>fs API bridge"]
FWE["File Watch Events<br/>applyFileWatchEvents"]
end
subgraph "Server"
WSP["Workspace Paths<br/>resolveSafeWorkspacePath"]
DO["Docker Orchestrator<br/>fsRead/fsWrite/fsRm/fsReaddir"]
end
FS --> WCE
WCE --> DO
DO --> WSP
FS --> FWE
```

**Diagram sources**
- [files.ts:634-682](file://app/lib/stores/files.ts#L634-L682)
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [file-watch-events.ts:10-44](file://app/lib/stores/file-watch-events.ts#L10-L44)

**Section sources**
- [files.ts:634-682](file://app/lib/stores/files.ts#L634-L682)
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [file-watch-events.ts:10-44](file://app/lib/stores/file-watch-events.ts#L10-L44)

## Core Components
- FilesStore: Browser-side state manager for files/folders, watchers, modifications, deletions, and lock state. Provides create/save/delete operations and integrates with WebContainer fs.
- DockerWorkspaceClient: Bridges browser fs calls to server endpoints, handles base64 encoding for binary content and decoding on read.
- Workspace Paths: Server-side utilities that sanitize IDs, compute host/workspace directories, and enforce strict path containment including symlink escape checks.
- Docker Orchestrator: Implements server-side fsReadFile, fsReaddir, fsRm, and size checks before writes; uses resolveSafeWorkspacePath for all paths.
- File Watch Events: Applies watcher events to update the file map efficiently, detecting binary vs text via istextorbinary.
- Chat Snapshot Builder: Reconstructs virtual file tree from persisted entries, converting base64 binary content back to Uint8Array.

Key responsibilities:
- Read/Write with encoding and binary support
- Recursive directory creation
- Path validation and security (no traversal, symlink escape defense)
- Deletion with cleanup and state sync
- Change tracking and modification detection
- Persistence of deletions and snapshots

**Section sources**
- [files.ts:54-127](file://app/lib/stores/files.ts#L54-L127)
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)
- [workspace-paths.ts:11-49](file://app/lib/.server/runtimeworkspace-paths.ts#L11-L49)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [file-watch-events.ts:10-44](file://app/lib/stores/file-watch-events.ts#L10-L44)
- [chat-snapshot.ts:117-167](file://app/lib/persistence/chat-snapshot.ts#L117-L167)

## Architecture Overview
The workspace file operations flow through a layered architecture ensuring safety and consistency:

```mermaid
sequenceDiagram
participant UI as "UI / FilesStore"
participant WC as "WebContainer FS"
participant RWC as "DockerWorkspaceClient"
participant API as "/api/runtime/fs"
participant ORC as "Docker Orchestrator"
participant WSP as "Workspace Paths"
participant OS as "Node FS"
UI->>WC : writeFile(relativePath, data)
WC-->>UI : Promise resolved
Note over UI : For server-backed mode, use RWC
UI->>RWC : readFile(targetPath, encoding?)
RWC->>API : POST { op : "readFile", path }
API->>ORC : fsReadFile(ownerKey, workspaceId, targetPath)
ORC->>WSP : resolveSafeWorkspacePath(root, targetPath)
WSP-->>ORC : { hostPath, relativePosix, containerPath }
ORC->>OS : readFile(hostPath)
OS-->>ORC : bytes
ORC-->>API : { contentBase64, size }
API-->>RWC : JSON response
RWC-->>UI : string or Uint8Array
UI->>RWC : writeFile(targetPath, data|Uint8Array)
RWC->>API : POST { op : "writeFile", path, content, isBase64 }
API->>ORC : fsWriteFile(...)
ORC->>WSP : resolveSafeWorkspacePath(...)
ORC->>OS : mkdir + writeFile
OS-->>ORC : success
ORC-->>API : ok
API-->>RWC : ok
RWC-->>UI : Promise resolved
```

**Diagram sources**
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)

## Detailed Component Analysis

### FilesStore: Create, Save, Delete, and State Sync
Responsibilities:
- Create files with recursive directory creation and binary/text handling
- Save files while tracking original content for diffs
- Delete files/folders, clean up modified state, and persist deleted paths
- Integrate with watchers to keep UI in sync

```mermaid
flowchart TD
Start(["createFile(filePath, content)"]) --> Resolve["Resolve relative path inside workdir"]
Resolve --> Valid{"Relative path valid?"}
Valid --> |No| ThrowErr["Throw EINVAL"]
Valid --> |Yes| EnsureDir["mkdir(parent, recursive=true) if needed"]
EnsureDir --> IsBinary{"content instanceof Uint8Array?"}
IsBinary --> |Yes| WriteBin["writeFile(relative, Buffer.from(content))"]
IsBinary --> |No| WriteText["writeFile(relative, content)"]
WriteBin --> UpdateState["Set file entry with base64 content and isBinary=true"]
UpdateState --> TrackModified["Track in #modifiedFiles"]
WriteText --> UpdateStateText["Set file entry with text content and isBinary=false"]
UpdateStateText --> TrackModified
TrackModified --> Log["Log created"]
Log --> End(["Return true"])
ThrowErr --> End
```

**Diagram sources**
- [files.ts:794-846](file://app/lib/stores/files.ts#L794-L846)

Key behaviors:
- Binary vs text branching ensures correct storage and UI flags
- Parent directories are created recursively when necessary
- Modified files map tracks original content for diff computation
- Errors are logged and rethrown for callers to handle

**Section sources**
- [files.ts:794-846](file://app/lib/stores/files.ts#L794-L846)

### FilesStore: Save and Modification Tracking
Responsibilities:
- Compute relative path and ensure parent directories exist
- Persist content to WebContainer fs
- Track original content for unified diff generation
- Preserve lock state during updates

```mermaid
flowchart TD
Start(["saveFile(filePath, content)"]) --> Rel["Compute relative path"]
Rel --> Valid{"Valid relative path?"}
Valid --> |No| Err["Throw EINVAL"]
Valid --> |Yes| Mkdir["mkdir(parent, recursive=true) if needed"]
Mkdir --> MarkUsed["markWorkspaceUsed()"]
MarkUsed --> Write["writeFile(relative, content)"]
Write --> Track["If not tracked, set original content in #modifiedFiles"]
Track --> Lock["Preserve current lock state"]
Lock --> Update["Update files map with new content"]
Update --> Done(["Return"])
Err --> Done
```

**Diagram sources**
- [files.ts:634-682](file://app/lib/stores/files.ts#L634-L682)

Modification detection:
- Original content stored per file enables efficient diff computation
- Diff utility chooses between unified diff or full file content based on size

**Section sources**
- [files.ts:634-682](file://app/lib/stores/files.ts#L634-L682)
- [diff.ts:17-52](file://app/utils/diff.ts#L17-L52)

### FilesStore: Delete File and Folder Cleanup
Responsibilities:
- Delete single file, remove from modified map, and persist deletion
- Delete folder recursively, remove nested entries, and persist deletion
- Synchronize UI state by updating file map and clearing unsaved references

```mermaid
flowchart TD
Start(["deleteFolder(folderPath)"]) --> Rel["Compute relative path"]
Rel --> Valid{"Valid relative path?"}
Valid --> |No| Err["Throw EINVAL"]
Valid --> |Yes| Rm["rm(relative, recursive=true)"]
Rm --> AddDel["Add folderPath to #deletedPaths"]
AddDel --> ClearEntry["Set key(folderPath) = undefined"]
ClearEntry --> Scan["Iterate all files under folderPath"]
Scan --> RemoveNested["Set keys(path)=undefined and add to #deletedPaths"]
RemoveNested --> CleanMod["Remove any modified entries for deleted files"]
CleanMod --> Persist["Persist deleted paths to localStorage"]
Persist --> Done(["Return true"])
Err --> Done
```

**Diagram sources**
- [files.ts:903-954](file://app/lib/stores/files.ts#L903-L954)

State synchronization:
- Deleted paths are persisted to localStorage to prevent reappearances after reload
- Modified files map is cleaned for deleted files
- Workbench layer also removes unsaved files under the deleted folder

**Section sources**
- [files.ts:903-954](file://app/lib/stores/files.ts#L903-L954)
- [workbench.ts:613-637](file://app/lib/stores/workbench.ts#L613-L637)

### DockerWorkspaceClient: Encoding Handling and Binary Support
Responsibilities:
- Encode binary data to base64 for transport
- Decode base64 to Uint8Array on read
- Provide optional TextDecoder for text encodings

```mermaid
sequenceDiagram
participant Client as "Client Code"
participant WCC as "DockerWorkspaceClient"
participant API as "/api/runtime/fs"
participant Serv as "Server"
Client->>WCC : writeFile(path, Uint8Array)
WCC->>WCC : encode to base64
WCC->>API : POST { op : "writeFile", contentBase64, isBase64 : true }
API-->>WCC : ok
Client->>WCC : readFile(path, encoding?)
WCC->>API : POST { op : "readFile", path }
API-->>WCC : { contentBase64 }
WCC->>WCC : decode base64 -> Uint8Array
alt encoding provided
WCC->>WCC : TextDecoder(encoding).decode(bytes)
else no encoding
WCC-->>Client : Uint8Array
end
```

**Diagram sources**
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)

Error handling:
- Errors thrown by underlying network or server operations propagate to callers
- Clients should catch and present user-friendly messages

**Section sources**
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)

### Workspace Paths: Safe Path Resolution and Security Checks
Responsibilities:
- Normalize input, strip null bytes, convert backslashes
- Handle container workdir prefix and absolute paths
- Enforce containment within workspace root
- Verify symlinks do not escape root via realpath checks

```mermaid
flowchart TD
Start(["resolveSafeWorkspacePath(workspaceRoot, requestedPath)"]) --> Norm["Normalize input<br/>strip nulls, replace backslashes, trim"]
Norm --> CheckNull{"Contains null byte?"}
CheckNull --> |Yes| ThrowNull["Throw invalid character error"]
CheckNull --> |No| StripPrefix["Strip CONTAINER_WORKDIR prefix if present"]
StripPrefix --> Abs["Strip leading slashes"]
Abs --> Dot["Normalize '.' and './' to empty"]
Dot --> Resolve["Resolve hostPath against workspaceRoot"]
Resolve --> Contain{"hostPath inside root?"}
Contain --> |No| ThrowEscape["Throw out-of-bounds error"]
Contain --> |Yes| Realpath["Resolve realpaths for root and probe ancestors"]
Realpath --> SymlinkCheck{"Any ancestor escapes root?"}
SymlinkCheck --> |Yes| ThrowSymlink["Throw symlink escape error"]
SymlinkCheck --> |No| Return["Return { hostPath, relativePosix, containerPath }"]
```

**Diagram sources**
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)

Security guarantees:
- No path traversal outside workspace root
- Symlink escape defense prevents bypassing via existing links
- Null byte rejection avoids injection-like inputs

**Section sources**
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)

### Docker Orchestrator: Server-Side Filesystem Operations
Responsibilities:
- Read files and return base64-encoded content with size
- List directory entries with type metadata
- Remove files/folders with recursive and force options
- Enforce workspace root protection and disk usage limits

```mermaid
sequenceDiagram
participant API as "API Layer"
participant ORC as "Docker Orchestrator"
participant WSP as "Workspace Paths"
participant OS as "Node FS"
API->>ORC : fsReadFile(ownerKey, workspaceId, targetPath)
ORC->>WSP : resolveSafeWorkspacePath(root, targetPath)
WSP-->>ORC : { hostPath, ... }
ORC->>OS : readFile(hostPath)
OS-->>ORC : bytes
ORC-->>API : { contentBase64, size }
API->>ORC : fsReaddir(ownerKey, workspaceId, targetPath)
ORC->>WSP : resolveSafeWorkspacePath(...)
ORC->>OS : readdir(hostPath, withFileTypes)
OS-->>ORC : entries
ORC-->>API : [{ name, isDirectory, isFile }]
API->>ORC : fsRm(ownerKey, workspaceId, targetPath, options)
ORC->>WSP : resolveSafeWorkspacePath(...)
ORC->>OS : rm(hostPath, { recursive, force })
OS-->>ORC : ok
ORC-->>API : void
```

**Diagram sources**
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)

Size enforcement:
- Before writing, computes directory size and rejects writes exceeding configured limits
- Skips symbolic links and transient files during size calculation

**Section sources**
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [workspace-paths.ts:137-172](file://app/lib/.server/runtimeworkspace-paths.ts#L137-L172)

### File Watch Events: Efficient State Updates and Binary Detection
Responsibilities:
- Apply watcher events to update the file map
- Detect binary vs text using istextorbinary
- Handle add/remove directories and files efficiently

```mermaid
flowchart TD
Start(["applyFileWatchEvents(currentFiles, events)"]) --> Loop["For each event"]
Loop --> Sanitize["Sanitize path (remove trailing slashes)"]
Sanitize --> Type{"Event type"}
Type --> |add_dir| AddDir["Set entry as folder"]
Type --> |remove_dir| RemoveDir["Delete entry and all children"]
Type --> |add_file| AddFile["Set entry as file with buffer"]
Type --> |change| Change["Update entry with buffer"]
Type --> |remove_file| RemoveFile["Delete entry"]
AddDir --> Next["Next event"]
RemoveDir --> Next
AddFile --> Next
Change --> Next
RemoveFile --> Next
Next --> Done(["Return updated file map or undefined"])
```

**Diagram sources**
- [file-watch-events.ts:10-44](file://app/lib/stores/file-watch-events.ts#L10-L44)
- [file-watch-events.ts:105-116](file://app/lib/stores/file-watch-events.ts#L105-L116)

Binary detection:
- Uses istextorbinary to determine encoding from buffer samples
- Avoids expensive copies by sharing underlying ArrayBuffer

**Section sources**
- [file-watch-events.ts:10-44](file://app/lib/stores/file-watch-events.ts#L10-L44)
- [file-watch-events.ts:105-116](file://app/lib/stores/file-watch-events.ts#L105-L116)

### Chat Snapshot Builder: Restoring Virtual File Tree
Responsibilities:
- Build a virtual file tree from persisted entries
- Validate paths and reject invalid segments
- Convert base64 binary content back to Uint8Array

```mermaid
flowchart TD
Start(["buildSnapshotTree(entries, workdir)"]) --> Iterate["For each [filePath, value]"]
Iterate --> Relative["Compute relative path from workdir"]
Relative --> Segments["Split into segments and extract name"]
Segments --> Validate{"Name valid and no '..'?"}
Validate --> |No| Throw["Throw invalid snapshot path/dir"]
Validate --> |Yes| Walk["Traverse/create directory nodes"]
Walk --> Entry{"value.type"}
Entry --> |folder| DirNode["Create directory node"]
Entry --> |file| FileNode["Create file node with contents"]
FileNode --> Decode{"isBinary?"}
Decode --> |Yes| Base64["Decode base64 to Uint8Array"]
Decode --> |No| Text["Use text content"]
Base64 --> Restore["Add to restoredFiles map"]
Text --> Restore
Restore --> End(["Return { tree, restoredFiles }"])
```

**Diagram sources**
- [chat-snapshot.ts:117-167](file://app/lib/persistence/chat-snapshot.ts#L117-L167)

**Section sources**
- [chat-snapshot.ts:117-167](file://app/lib/persistence/chat-snapshot.ts#L117-L167)

### Hooks and MCP Tools: Additional File Operations
- useGit wraps WebContainer fs operations, marking workspace usage and handling encoding for binary vs text writes.
- projectMcp enforces path containment, lock checks, and provides tools for creating folders and deleting paths with recursion.

**Section sources**
- [useGit.ts:199-242](file://app/lib/hooks/useGit.ts#L199-L242)
- [projectMcp.ts:43-71](file://app/lib/runtime/projectMcp.ts#L43-L71)
- [projectMcp.ts:325-367](file://app/lib/runtime/projectMcp.ts#L325-L367)
- [projectMcp.ts:517-555](file://app/lib/runtime/projectMcp.ts#L517-L555)

## Dependency Analysis
```mermaid
graph LR
FilesStore["FilesStore<br/>files.ts"] --> WatchEvents["applyFileWatchEvents<br/>file-watch-events.ts"]
FilesStore --> Diff["computeFileModifications<br/>diff.ts"]
FilesStore --> PathUtil["path utils<br/>path.ts"]
FilesStore --> FileUtils["ignore patterns<br/>fileUtils.ts"]
FilesStore --> Workbench["Workbench Store<br/>workbench.ts"]
DockerWSClient["DockerWorkspaceClient<br/>docker-workspace-client.ts"] --> Orchestrator["Docker Orchestrator<br/>docker-orchestrator.ts"]
Orchestrator --> WSPaths["Workspace Paths<br/>workspace-paths.ts"]
```

**Diagram sources**
- [files.ts:1-33](file://app/lib/stores/files.ts#L1-L33)
- [file-watch-events.ts:1-6](file://app/lib/stores/file-watch-events.ts#L1-L6)
- [diff.ts:1-4](file://app/utils/diff.ts#L1-L4)
- [path.ts:1-20](file://app/utils/path.ts#L1-L20)
- [fileUtils.ts:1-22](file://app/utils/fileUtils.ts#L1-L22)
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)

Coupling and cohesion:
- FilesStore depends on lightweight utilities for path and ignore patterns, keeping core logic focused on state and watchers
- DockerWorkspaceClient isolates transport concerns from business logic
- Orchestrator centralizes security and OS interactions, reducing duplication

Potential circular dependencies:
- None observed; dependencies are unidirectional from client to server utilities

External integrations:
- WebContainer fs for in-browser virtual filesystem
- Node fs for server-side operations
- istextorbinary for encoding detection

**Section sources**
- [files.ts:1-33](file://app/lib/stores/files.ts#L1-L33)
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)

## Performance Considerations
- Event batching: Watcher events are buffered to reduce UI updates during bursts.
- Efficient diff selection: Choose unified diff only when smaller than full file content.
- Directory size computation: Stop early when exceeding thresholds to avoid unnecessary scans.
- Large file search: Skip binary files and oversized files; prefer ripgrep when available.
- Recursive operations: Use recursive mkdir/rm to minimize round-trips.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid path errors: Ensure relative paths are computed correctly and do not escape workdir.
- Permission denied: Check executable flags for scripts; suggest chmod where appropriate.
- Target is a directory: Use ls to inspect and adjust commands accordingly.
- File already exists: Provide overwrite flag or choose a different filename.
- Out-of-bounds access: Validate paths with resolveSafeWorkspacePath; check symlink targets.
- Disk quota exceeded: Monitor directory sizes and reject writes beyond limits.

**Section sources**
- [action-runner.ts:930-966](file://app/lib/runtime/action-runner.ts#L930-L966)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtimeworkspace-paths.ts#L55-L135)
- [docker-orchestrator.ts:817-868](file://app/lib/.server/runtimedocker-orchestrator.ts#L817-L868)

## Conclusion
The workspace file operations combine robust client-side state management with secure server-side path resolution and filesystem controls. Encoding handling supports both text and binary data, while recursive directory operations and deletion cleanup maintain consistent UI state. Security checks prevent traversal and symlink escapes, and performance optimizations ensure scalability for large file trees. Following the patterns and safeguards described here will help implement reliable and secure file operations across the application.

[No sources needed since this section summarizes without analyzing specific files]