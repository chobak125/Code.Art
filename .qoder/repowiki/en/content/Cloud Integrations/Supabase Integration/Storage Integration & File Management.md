# Storage Integration & File Management

<cite>
**Referenced Files in This Document**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [files.ts](file://app/lib/stores/files.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [useGit.ts](file://app/lib/hooks/useGit.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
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
This document explains the file management and storage integration capabilities present in the codebase. It focuses on how files are uploaded, downloaded, organized, and persisted within the runtime environment, including chunked uploads, workspace isolation, and filesystem operations exposed via API routes and services. While Supabase-specific storage is not directly implemented here, the repository provides robust patterns for secure file handling that can be adapted to integrate with external storage backends such as Supabase Storage.

## Project Structure
The relevant parts of the application implement a layered approach:
- API routes define request schemas and orchestrate actions.
- Server-side services handle persistence, validation, and cleanup.
- Client components trigger file operations and provide user feedback.
- Runtime orchestrators abstract filesystem access for workspaces.

```mermaid
graph TB
subgraph "Client"
FT["FileTree.tsx"]
end
subgraph "API Layer"
RI["api.repository-import.ts"]
FS["api.runtime.fs.ts"]
end
subgraph "Server Services"
RIS["repository-import-service.ts"]
DO["docker-orchestrator.ts"]
end
subgraph "Workspace Store"
ST["files.ts"]
end
FT --> RI
FT --> FS
RI --> RIS
FS --> DO
RIS --> DO
ST --> DO
```

**Diagram sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [files.ts](file://app/lib/stores/files.ts)

**Section sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [files.ts](file://app/lib/stores/files.ts)

## Core Components
- Repository import API: Defines schemas for begin-upload, upload-chunk, and finalize-upload, enforcing size limits and encoding constraints.
- Repository import service: Manages chunked writes, metadata tracking, and TTL-based cleanup of temporary uploads.
- Runtime filesystem API: Validates requests, enforces max payload size, and delegates to the orchestrator for safe path resolution and operations.
- Workspace store: Provides create, delete, and folder operations over the virtual filesystem, tracking modifications and deletions.
- FileTree UI: Converts browser files to binary content and invokes the workspace store to persist them.
- Git hook wrapper: Normalizes read/write/mkdir calls against the webcontainer filesystem.
- Docker orchestrator: Implements safe workspace path resolution and filesystem operations (read, readdir, rm).

**Section sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [files.ts](file://app/lib/stores/files.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [useGit.ts](file://app/lib/hooks/useGit.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)

## Architecture Overview
The system implements a secure, isolated workspace model with server-side validation and controlled filesystem access. Uploads are chunked and validated before being written to disk under an owner-scoped directory. The runtime orchestrator ensures all paths are resolved safely within the workspace root.

```mermaid
sequenceDiagram
participant UI as "FileTree.tsx"
participant API as "api.repository-import.ts"
participant SVC as "repository-import-service.ts"
participant ORC as "docker-orchestrator.ts"
UI->>API : "begin-upload" {uploadId, workspaceId, source, files}
API-->>UI : "accepted"
loop For each chunk
UI->>API : "upload-chunk" {uploadId, relativePath, chunkIndex, totalChunks, contentBase64}
API->>SVC : "persistChunk(...)"
SVC->>ORC : "ensureWorkspaceDir(...) + fsWriteFile(...)"
ORC-->>SVC : "ok"
SVC-->>API : "ok"
API-->>UI : "chunk accepted"
end
UI->>API : "finalize-upload" {uploadId}
API-->>UI : "finalized"
```

**Diagram sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)

## Detailed Component Analysis

### Chunked Upload Pipeline
- Request schemas enforce:
  - uploadId format and length
  - workspaceId format and length
  - per-chunk contentBase64 size limit
  - total number of files and chunks
- Service logic:
  - Creates per-file directories and part files
  - Prevents re-uploading differing chunk content
  - Writes metadata describing relativePath and totalChunks
  - Cleans up stale uploads based on TTL

```mermaid
flowchart TD
Start(["Begin Upload"]) --> Validate["Validate Schemas<br/>size/format checks"]
Validate --> |Invalid| Err["Return 400"]
Validate --> |Valid| Chunks["Receive Chunks"]
Chunks --> Persist["Persist Part File<br/>and Update Metadata"]
Persist --> Recheck{"Re-upload Same Content?"}
Recheck --> |No| Block["Reject Different Content"]
Recheck --> |Yes| Allow["Allow Idempotent Write"]
Allow --> NextChunk["Next Chunk"]
Block --> Err
NextChunk --> Finalize["Finalize Upload"]
Finalize --> Cleanup["TTL Cleanup"]
Cleanup --> End(["Done"])
```

**Diagram sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)

**Section sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)

### Runtime Filesystem API
- Enforces allowed HTTP methods and validates JSON payloads with a maximum byte size.
- Delegates to the orchestrator for safe path resolution and filesystem operations.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.runtime.fs.ts"
participant Orchestrator as "docker-orchestrator.ts"
Client->>Route : "POST /api/runtime/fs"
Route->>Route : "validate method + parse body (maxBytes)"
Route->>Orchestrator : "fsReadFile / fsReaddir / fsRm ..."
Orchestrator-->>Route : "result or error"
Route-->>Client : "JSON response"
```

**Diagram sources**
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)

**Section sources**
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)

### Workspace Store Operations
- Create file:
  - Resolves relative path inside the webcontainer workdir
  - Creates directories recursively if needed
  - Supports both text and binary content
  - Tracks modified files and updates internal state
- Delete file/folder:
  - Removes entries from the virtual filesystem
  - Updates deleted paths and persists deletion state
  - Cleans up modified state for removed items

```mermaid
classDiagram
class FilesStore {
+createFile(filePath, content) Promise~bool~
+createFolder(folderPath) Promise~bool~
+deleteFile(filePath) Promise~bool~
+deleteFolder(folderPath) Promise~bool~
-#modifiedFiles Map
-#deletedPaths Set
-#persistDeletedPaths() void
}
```

**Diagram sources**
- [files.ts](file://app/lib/stores/files.ts)

**Section sources**
- [files.ts](file://app/lib/stores/files.ts)

### FileTree UI Integration
- Converts selected files to Uint8Array
- Invokes workspace store to create files
- Shows success/error toasts and logs errors

```mermaid
sequenceDiagram
participant User as "User"
participant FT as "FileTree.tsx"
participant Store as "files.ts"
User->>FT : "Select files"
FT->>FT : "Convert to Uint8Array"
FT->>Store : "createFile(path, bytes)"
Store-->>FT : "success/failure"
FT-->>User : "Toast message"
```

**Diagram sources**
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [files.ts](file://app/lib/stores/files.ts)

**Section sources**
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [files.ts](file://app/lib/stores/files.ts)

### Git Hook Wrapper
- Normalizes read/write/mkdir calls against the webcontainer filesystem
- Handles encoding for text vs binary data
- Records changes when recording mode is enabled

```mermaid
flowchart TD
A["writeFile(path, data, options)"] --> B{"data instanceof Uint8Array?"}
B --> |Yes| C["markWorkspaceUsed()"]
C --> D["webcontainer.fs.writeFile(relativePath, data)"]
B --> |No| E["encoding = options?.encoding || 'utf8'"]
E --> F["markWorkspaceUsed()"]
F --> G["webcontainer.fs.writeFile(relativePath, data, encoding)"]
D --> H["return result"]
G --> H
```

**Diagram sources**
- [useGit.ts](file://app/lib/hooks/useGit.ts)

**Section sources**
- [useGit.ts](file://app/lib/hooks/useGit.ts)

### Docker Orchestrator Filesystem Abstraction
- Ensures workspace directory exists and resolves host paths safely
- Reads files into base64 strings with size metadata
- Lists directory entries with type flags
- Removes files/directories with optional recursive/force options

```mermaid
classDiagram
class DockerOrchestrator {
+fsReadFile(ownerKey, workspaceId, targetPath, env) Promise~{contentBase64,size}~
+fsReaddir(ownerKey, workspaceId, targetPath, env) Promise~Array~
+fsRm(ownerKey, workspaceId, targetPath, options, env) Promise~void~
-ensureWorkspaceDir(ownerKey, workspaceId, env) Promise~string~
-resolveSafeWorkspacePath(root, targetPath) string
}
```

**Diagram sources**
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)

**Section sources**
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)

## Dependency Analysis
- API routes depend on server services for business logic and validation.
- Services depend on the orchestrator for safe filesystem operations.
- Client components depend on the API layer and workspace store for user interactions.

```mermaid
graph LR
FT["FileTree.tsx"] --> RI["api.repository-import.ts"]
FT --> FS["api.runtime.fs.ts"]
RI --> RIS["repository-import-service.ts"]
FS --> DO["docker-orchestrator.ts"]
RIS --> DO
ST["files.ts"] --> DO
```

**Diagram sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [files.ts](file://app/lib/stores/files.ts)

**Section sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [files.ts](file://app/lib/stores/files.ts)

## Performance Considerations
- Chunked uploads reduce memory pressure and improve resilience; ensure chunk sizes align with network conditions and server limits.
- Enforce strict payload size limits at the API boundary to prevent oversized requests.
- Use base64 only when necessary; prefer binary streams where possible to avoid encoding overhead.
- Clean up temporary uploads promptly using TTL-based routines to free disk space.
- Avoid unnecessary recursive operations; validate paths and use targeted deletes.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Invalid request schema:
  - Check field formats and lengths for uploadId, workspaceId, and file arrays.
  - Ensure contentBase64 does not exceed the defined maximum.
- Payload too large:
  - Verify the request body size is within the enforced limit.
- Path resolution errors:
  - Confirm target paths resolve within the workspace root.
- Duplicate chunk rejection:
  - If a chunk differs from an existing one, the service rejects it; resend identical content.
- Stale uploads:
  - Use the cleanup routine to remove old uploads beyond the TTL window.

**Section sources**
- [api.repository-import.ts](file://app/routes/api.repository-import.ts)
- [repository-import-service.ts](file://app/lib/.server/runtime/repository-import-service.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)

## Conclusion
The codebase provides a solid foundation for secure, isolated file management with chunked uploads, strict validation, and safe filesystem operations. These patterns can be extended to integrate with external storage systems like Supabase Storage by adapting the orchestrator and service layers to call storage APIs while preserving the security and performance characteristics demonstrated here.

[No sources needed since this section summarizes without analyzing specific files]