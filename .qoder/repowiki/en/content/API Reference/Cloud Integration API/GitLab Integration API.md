# GitLab Integration API

<cite>
**Referenced Files in This Document**
- [api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [GitLab.ts](file://app/types/GitLab.ts)
- [BranchSelector.tsx](file://app/components/ui/BranchSelector.tsx)
- [routes.ts](file://app/routes.ts)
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
This document provides comprehensive API documentation for the GitLab integration endpoints exposed by this application. It covers project discovery, branch management, and repository operations tailored to GitLab’s API structure. It also documents authentication methods, self-hosted GitLab support, API versioning considerations, and error handling. Examples include listing projects, fetching branches, and managing GitLab-specific features such as protected branches.

## Project Structure
The GitLab integration is implemented through:
- Server-side routes that expose HTTP endpoints for project discovery and branch listing.
- A client-facing service layer that encapsulates GitLab API calls with caching, retries, and error normalization.
- Shared TypeScript types that define request/response shapes.
- UI components that call these endpoints and present results.

```mermaid
graph TB
subgraph "Client"
BS["BranchSelector.tsx"]
end
subgraph "Server Routes"
RP["api.gitlab-projects.ts"]
RB["api.gitlab-branches.ts"]
end
subgraph "Service Layer"
GLS["gitlabApiService.ts"]
end
subgraph "Types"
TGL["GitLab.ts"]
end
BS --> RP
BS --> RB
GLS --> RP
GLS --> RB
RP --> TGL
RB --> TGL
```

**Diagram sources**
- [api.gitlab-projects.ts:1-105](file://app/routes/api.gitlab-projects.ts#L1-L105)
- [api.gitlab-branches.ts:1-144](file://app/routes/api.gitlab-branches.ts#L1-L144)
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)
- [BranchSelector.tsx:50-90](file://app/components/ui/BranchSelector.tsx#L50-L90)

**Section sources**
- [routes.ts:58-59](file://app/routes.ts#L58-L59)

## Core Components
- Project Discovery Endpoint: Lists user’s projects from GitLab with membership filtering and pagination.
- Branch Management Endpoint: Retrieves branches for a given project, including protection flags and default branch detection.
- Service Layer: Provides reusable GitLab API methods with retry logic, caching, and normalized errors.
- Types: Strongly-typed interfaces for GitLab responses and requests.

Key responsibilities:
- Validate inputs (token, gitlabUrl, projectId).
- Call GitLab REST API v4 endpoints.
- Normalize and transform data into internal formats.
- Return consistent error responses.

**Section sources**
- [api.gitlab-projects.ts:18-105](file://app/routes/api.gitlab-projects.ts#L18-L105)
- [api.gitlab-branches.ts:22-144](file://app/routes/api.gitlab-branches.ts#L22-L144)
- [gitlabApiService.ts:96-509](file://app/lib/services/gitlabApiService.ts#L96-L509)
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)

## Architecture Overview
The integration follows a simple serverless route pattern where client components call server routes that proxy to GitLab’s REST API v4. The service layer can be used directly on the client or server side to perform additional operations like creating projects, committing files, and reading files.

```mermaid
sequenceDiagram
participant Client as "Client App"
participant RouteProjects as "GET /api/gitlab-projects"
participant RouteBranches as "POST /api/gitlab-branches"
participant GitLab as "GitLab API v4"
Client->>RouteProjects : { token, gitlabUrl }
RouteProjects->>GitLab : GET /api/v4/projects?membership=true&per_page=100...
GitLab-->>RouteProjects : Projects[]
RouteProjects-->>Client : { projects[], total }
Client->>RouteBranches : { token, gitlabUrl, projectId }
RouteBranches->>GitLab : GET /api/v4/projects/{projectId}/repository/branches
GitLab-->>RouteBranches : Branches[]
RouteBranches->>GitLab : GET /api/v4/projects/{projectId}
GitLab-->>RouteBranches : ProjectInfo
RouteBranches-->>Client : { branches[], defaultBranch, total }
```

**Diagram sources**
- [api.gitlab-projects.ts:18-105](file://app/routes/api.gitlab-projects.ts#L18-L105)
- [api.gitlab-branches.ts:22-144](file://app/routes/api.gitlab-branches.ts#L22-L144)

## Detailed Component Analysis

### Project Discovery Endpoint
- Method: POST
- Path: /api/gitlab-projects
- Purpose: List projects accessible to the authenticated user.
- Request body:
  - token: string (required)
  - gitlabUrl: string (optional; defaults to https://gitlab.com)
- Response:
  - projects: array of project info objects
  - total: number
- Error handling:
  - 400 when token is missing
  - 401 when token is invalid
  - 503 when network connectivity fails
  - Other status codes forwarded from GitLab

```mermaid
flowchart TD
Start(["Request Received"]) --> Validate["Validate token and gitlabUrl"]
Validate --> Valid{"Valid?"}
Valid --> |No| Err400["Return 400 Bad Request"]
Valid --> |Yes| CallAPI["Call GitLab /api/v4/projects"]
CallAPI --> Ok{"Response OK?"}
Ok --> |No| MapErr["Map status to error response"]
Ok --> |Yes| Transform["Transform to internal format"]
Transform --> Return["Return { projects[], total }"]
MapErr --> End(["End"])
Return --> End
```

**Diagram sources**
- [api.gitlab-projects.ts:18-105](file://app/routes/api.gitlab-projects.ts#L18-L105)

**Section sources**
- [api.gitlab-projects.ts:18-105](file://app/routes/api.gitlab-projects.ts#L18-L105)

### Branch Management Endpoint
- Method: POST
- Path: /api/gitlab-branches
- Purpose: Retrieve branches for a specific project, including protection and default branch information.
- Request body:
  - token: string (required)
  - gitlabUrl: string (optional; defaults to https://gitlab.com)
  - projectId: number (required)
- Response:
  - branches: array of branch info objects with name, sha, protected, isDefault, canPush
  - defaultBranch: string
  - total: number
- Error handling:
  - 400 when token or projectId is missing
  - 401 when token is invalid
  - 404 when project not found or no access
  - 503 when network connectivity fails
  - Other status codes forwarded from GitLab

```mermaid
sequenceDiagram
participant Client as "Client App"
participant Route as "POST /api/gitlab-branches"
participant GL as "GitLab API v4"
Client->>Route : { token, gitlabUrl, projectId }
Route->>GL : GET /api/v4/projects/{projectId}/repository/branches
GL-->>Route : Branches[]
Route->>GL : GET /api/v4/projects/{projectId}
GL-->>Route : ProjectInfo
Route->>Route : Compute isDefault, sort
Route-->>Client : { branches[], defaultBranch, total }
```

**Diagram sources**
- [api.gitlab-branches.ts:22-144](file://app/routes/api.gitlab-branches.ts#L22-L144)

**Section sources**
- [api.gitlab-branches.ts:22-144](file://app/routes/api.gitlab-branches.ts#L22-L144)

### Service Layer: GitLabApiService
- Responsibilities:
  - Encapsulate GitLab API v4 calls with base URL configuration for self-hosted instances.
  - Provide retry logic for transient failures and rate limiting.
  - Cache frequently accessed data (e.g., projects) with TTL.
  - Normalize error messages and surface actionable details.
- Key methods:
  - getUser(): returns user profile and rate limit headers.
  - getProjects(): paginated project listing with caching.
  - createProject(), commitFiles(), getFile(), updateProjectVisibility(), etc.
- Authentication:
  - Uses PRIVATE-TOKEN header for personal access tokens.
  - Supports custom baseUrl for self-hosted GitLab.

```mermaid
classDiagram
class GitLabApiService {
-_baseUrl : string
-_token : string
+constructor(token, baseUrl)
+getUser() Promise~User~
+getProjects(membership, minAccessLevel, perPage) Promise~Project[]~
+createProject(name, isPrivate) Promise~Project~
+commitFiles(projectId, commitRequest) Promise~Commit~
+getFile(projectId, filePath, ref) Promise~Response~
+updateProjectVisibility(projectId, visibility) Promise~void~
}
class GitLabCache {
-_cache : Map
+set(key, data, duration) void
+get(key) any
+clear() void
+isExpired(key) bool
}
GitLabApiService --> GitLabCache : "uses"
```

**Diagram sources**
- [gitlabApiService.ts:18-53](file://app/lib/services/gitlabApiService.ts#L18-L53)
- [gitlabApiService.ts:96-509](file://app/lib/services/gitlabApiService.ts#L96-L509)

**Section sources**
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)

### Types and Data Models
- GitLabUserResponse: User profile fields returned by GitLab.
- GitLabProjectInfo: Project metadata used across the app.
- GitLabProjectResponse: Extended project object including owner.
- GitLabCommitRequest and GitLabCommitAction: Commit payload structures.
- GitLabConnection: Connection state including token type and optional GitLab URL.

These types ensure consistent contracts between routes, services, and UI.

**Section sources**
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)

### UI Integration: BranchSelector
- Calls /api/gitlab-branches with token, gitlabUrl, and projectId.
- Handles errors and updates UI state accordingly.
- Defaults gitlabUrl to https://gitlab.com if not provided.

**Section sources**
- [BranchSelector.tsx:50-90](file://app/components/ui/BranchSelector.tsx#L50-L90)

## Dependency Analysis
- Routes depend on:
  - Security wrapper for request validation.
  - GitLab API v4 endpoints.
  - Internal types for response shaping.
- Service layer depends on:
  - Retry and cache utilities.
  - GitLab API v4 endpoints.
- UI components depend on:
  - Server routes for data retrieval.
  - Internal types for shape consistency.

```mermaid
graph LR
BS["BranchSelector.tsx"] --> RB["api.gitlab-branches.ts"]
BS --> RP["api.gitlab-projects.ts"]
GLS["gitlabApiService.ts"] --> RP
GLS --> RB
RP --> TGL["GitLab.ts"]
RB --> TGL
```

**Diagram sources**
- [BranchSelector.tsx:50-90](file://app/components/ui/BranchSelector.tsx#L50-L90)
- [api.gitlab-projects.ts:1-105](file://app/routes/api.gitlab-projects.ts#L1-L105)
- [api.gitlab-branches.ts:1-144](file://app/routes/api.gitlab-branches.ts#L1-L144)
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)

**Section sources**
- [routes.ts:58-59](file://app/routes.ts#L58-L59)

## Performance Considerations
- Caching: Projects are cached for 5 minutes to reduce repeated API calls.
- Pagination: Project listing uses per_page and page parameters to avoid large payloads.
- Retries: Transient server errors and rate limits trigger exponential backoff retries.
- Sorting: Branches are sorted with default branch first, then alphabetically for predictable UI behavior.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid token: Ensure the token has required scopes (api, read_repository) and is not expired.
- Network connectivity: Verify gitlabUrl is reachable and CORS/network policies allow requests.
- Rate limiting: If encountering 429, wait for reset time indicated by rate limit headers.
- Self-hosted GitLab: Confirm baseUrl points to your instance and API v4 is enabled.

Error mapping examples:
- 401 Unauthorized: Token invalid/expired or insufficient permissions.
- 403 Forbidden: Insufficient token scopes.
- 404 Not Found: Incorrect endpoint or project path.
- 429 Too Many Requests: Exceeded rate limit; back off and retry.

**Section sources**
- [gitlabApiService.ts:129-177](file://app/lib/services/gitlabApiService.ts#L129-L177)
- [api.gitlab-projects.ts:38-52](file://app/routes/api.gitlab-projects.ts#L38-L52)
- [api.gitlab-branches.ts:46-64](file://app/routes/api.gitlab-branches.ts#L46-L64)

## Conclusion
The GitLab integration exposes clear, secure endpoints for project discovery and branch management, with robust error handling and support for self-hosted instances. The service layer adds reliability through retries and caching, while shared types ensure consistency across the stack. Use these endpoints to integrate GitLab workflows, including protected branch awareness and repository operations.

[No sources needed since this section summarizes without analyzing specific files]