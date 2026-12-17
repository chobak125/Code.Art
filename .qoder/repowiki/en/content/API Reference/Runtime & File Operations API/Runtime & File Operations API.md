# Runtime & File Operations API

<cite>
**Referenced Files in This Document**
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [api.runtime.exec.ts](file://app/routes/api.runtime.exec.ts)
- [api.runtime.search.ts](file://app/routes/api.runtime.search.ts)
- [api.runtime.status.ts](file://app/routes/api.runtime.status.ts)
- [api.runtime.workspace.ts](file://app/routes/api.runtime.workspace.ts)
- [api.projects.ts](file://app/routes/api.projects.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [workspace-auth.ts](file://app/lib/.server/runtime/workspace-auth.ts)
- [workspace-paths.ts](file://app/lib/.server/runtime/workspace-paths.ts)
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
This document provides detailed API documentation for runtime and file system operations exposed by the application. It covers:
- File CRUD operations under /api/runtime/fs
- Command execution under /api/runtime/exec with streaming outputs
- Search functionality under /api/runtime/search
- Status monitoring under /api/runtime/status
- Workspace management under /api/runtime/workspace
- Project operations under /api/projects

It also explains file path handling, permission models, execution contexts, streaming behavior, and security constraints enforced by the server-side orchestrator and workspace authorization layer.

## Project Structure
The runtime APIs are implemented as React Router routes that delegate to a Docker-based workspace orchestrator. The orchestrator manages isolated containers per workspace, enforces safe path resolution, resource limits, and environment filtering.

```mermaid
graph TB
Client["Client"] --> FS["/api/runtime/fs"]
Client --> Exec["/api/runtime/exec"]
Client --> Search["/api/runtime/search"]
Client --> Status["/api/runtime/status"]
Client --> Workspace["/api/runtime/workspace"]
Client --> Projects["/api/projects"]
FS --> Auth["resolveWorkspaceOwner()"]
Exec --> Auth
Search --> Auth
Status --> Auth
Workspace --> Auth
Projects --> DB["Database Layer"]
Auth --> Orchestrator["DockerWorkspaceOrchestrator"]
Orchestrator --> Paths["Workspace Path Utilities"]
Orchestrator --> Docker["Docker Engine"]
```

**Diagram sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)
- [docker-orchestrator.ts:1-200](file://app/lib/.server/runtime/docker-orchestrator.ts#L1-L200)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)

**Section sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)
- [docker-orchestrator.ts:1-200](file://app/lib/.server/runtime/docker-orchestrator.ts#L1-L200)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)

## Core Components
- File System API (/api/runtime/fs): Validates requests, resolves workspace owner, and delegates to orchestrator methods for mkdir, writeFile, readFile, readdir, and rm. Enforces size limits and safe path resolution.
- Command Execution API (/api/runtime/exec): Requires Docker mode, validates inputs, spawns an exec session inside the container, and streams stdout/stderr as NDJSON lines. Supports request abort and port refresh triggers.
- Search API (/api/runtime/search): Resolves owner, validates query parameters, and performs search via ripgrep inside the running container or falls back to bounded Node traversal on host volume.
- Status API (/api/runtime/status): Returns runtime mode, Docker availability, tracked workspace state, ports, and resource limits.
- Workspace API (/api/runtime/workspace): Manages container lifecycle (ensure, stop, remove), refreshes ports, supports snapshot and continuation snapshots, and enforces disk quotas.
- Projects API (/api/projects): CRUD for user projects backed by the database; requires authentication when configured.

**Section sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)

## Architecture Overview
The runtime APIs follow a consistent pattern:
- Route handlers validate HTTP method and parse JSON bodies with strict schemas.
- Workspace ownership is resolved from session or local-workspace context.
- Orchestrator enforces sandboxing, path safety, environment filtering, and resource limits.
- Streaming endpoints return NDJSON payloads for real-time output.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Route Handler"
participant A as "resolveWorkspaceOwner()"
participant O as "DockerWorkspaceOrchestrator"
participant D as "Docker Engine"
C->>R : POST /api/runtime/exec {command,args,cwd,env}
R->>A : Resolve owner
A-->>R : ownerKey, isAdmin
R->>O : spawnExecInContainer(ownerKey, workspaceId, command, args, cwd, envVars)
O->>O : ensureWorkspaceContainer(), reconcile node_modules
O->>D : docker exec -i -w <cwd> <container> <cmd> [args]
D-->>O : child process with stdio
O-->>R : ChildProcess
R-->>C : ReadableStream (NDJSON : stdout/stderr/exit)
Note over R,C : On client abort, stream cancels and kills child
```

**Diagram sources**
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [docker-orchestrator.ts:1020-1096](file://app/lib/.server/runtime/docker-orchestrator.ts#L1020-L1096)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)

## Detailed Component Analysis

### File System API: /api/runtime/fs
- Method: POST
- Purpose: Create directories, write/read files, list directory entries, and remove files/directories within a workspace.
- Request body schema:
  - op: one of mkdir, writeFile, readFile, readdir, rm
  - workspaceId: string (default "default")
  - path: string (relative or container path normalization applied)
  - Additional fields per operation:
    - mkdir: recursive boolean (default true)
    - writeFile: content string, isBase64 boolean (default false)
    - rm: recursive boolean (default false), force boolean (default false)
- Response:
  - Success: { ok: true } for mutations; { contentBase64, size } for readFile; { entries } for readdir
  - Errors: 400 for invalid input, 404 for missing paths, 403 for out-of-scope paths, 500 for server errors
- Security and constraints:
  - Path resolution uses resolveSafeWorkspacePath to prevent traversal and symlink escapes.
  - writeFile enforces maxDiskMb quota by computing current directory size before writing.
  - Root directory deletion is blocked.
- Examples:
  - Write a UTF-8 file:
    - Body: { op: "writeFile", workspaceId: "ws1", path: "src/index.js", content: "<utf8-content>" }
  - Read a file:
    - Body: { op: "readFile", workspaceId: "ws1", path: "src/index.js" }
  - List directory:
    - Body: { op: "readdir", workspaceId: "ws1", path: "src" }
  - Remove recursively:
    - Body: { op: "rm", workspaceId: "ws1", path: "dist", recursive: true, force: true }

```mermaid
flowchart TD
Start(["POST /api/runtime/fs"]) --> Validate["Validate method and JSON body"]
Validate --> Owner["Resolve workspace owner"]
Owner --> Parse{"Schema valid?"}
Parse --> |No| Err400["Return 400 with validation error"]
Parse --> |Yes| Dispatch{"Operation"}
Dispatch --> |mkdir| Mkdir["Ensure workspace dir<br/>resolveSafeWorkspacePath()<br/>fs.mkdir(recursive)"]
Dispatch --> |writeFile| Write["Ensure workspace dir<br/>resolveSafeWorkspacePath()<br/>check quota<br/>fs.writeFile()"]
Dispatch --> |readFile| Read["Ensure workspace dir<br/>resolveSafeWorkspacePath()<br/>fs.readFile()<br/>return base64 + size"]
Dispatch --> |readdir| Readdir["Ensure workspace dir<br/>resolveSafeWorkspacePath()<br/>fs.readdir()"]
Dispatch --> |rm| Rm["Ensure workspace dir<br/>resolveSafeWorkspacePath()<br/>block root delete<br/>fs.rm()"]
Mkdir --> Ok["{ ok: true }"]
Write --> Ok
Read --> RespRead["{ contentBase64, size }"]
Readdir --> RespList["{ entries }"]
Rm --> Ok
Ok --> End(["Response"])
RespRead --> End
RespList --> End
Err400 --> End
```

**Diagram sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [docker-orchestrator.ts:767-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L767-L868)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)

**Section sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [docker-orchestrator.ts:767-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L767-L868)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)

### Command Execution API: /api/runtime/exec
- Method: POST
- Purpose: Execute commands inside the workspace container with optional arguments, working directory, and environment variables.
- Request body schema:
  - workspaceId: string (default "default")
  - command: string (required)
  - args: array of strings (optional, max 128)
  - cwd: string (optional, max 400)
  - env: record<string, string|number|boolean> (optional)
- Response:
  - Streaming NDJSON with Content-Type: application/x-ndjson; charset=utf-8
  - Line payloads:
    - { type: "stdout", data: string }
    - { type: "stderr", data: string }
    - { type: "exit", code: number }
- Behavior:
  - Requires Docker mode; otherwise returns 400.
  - Streams child process stdout/stderr; on close or error emits exit payload.
  - Detects listening patterns to schedule periodic port refresh.
  - Aborting the request cancels the stream and sends SIGTERM to the child.
- Environment handling:
  - Loads project .env safely into container exec.
  - Filters unsafe keys and prefixes (e.g., DOCKER_*, CODEART_*, ZARINPAL_*).
- Examples:
  - Run a script:
    - Body: { workspaceId: "ws1", command: "node", args: ["src/server.js"], cwd: "/home/project/src" }
  - With environment:
    - Body: { workspaceId: "ws1", command: "npm", args: ["run", "dev"], env: { PORT: 3000 } }

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Route Handler"
participant O as "DockerWorkspaceOrchestrator"
participant P as "ChildProcess"
C->>R : POST /api/runtime/exec
R->>R : Validate schema, check Docker mode
R->>O : spawnExecInContainer(...)
O->>O : ensureWorkspaceContainer(), reconcile node_modules
O->>P : docker exec -i -w <cwd> <container> <cmd> [args]
P-->>O : stdout/stderr events
O-->>R : enqueue NDJSON lines
R-->>C : Stream NDJSON
C->>R : Abort (client disconnect)
R->>P : kill('SIGTERM')
P-->>R : close(code)
R-->>C : Final { type : "exit", code }
```

**Diagram sources**
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [docker-orchestrator.ts:1020-1096](file://app/lib/.server/runtime/docker-orchestrator.ts#L1020-L1096)

**Section sources**
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [docker-orchestrator.ts:1020-1096](file://app/lib/.server/runtime/docker-orchestrator.ts#L1020-L1096)

### Search API: /api/runtime/search
- Method: POST
- Purpose: Search workspace files for a query with optional path scoping, result limit, and case sensitivity.
- Request body schema:
  - workspaceId: string (default "default")
  - query: string (required, max 500)
  - path: string (optional, max 400)
  - maxResults: number (1..200, default 50)
  - caseSensitive: boolean (default false)
- Response:
  - { matches: Array<{ file, line, column, text }> }
- Behavior:
  - If a container is running, attempts ripgrep inside the container for performance.
  - Falls back to bounded Node traversal on host volume if ripgrep fails or container not available.
  - Ignores symlinks and common large directories during fallback traversal.
- Examples:
  - Case-insensitive search:
    - Body: { workspaceId: "ws1", query: "useEffect", maxResults: 100 }
  - Scoped search:
    - Body: { workspaceId: "ws1", query: "TODO", path: "src/components", caseSensitive: true }

```mermaid
flowchart TD
Start(["POST /api/runtime/search"]) --> Validate["Validate method and JSON body"]
Validate --> Owner["Resolve workspace owner"]
Owner --> Query["Build search options"]
Query --> TryRG{"Running container?"}
TryRG --> |Yes| RG["Run ripgrep inside container"]
RG --> RGOK{"Exit code 0 or 1?"}
RGOK --> |Yes| ParseMatches["Parse rg output to matches"]
RGOK --> |No| Fallback["Fallback Node traversal"]
TryRG --> |No| Fallback
Fallback --> Walk["Bounded walk ignoring symlinks and ignored dirs"]
Walk --> Limit{"Reached maxResults?"}
Limit --> |Yes| Return["Return matches"]
Limit --> |No| Continue["Continue walking"]
Continue --> Limit
ParseMatches --> Return
Return --> End(["Response"])
```

**Diagram sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [docker-orchestrator.ts:870-959](file://app/lib/.server/runtime/docker-orchestrator.ts#L870-L959)

**Section sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [docker-orchestrator.ts:870-959](file://app/lib/.server/runtime/docker-orchestrator.ts#L870-L959)

### Status API: /api/runtime/status
- Method: GET
- Purpose: Report runtime mode, Docker daemon availability, workspace tracking state, ports, and resource limits.
- Query parameters:
  - workspaceId: string (default "default")
- Response:
  - mode: "docker" | "webcontainer"
  - dockerAvailable: boolean
  - workspaceId: string
  - containerName: string (if tracked)
  - state: "running" | "stopped" | "creating" | "uninitialized"
  - ports: Array<{ containerPort, hostPort, previewUrl }>
  - limits: { cpus, memory, pids, maxDiskMb }
- Behavior:
  - If owner resolution fails, returns minimal status without workspace details.
  - Otherwise reads tracked workspace record and probes open ports.

**Section sources**
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [docker-orchestrator.ts:172-188](file://app/lib/.server/runtime/docker-orchestrator.ts#L172-L188)

### Workspace API: /api/runtime/workspace
- Methods:
  - GET: Retrieve workspace info, optional snapshot or continuation snapshot
  - POST: Ensure/stop/remove container, refresh ports, push continuation snapshot
  - DELETE: Remove workspace container
- Query parameters (GET):
  - workspaceId: string (default "default")
  - snapshot: "1" to include file snapshot
  - continuation: "1" to include continuation snapshot metadata
- POST actions:
  - action: "ensure" | "stop" | "remove" | "refresh-ports"
  - workspaceId: string
  - continuation-push: structured payload with baseManifest, localSnapshot manifest and files
- Response:
  - GET: { workspace: object|null }, optionally { files } or { snapshot }
  - POST: { ok: true, ...details }
- Behavior:
  - Requires Docker mode for mutation actions.
  - Continuation push enforces maxDiskMb and conflict detection (409 on conflicts).
  - Snapshot reads host workspace files; continuation reads persisted snapshot metadata.

**Section sources**
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)
- [docker-orchestrator.ts:414-500](file://app/lib/.server/runtime/docker-orchestrator.ts#L414-L500)

### Projects API: /api/projects
- Methods:
  - GET: List user projects
  - POST: Create project
  - PATCH: Update project
  - DELETE: Delete project (id via query or body)
- Authentication:
  - Requires authenticated user when database is configured.
- Validation:
  - createProjectSchema: name (required), slug (optional), description (optional), activeChatId (optional)
  - patchProjectSchema: id (UUID), name (optional), description (nullable, optional)
- Responses:
  - GET: { projects: [] }
  - POST: { project } (201)
  - PATCH: { project } (200)
  - DELETE: { ok: true }
- Error handling:
  - 503 if database not configured
  - 400 for validation errors
  - 405 for unsupported methods
  - ChatRepoError mapped to appropriate status codes

**Section sources**
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)

## Dependency Analysis
- Route handlers depend on:
  - readJsonBody for safe JSON parsing with size limits
  - resolveWorkspaceOwner for identity and admin flags
  - dockerOrchestrator for all containerized operations
- Orchestrator depends on:
  - workspace-paths for safe path resolution, host/container path mapping, and size computation
  - Docker CLI via child_process spawn for container lifecycle and exec
  - filterSafeContainerEnv to sanitize environment variables
- Authorization model:
  - Session-based ownerKey maps to user.id when authenticated
  - Unauthenticated users may use local-workspace unless credits billing mode requires login

```mermaid
classDiagram
class RouteHandlers {
+action(request, context)
+loader(request, context)
}
class WorkspaceAuth {
+resolveWorkspaceOwner(request, env) WorkspaceOwnerContext|Response
}
class DockerOrchestrator {
+ensureWorkspaceContainer(ownerKey, workspaceId, env)
+spawnExecInContainer(input)
+fsMkdir(...)
+fsWriteFile(...)
+fsReadFile(...)
+fsReaddir(...)
+fsRm(...)
+searchWorkspace(...)
+getTrackedWorkspace(...)
+isDockerDaemonAvailable()
}
class WorkspacePaths {
+resolveSafeWorkspacePath(workspaceRoot, requestedPath)
+getWorkspaceHostDir(ownerKey, workspaceId, env)
+computeDirectorySizeBytes(dir, stopAtBytes)
}
RouteHandlers --> WorkspaceAuth : "uses"
RouteHandlers --> DockerOrchestrator : "delegates"
DockerOrchestrator --> WorkspacePaths : "uses"
```

**Diagram sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)
- [docker-orchestrator.ts:1-200](file://app/lib/.server/runtime/docker-orchestrator.ts#L1-L200)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)

**Section sources**
- [docker-orchestrator.ts:1-200](file://app/lib/.server/runtime/docker-orchestrator.ts#L1-L200)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)

## Performance Considerations
- Search performance:
  - Uses ripgrep inside running containers when available for fast results.
  - Bounded traversal with maxResults prevents excessive I/O.
- Streaming execution:
  - NDJSON streaming avoids buffering large outputs; clients should handle partial responses.
  - Port refresh scheduling reduces overhead by debouncing checks after detecting listening patterns.
- Disk quotas:
  - writeFile computes directory size and rejects writes exceeding maxDiskMb.
- Container lifecycle:
  - Idle sweeper stops unused containers based on idleMinutes configuration.
  - Node modules reconciliation avoids cross-platform native binding issues.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common errors and resolutions:
- Invalid request body:
  - Cause: Schema validation failure
  - Resolution: Check field types and lengths; refer to route-specific schemas
- Out-of-scope path:
  - Cause: Path traversal or symlink escape detected
  - Resolution: Use relative paths within workspace; avoid absolute paths outside CONTAINER_WORKDIR
- Disk quota exceeded:
  - Cause: Writing would exceed maxDiskMb
  - Resolution: Clean up workspace files or increase quota via configuration
- Docker mode not enabled:
  - Cause: Server configured for webcontainer backend
  - Resolution: Set CODEART_RUNTIME_BACKEND=docker and restart service
- Unauthorized access:
  - Cause: Credits billing mode requires login
  - Resolution: Authenticate before calling workspace APIs
- Command execution failures:
  - Cause: Non-zero exit code or child process error
  - Resolution: Inspect stderr stream; verify command and environment; check container logs

**Section sources**
- [api.runtime.fs.ts:104-113](file://app/routes/api.runtime.fs.ts#L104-L113)
- [api.runtime.exec.ts:156-161](file://app/routes/api.runtime.exec.ts#L156-L161)
- [api.runtime.search.ts:52-57](file://app/routes/api.runtime.search.ts#L52-L57)
- [api.runtime.workspace.ts:156-161](file://app/routes/api.runtime.workspace.ts#L156-L161)
- [workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [docker-orchestrator.ts:780-815](file://app/lib/.server/runtime/docker-orchestrator.ts#L780-L815)

## Conclusion
The runtime and file operations APIs provide secure, sandboxed access to workspace files and processes through a consistent authorization and validation layer. The Docker orchestrator enforces path safety, environment filtering, and resource limits, while streaming endpoints enable efficient command execution feedback. Proper usage of these APIs ensures predictable behavior across development and production environments.

[No sources needed since this section summarizes without analyzing specific files]