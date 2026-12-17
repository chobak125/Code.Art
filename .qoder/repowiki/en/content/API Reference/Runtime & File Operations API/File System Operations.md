# File System Operations

<cite>
**Referenced Files in This Document**
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [workspace-paths.ts](file://app/lib/.server/runtime/workspace-paths.ts)
- [workspace-auth.ts](file://app/lib/.server/runtime/workspace-auth.ts)
- [docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
- [read-body.ts](file://app/lib/.server/api/read-body.ts)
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
This document provides comprehensive API documentation for file system operations exposed by the runtime gateway. It covers all CRUD endpoints: mkdir, writeFile, readFile, readdir, and rm. The guide explains the request schema using a discriminated union pattern, workspace isolation, path validation, content handling (including Base64 encoding), error handling patterns, permission models, and security constraints. Practical examples are included to demonstrate common file operations such as creating directories, reading/writing files, listing directory contents, and recursive deletion. Response formats, status codes, and error scenarios are also documented.

## Project Structure
The file system API is implemented as a single POST endpoint that dispatches to operation-specific handlers via a discriminated union on the op field. The route validates requests, resolves workspace ownership, delegates to an orchestrator that enforces workspace isolation and security, and returns standardized JSON responses.

```mermaid
graph TB
Client["Client"] --> Route["POST /api/runtime/fs<br/>Route Handler"]
Route --> Auth["Workspace Owner Resolution"]
Route --> Schema["Zod Discriminated Union Validation"]
Route --> Orchestrator["Docker Orchestrator"]
Orchestrator --> Paths["Workspace Path Utilities"]
Orchestrator --> FS["Node fs"]
Route --> Response["JSON Response"]
```

**Diagram sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [docker-orchestrator.ts:757-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L757-L868)
- [workspace-paths.ts:51-135](file://app/lib/.server/runtime/workspace-paths.ts#L51-L135)

**Section sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)

## Core Components
- Route handler: Validates HTTP method, parses JSON body with size limits, validates schema, resolves workspace owner, and dispatches to orchestrator methods.
- Workspace authentication: Resolves owner context from session or local mode; returns canonical unauthorized response when required.
- Path utilities: Sanitize IDs, resolve host workspace directories, and enforce strict path containment including symlink escape checks.
- Orchestrator: Implements filesystem operations with workspace isolation, disk quota enforcement, and safe path resolution.
- Client bridge: Encodes/decodes Base64 for binary content and calls the API with proper schemas.

Key responsibilities:
- Request validation and payload size limiting
- Workspace isolation and path safety
- Content encoding/decoding (Base64)
- Error mapping to appropriate HTTP status codes

**Section sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [workspace-auth.ts:1-39](file://app/lib/.server/runtime/workspace-auth.ts#L1-L39)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [docker-orchestrator.ts:757-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L757-L868)
- [docker-workspace-client.ts:288-334](file://app/lib/runtime/docker-workspace-client.ts#L288-L334)
- [read-body.ts:23-111](file://app/lib/.server/api/read-body.ts#L23-L111)

## Architecture Overview
The API follows a layered architecture:
- Entry point: React Router action handles POST requests to /api/runtime/fs.
- Security layer: Workspace owner resolution ensures per-user isolation.
- Validation layer: Zod schema enforces operation-specific fields and types.
- Business logic: Docker orchestrator performs filesystem operations safely within the workspace root.
- I/O layer: Node fs reads/writes to host paths resolved through workspace path utilities.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Route Handler"
participant A as "Workspace Auth"
participant V as "Schema Validator"
participant O as "Orchestrator"
participant P as "Path Utils"
participant F as "Node fs"
C->>R : POST /api/runtime/fs {op,...}
R->>A : resolveWorkspaceOwner()
A-->>R : {ownerKey, userId, isAdmin}
R->>V : readJsonBody + safeParse
V-->>R : parsed data
R->>O : switch(op) -> fsMkdir|fsWriteFile|...
O->>P : ensureWorkspaceDir + resolveSafeWorkspacePath
P-->>O : {hostPath, relativePosix, containerPath}
O->>F : fs.mkdir|writeFile|readFile|readdir|rm
F-->>O : result/error
O-->>R : result/error
R-->>C : JSON {ok|contentBase64|entries|error}
```

**Diagram sources**
- [api.runtime.fs.ts:41-113](file://app/routes/api.runtime.fs.ts#L41-L113)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)
- [docker-orchestrator.ts:757-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L757-L868)
- [workspace-paths.ts:51-135](file://app/lib/.server/runtime/workspace-paths.ts#L51-L135)

## Detailed Component Analysis

### Endpoint: POST /api/runtime/fs
- Method: POST only
- Content-Type: application/json
- Body size limit: 25 MB enforced at the route level
- Authentication: Workspace owner resolution; unauthorized if required by billing mode

Request schema (discriminated union):
- Common fields:
  - workspaceId: string, min 1, max 80, default 'default'
  - path: string (varies by op)
- Operation-specific fields:
  - mkdir:
    - op: 'mkdir'
    - recursive?: boolean, default true
  - writeFile:
    - op: 'writeFile'
    - content: string
    - isBase64?: boolean, default false
  - readFile:
    - op: 'readFile'
  - readdir:
    - op: 'readdir'
    - path?: string, default ''
  - rm:
    - op: 'rm'
    - recursive?: boolean, default false
    - force?: boolean, default false

Response formats:
- Success:
  - mkdir, writeFile, rm: { ok: true }
  - readFile: { contentBase64: string, size: number }
  - readdir: { entries: Array<{ name: string, isDirectory: boolean, isFile: boolean }> }
- Errors:
  - { error: true, code?: string, message: string }
  - Status codes:
    - 400: Invalid request or unsupported op
    - 403: Path outside allowed scope (e.g., path traversal or symlink escape)
    - 404: ENOENT (file not found)
    - 405: Non-POST method
    - 500: Other server errors

Practical examples:
- Create a directory recursively:
  - Request: { op: 'mkdir', workspaceId: 'default', path: 'src/components', recursive: true }
  - Response: { ok: true }
- Write text file:
  - Request: { op: 'writeFile', workspaceId: 'default', path: 'README.md', content: '# Hello', isBase64: false }
  - Response: { ok: true }
- Write binary file (Base64):
  - Request: { op: 'writeFile', workspaceId: 'default', path: 'assets/logo.png', content: '<base64-string>', isBase64: true }
  - Response: { ok: true }
- Read file:
  - Request: { op: 'readFile', workspaceId: 'default', path: 'README.md' }
  - Response: { contentBase64: '<base64-string>', size: 123 }
- List directory:
  - Request: { op: 'readdir', workspaceId: 'default', path: 'src' }
  - Response: { entries: [{ name: 'components', isDirectory: true, isFile: false }, ...] }
- Delete file:
  - Request: { op: 'rm', workspaceId: 'default', path: 'temp.txt', recursive: false, force: false }
  - Response: { ok: true }
- Recursive delete:
  - Request: { op: 'rm', workspaceId: 'default', path: 'build', recursive: true, force: false }
  - Response: { ok: true }

Error scenarios:
- Unsupported op: 400 with message indicating unsupported operation
- Invalid schema: 400 with validation message
- Path traversal/symlink escape: 403 with message indicating out-of-scope access
- File not found: 404 with ENOENT code
- Disk quota exceeded: 500 with message indicating project space exceeded
- Unauthorized (billing mode): Canonical unauthorized response from auth layer

Security constraints:
- Path containment: All paths must remain inside the workspace root; traversal attempts are rejected
- Symlink escape defense: Existing symlinks are checked to prevent escaping the workspace root
- Null byte filtering: Null characters in paths are rejected
- Disk quota: Writes check current directory size against configured maxDiskMb before writing
- Root deletion protection: Deleting the workspace root is disallowed

Permission model:
- Workspace owner resolution:
  - If session exists: ownerKey = user.id, isAdmin based on role
  - If database configured and billing mode is credits: unauthorized response requiring login
  - Otherwise: ownerKey = 'local-workspace', isAdmin = false

Content handling:
- Text content: Pass content as UTF-8 string with isBase64: false
- Binary content: Encode to Base64 and set isBase64: true
- Reading files: Always returned as Base64 with size metadata

**Section sources**
- [api.runtime.fs.ts:8-113](file://app/routes/api.runtime.fs.ts#L8-L113)
- [docker-orchestrator.ts:780-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L780-L868)
- [workspace-paths.ts:51-135](file://app/lib/.server/runtime/workspace-paths.ts#L51-L135)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)
- [docker-workspace-client.ts:291-334](file://app/lib/runtime/docker-workspace-client.ts#L291-L334)
- [read-body.ts:23-111](file://app/lib/.server/api/read-body.ts#L23-L111)

## Dependency Analysis
The file system API depends on several modules:
- Route handler depends on:
  - readJsonBody for parsing and size limiting
  - zod for schema validation
  - workspace-auth for owner resolution
  - docker-orchestrator for operation execution
- Orchestrator depends on:
  - workspace-paths for safe path resolution and workspace root management
  - Node fs for actual filesystem operations
- Client bridge depends on:
  - postJson for HTTP calls
  - Base64 helpers for binary content

```mermaid
graph LR
Route["api.runtime.fs.ts"] --> Auth["workspace-auth.ts"]
Route --> Schema["zod"]
Route --> Body["read-body.ts"]
Route --> Orchestrator["docker-orchestrator.ts"]
Orchestrator --> Paths["workspace-paths.ts"]
Orchestrator --> FS["node:fs"]
Client["docker-workspace-client.ts"] --> Route
```

**Diagram sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [docker-orchestrator.ts:757-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L757-L868)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [read-body.ts:23-111](file://app/lib/.server/api/read-body.ts#L23-L111)
- [docker-workspace-client.ts:288-334](file://app/lib/runtime/docker-workspace-client.ts#L288-L334)

**Section sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [docker-orchestrator.ts:757-868](file://app/lib/.server/runtime/docker-orchestrator.ts#L757-L868)
- [workspace-paths.ts:1-173](file://app/lib/.server/runtime/workspace-paths.ts#L1-L173)
- [read-body.ts:23-111](file://app/lib/.server/api/read-body.ts#L23-L111)
- [docker-workspace-client.ts:288-334](file://app/lib/runtime/docker-workspace-client.ts#L288-L334)

## Performance Considerations
- Payload size limit: 25 MB enforced at the route level to prevent large uploads
- Disk quota: Writes compute directory size and reject writes exceeding maxDiskMb
- Efficient listing: readdir uses withFileTypes to avoid extra stat calls
- Base64 overhead: Binary content incurs Base64 encoding/decoding cost; consider chunking for very large files
- Search fallback: Large file search skips binary files and oversized files to reduce CPU usage

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 400 Invalid request:
  - Ensure op matches one of the supported values
  - Validate workspaceId length and path presence
  - Check JSON structure and field types
- 403 Path outside allowed scope:
  - Avoid '..' segments and absolute paths outside workspace
  - Ensure no symlink escapes; verify target paths exist within workspace
- 404 File not found:
  - Verify path correctness and that the file exists
- 500 Disk quota exceeded:
  - Reduce file sizes or clean up workspace to stay under maxDiskMb
- Unauthorized:
  - Log in if billing mode requires authenticated sessions

Debugging tips:
- Inspect error.message and error.code in responses
- Confirm workspaceId matches the intended workspace
- For binary files, ensure isBase64 is set correctly and content is valid Base64

**Section sources**
- [api.runtime.fs.ts:104-113](file://app/routes/api.runtime.fs.ts#L104-L113)
- [workspace-paths.ts:68-135](file://app/lib/.server/runtime/workspace-paths.ts#L68-L135)
- [docker-orchestrator.ts:807-815](file://app/lib/.server/runtime/docker-orchestrator.ts#L807-L815)
- [workspace-auth.ts:27-39](file://app/lib/.server/runtime/workspace-auth.ts#L27-L39)

## Conclusion
The file system API provides secure, isolated CRUD operations over workspaces with robust validation, path safety, and quota enforcement. Use the discriminated union schema to construct precise requests, handle Base64 content for binary files, and interpret standardized error responses. Following the examples and guidelines will help you implement reliable file operations while respecting security and performance constraints.

[No sources needed since this section summarizes without analyzing specific files]