# Search API

<cite>
**Referenced Files in This Document**
- [api.runtime.search.ts](file://app/routes/api.runtime.search.ts)
- [api.web-search.ts](file://app/routes/api.web-search.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [workspace-paths.ts](file://app/lib/.server/runtime/workspace-paths.ts)
- [ripgrepClient.ts](file://app/lib/runtimе/ripgrepClient.ts)
- [ripgrep.ts](file://app/lib/runtime/ripgrep.ts)
- [Search.tsx](file://app/components/workbench/Search.tsx)
- [SearchInput.tsx](file://app/components/ui/SearchInput.tsx)
- [SearchResultItem.tsx](file://app/components/ui/SearchResultItem.tsx)
- [phase3-docker-live.spec.ts](file://tests/integration/phase3-docker-live.spec.ts)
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
This document provides comprehensive API documentation for the search functionality, including file and content search endpoints, query syntax, filtering options, result formatting, indexing behavior, performance optimization, and result ranking. It covers both server-side workspace search and client-side ripgrep-based search used by the workbench UI.

## Project Structure
The search feature spans multiple layers:
- Server routes expose REST-like endpoints for workspace search and web search.
- The Docker orchestrator executes searches inside a sandboxed workspace container.
- Client-side search uses a WebAssembly ripgrep engine via a worker or main-thread fallback.
- UI components render search inputs and results.

```mermaid
graph TB
subgraph "Client"
UI["Search.tsx<br/>SearchInput.tsx<br/>SearchResultItem.tsx"]
RGClient["ripgrepClient.ts"]
RGLib["ripgrep.ts"]
end
subgraph "Server"
RouteSearch["api.runtime.search.ts"]
RouteWeb["api.web-search.ts"]
Orchestrator["docker-orchestrator.ts"]
Paths["workspace-paths.ts"]
end
UI --> RGClient
RGClient --> RGLib
UI --> RouteSearch
UI --> RouteWeb
RouteSearch --> Orchestrator
Orchestrator --> Paths
```

**Diagram sources**
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)
- [SearchInput.tsx:1-81](file://app/components/ui/SearchInput.tsx#L1-L81)
- [SearchResultItem.tsx:1-135](file://app/components/ui/SearchResultItem.tsx#L1-L135)
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [ripgrep.ts:1-248](file://app/lib/runtime/ripgrep.ts#L1-L248)
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)
- [docker-orchestrator.ts:410-453](file://app/lib/.server/runtime/docker-orchestrator.ts#L410-L453)
- [workspace-paths.ts:1-39](file://app/lib/.server/runtime/workspace-paths.ts#L1-L39)

**Section sources**
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)
- [SearchInput.tsx:1-81](file://app/components/ui/SearchInput.tsx#L1-L81)
- [SearchResultItem.tsx:1-135](file://app/components/ui/SearchResultItem.tsx#L1-L135)
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [ripgrep.ts:1-248](file://app/lib/runtime/ripgrep.ts#L1-L248)
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)
- [docker-orchestrator.ts:410-453](file://app/lib/.server/runtime/docker-orchestrator.ts#L410-L453)
- [workspace-paths.ts:1-39](file://app/lib/.server/runtime/workspace-paths.ts#L1-L39)

## Core Components
- Workspace search endpoint: POST /api/runtime/search
- Web search endpoint: POST /api/web-search (operation: search)
- Client-side ripgrep search: searchWithRipgrep()
- UI components: SearchInput, SearchResultItem, Search

Key responsibilities:
- Validate and authorize requests.
- Execute searches either in a sandboxed container or within the browser using ripgrep WASM.
- Return structured matches with path, line number, text preview, and match offsets.
- Provide pagination and limits where applicable.

**Section sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [ripgrep.ts:1-248](file://app/lib/runtime/ripgrep.ts#L1-L248)
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)
- [SearchInput.tsx:1-81](file://app/components/ui/SearchInput.tsx#L1-L81)
- [SearchResultItem.tsx:1-135](file://app/components/ui/SearchResultItem.tsx#L1-L135)

## Architecture Overview
The search architecture supports two primary flows:
- Server-side workspace search: The route validates input, resolves workspace ownership, and delegates to the Docker orchestrator to run ripgrep inside a container.
- Client-side ripgrep search: The UI calls searchWithRipgrep(), which runs ripgrep WASM in a Web Worker when available, falling back to the main thread.

```mermaid
sequenceDiagram
participant UI as "Search.tsx"
participant API as "api.runtime.search.ts"
participant ORCH as "docker-orchestrator.ts"
participant PATHS as "workspace-paths.ts"
UI->>API : POST /api/runtime/search {workspaceId, query, path, maxResults, caseSensitive}
API->>API : validate body (Zod)
API->>ORCH : searchWorkspace(ownerKey, workspaceId, options, env)
ORCH->>PATHS : resolve workspace paths
ORCH-->>API : matches[]
API-->>UI : {matches}
```

**Diagram sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [docker-orchestrator.ts:410-453](file://app/lib/.server/runtime/docker-orchestrator.ts#L410-L453)
- [workspace-paths.ts:1-39](file://app/lib/.server/runtime/workspace-paths.ts#L1-L39)

## Detailed Component Analysis

### Workspace Search Endpoint
- Method: POST
- Path: /api/runtime/search
- Purpose: Search file contents within a workspace container.
- Request schema:
  - workspaceId: string (default "default")
  - query: string (required, min 1, max 500)
  - path: string (optional, max 400)
  - maxResults: number (optional, default 50, range 1..200)
  - caseSensitive: boolean (optional, default false)
- Response:
  - Success: { matches: Array<{ file, line, column, text }> }
  - Error: { error: true, message: string } with appropriate HTTP status codes (405, 400, 500)

Query syntax and filtering:
- Fixed-string matching is used; regex is not supported.
- Path filtering narrows search to a directory or file prefix.
- Case sensitivity can be toggled.
- Result limit controls how many matches are returned.

Indexing and performance:
- Searches execute inside a sandboxed container managed by the Docker orchestrator.
- Output is bounded by server-side limits enforced by the orchestrator.

Example usage:
- Text search: POST with query "function", optional path "/src", maxResults 100, caseSensitive false.
- File type filtering: Use path to target directories containing specific extensions (e.g., path "/src/js").
- Advanced patterns: Combine path scoping with case-sensitive queries for precise targeting.

Pagination and limits:
- maxResults caps the number of returned matches.
- No explicit next-page token; clients should implement offset-based pagination if needed.

```mermaid
flowchart TD
Start(["POST /api/runtime/search"]) --> Validate["Validate request body"]
Validate --> |Invalid| Err400["Return 400 with error message"]
Validate --> ResolveOwner["Resolve workspace owner"]
ResolveOwner --> OwnerOK{"Owner resolved?"}
OwnerOK --> |No| AuthErr["Return auth error response"]
OwnerOK --> |Yes| CallOrchestrator["Call dockerOrchestrator.searchWorkspace(...)"]
CallOrchestrator --> Done["Return { matches }"]
Err400 --> End(["End"])
AuthErr --> End
Done --> End
```

**Diagram sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [docker-orchestrator.ts:410-453](file://app/lib/.server/runtime/docker-orchestrator.ts#L410-L453)

**Section sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [phase3-docker-live.spec.ts:39-70](file://tests/integration/phase3-docker-live.spec.ts#L39-L70)

### Web Search Endpoint
- Method: POST
- Path: /api/web-search
- Purpose: Perform public web search and fetch operations with rate limiting.
- Request schema:
  - operation: "search" | "fetch"
  - For search:
    - query: string (min 1, max 500)
    - limit: number (optional, min 1, max 10)
  - For fetch:
    - url: string (validated public HTTP URL)
- Response:
  - Search success: { success: true, data: { query, source: "CodeArtWeb", results } }
  - Fetch success: { success: true, data }
  - Errors: { error: string } with appropriate HTTP status codes (400, 405, 413, 415, 429, 502/504)

Rate limiting:
- Per-IP rate limits for search and fetch operations.
- Returns 429 with Retry-After header when exceeded.

Security:
- Validates Content-Type and body size.
- Restricts URLs to public HTTP(S).

**Section sources**
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)

### Client-Side Ripgrep Search
- Function: searchWithRipgrep(request, signal?)
- Input:
  - query: string
  - path?: string
  - limit?: number
  - files: FileMap (in-memory project files)
  - projectRoot: string
  - caseInsensitive?: boolean
  - signal?: AbortSignal
- Output:
  - matches: Array<{ path, line?, text?, matchCharStart?, matchCharEnd?, matches[] }>
  - truncated: boolean
  - resultCount: number
  - exitCode: number

Behavior:
- Uses ripgrep WASM via a Web Worker when available; falls back to main thread execution.
- Applies glob filters to exclude node_modules, dist, lock files, etc.
- Enforces output size and result count limits.
- Converts UTF-8 byte offsets to UTF-16 indices for accurate highlighting.

```mermaid
classDiagram
class RipgrepClient {
+searchWithRipgrep(request, signal)
}
class RipgrepWASM {
+searchWithRipgrep(options)
}
class UI_Search {
+handleSearch(query)
+debouncedSearch(query)
}
UI_Search --> RipgrepClient : "calls"
RipgrepClient --> RipgrepWASM : "uses"
```

**Diagram sources**
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [ripgrep.ts:1-248](file://app/lib/runtime/ripgrep.ts#L1-L248)
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)

**Section sources**
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [ripgrep.ts:1-248](file://app/lib/runtime/ripgrep.ts#L1-L248)
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)

### UI Components
- SearchInput: Reusable search input with clear button and loading indicator.
- SearchResultItem: Card-style item displaying title, subtitle, description, tags, metadata, and actions.
- Search: Workbench search component that groups results by file, handles debouncing, aborts previous searches, and navigates to selected lines.

Usage:
- Integrate SearchInput into your search bar.
- Render SearchResultItem for each result entry.
- Use Search for full workbench integration with ripgrep.

**Section sources**
- [SearchInput.tsx:1-81](file://app/components/ui/SearchInput.tsx#L1-L81)
- [SearchResultItem.tsx:1-135](file://app/components/ui/SearchResultItem.tsx#L1-L135)
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)

## Dependency Analysis
- api.runtime.search.ts depends on:
  - Zod for validation
  - readJsonBody for safe JSON parsing
  - resolveWorkspaceOwner for authorization
  - dockerOrchestrator.searchWorkspace for execution
- docker-orchestrator.ts coordinates container lifecycle and workspace paths.
- workspace-paths.ts provides sanitized host paths and environment resolution.
- ripgrepClient.ts bridges UI to ripgrep WASM, handling worker availability and fallback.
- ripgrep.ts implements WASI-based ripgrep execution with strict limits.

```mermaid
graph LR
A["api.runtime.search.ts"] --> B["docker-orchestrator.ts"]
B --> C["workspace-paths.ts"]
D["Search.tsx"] --> E["ripgrepClient.ts"]
E --> F["ripgrep.ts"]
```

**Diagram sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [docker-orchestrator.ts:410-453](file://app/lib/.server/runtime/docker-orchestrator.ts#L410-L453)
- [workspace-paths.ts:1-39](file://app/lib/.server/runtime/workspace-paths.ts#L1-L39)
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [ripgrep.ts:1-248](file://app/lib/runtime/ripgrep.ts#L1-L248)

**Section sources**
- [api.runtime.search.ts:1-59](file://app/routes/api.runtime.search.ts#L1-L59)
- [docker-orchestrator.ts:410-453](file://app/lib/.server/runtime/docker-orchestrator.ts#L410-L453)
- [workspace-paths.ts:1-39](file://app/lib/.server/runtime/workspace-paths.ts#L1-L39)
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [ripgrep.ts:1-248](file://app/lib/runtime/ripgrep.ts#L1-L248)

## Performance Considerations
- Client-side search:
  - Debounce user input to reduce search frequency.
  - Limit result count and output bytes to prevent memory spikes.
  - Use Web Worker for off-main-thread execution; fallback to main thread when unavailable.
  - Glob filters exclude large dependency directories and generated artifacts.
- Server-side search:
  - Enforce request body size limits and JSON parsing constraints.
  - Apply per-IP rate limiting for web search operations.
  - Containerized execution isolates resource usage and prevents runaway processes.
- Indexing:
  - In-memory file map mirrors project structure for ripgrep; total bytes capped.
  - Output truncation ensures bounded responses.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid request body: Ensure Content-Type is application/json and payload conforms to schema.
- Rate limit exceeded: Wait for Retry-After header duration before retrying.
- Worker unavailable: The client automatically falls back to main-thread execution; verify environment compatibility.
- Empty results: Check path scoping and case sensitivity settings; confirm query matches fixed-string semantics.
- Large projects: Reduce maxResults or narrow path scope to improve performance.

**Section sources**
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)
- [ripgrepClient.ts:1-109](file://app/lib/runtime/ripgrepClient.ts#L1-L109)
- [Search.tsx:1-222](file://app/components/workbench/Search.tsx#L1-L222)

## Conclusion
The search system provides robust file and content search capabilities across server and client environments. It enforces strict validation, security, and performance bounds while offering flexible query options such as path scoping and case sensitivity. Clients should leverage limits and debouncing to maintain responsiveness, and servers should rely on container isolation and rate limiting for stability.

[No sources needed since this section summarizes without analyzing specific files]