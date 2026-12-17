# API Integration & Hooks

<cite>
**Referenced Files in This Document**
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [app/types/GitLab.ts](file://app/types/GitLab.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [app/components/@settings/tabs/gitlab/GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)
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
This document provides detailed API documentation for the GitLab integration layer. It covers:
- Custom hooks and connection management for GitLab
- API route handlers for projects and branches
- Request/response schemas and data transformation pipelines
- Authentication middleware, rate limiting, and caching strategies
- Examples of API calls and integration with application state

The goal is to help developers understand how the frontend connects to GitLab, how requests are secured and limited, and how data flows from GitLab into the application’s UI and stores.

## Project Structure
GitLab integration spans several layers:
- Routes expose server-side endpoints that proxy to GitLab APIs
- A service class encapsulates GitLab API calls, retries, and caching
- Types define request/response contracts
- Security middleware enforces headers, CORS, and IP-based rate limits
- React components and hooks manage connection state and user interactions

```mermaid
graph TB
subgraph "Frontend"
GLT["GitLabTab.tsx"]
GLC["GitLabConnection.tsx"]
end
subgraph "Server Routes"
RProjects["api.gitlab-projects.ts"]
RBranches["api.gitlab-branches.ts"]
end
subgraph "Security"
Sec["security.ts<br/>withSecurity()"]
RL[".server/api/rate-limit.ts"]
end
subgraph "Services"
Svc["gitlabApiService.ts"]
end
subgraph "Types"
T["types/GitLab.ts"]
end
GLT --> GLC
GLC --> RProjects
GLC --> RBranches
RProjects --> Sec
RBranches --> Sec
Sec --> RL
Svc --> T
```

**Diagram sources**
- [app/components/@settings/tabs/gitlab/GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [app/types/GitLab.ts](file://app/types/GitLab.ts)

**Section sources**
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [app/types/GitLab.ts](file://app/types/GitLab.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [app/components/@settings/tabs/gitlab/GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)

## Core Components
- Route handlers:
  - Projects: fetches user’s projects from GitLab, transforms them, returns a normalized payload
  - Branches: fetches branches for a project, enriches default branch info, sorts and returns normalized payload
- Service layer:
  - GitLabApiService: centralized client with retry logic, pagination, caching, and error normalization
- Types:
  - GitLab types define response shapes for users, projects, groups, events, commits, and stats
- Security:
  - withSecurity wraps routes to enforce security headers, CORS, optional auth, and IP-based rate limiting
- Rate limiting:
  - Prefix rules apply to /api/github-* and /api/netlify-*; fallbacks exist for other endpoints
- UI:
  - GitLabTab and GitLabConnection manage connection form, test flow, and display of stats and repositories

**Section sources**
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [app/types/GitLab.ts](file://app/types/GitLab.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [app/components/@settings/tabs/gitlab/GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)

## Architecture Overview
The GitLab integration uses a layered approach:
- Frontend components call server routes with token and base URL
- Server routes validate inputs, call GitLab APIs, transform responses, and return normalized JSON
- Security middleware adds headers, validates origins, applies rate limits, and normalizes errors
- Service layer provides reusable methods with retry and cache

```mermaid
sequenceDiagram
participant UI as "GitLabConnection.tsx"
participant RouteP as "api.gitlab-projects.ts"
participant RouteB as "api.gitlab-branches.ts"
participant Sec as "security.ts"
participant RL as "rate-limit.ts"
participant GL as "GitLab API"
UI->>RouteP : POST {token, gitlabUrl}
RouteP->>Sec : withSecurity(handler)
Sec->>RL : checkIpRateLimit(endpoint)
RL-->>Sec : allowed/resetTime
Sec-->>RouteP : proceed or reject
RouteP->>GL : GET /api/v4/projects?membership=true&per_page=100
GL-->>RouteP : projects[]
RouteP-->>UI : {projects[], total}
UI->>RouteB : POST {token, gitlabUrl, projectId}
RouteB->>Sec : withSecurity(handler)
Sec->>RL : checkIpRateLimit(endpoint)
RL-->>Sec : allowed/resetTime
Sec-->>RouteB : proceed or reject
RouteB->>GL : GET /api/v4/projects/{id}/repository/branches
RouteB->>GL : GET /api/v4/projects/{id}
GL-->>RouteB : branches[], default_branch
RouteB-->>UI : {branches[], defaultBranch, total}
```

**Diagram sources**
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)

## Detailed Component Analysis

### API Route: GitLab Projects
- Endpoint behavior:
  - Accepts JSON body with token and optional gitlabUrl (defaults to https://gitlab.com)
  - Calls GitLab /api/v4/projects with membership and pagination parameters
  - Transforms response fields to internal GitLabProjectInfo shape
  - Returns normalized payload with projects array and total count
- Error handling:
  - 400 when token missing
  - 401 when invalid token
  - 503 on network connectivity issues
  - Generic 500 for unexpected errors
- Security:
  - Wrapped by withSecurity which applies headers, CORS, and IP rate limiting

```mermaid
flowchart TD
Start(["Request Received"]) --> Validate["Validate token present"]
Validate --> |Missing| Err400["Return 400: token required"]
Validate --> |Present| CallGL["Fetch /api/v4/projects"]
CallGL --> Ok{"Response ok?"}
Ok --> |No 401| Err401["Return 401: invalid token"]
Ok --> |No Other| ErrStatus["Return status with error message"]
Ok --> |Yes| Transform["Map to GitLabProjectInfo[]"]
Transform --> Return["Return {projects,total}"]
```

**Diagram sources**
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)

**Section sources**
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)

### API Route: GitLab Branches
- Endpoint behavior:
  - Accepts JSON body with token, optional gitlabUrl, and required projectId
  - Fetches branches list and project details to determine default branch
  - Sorts branches with default first, then alphabetically
  - Returns normalized payload with branches array, defaultBranch, and total
- Error handling:
  - 400 when token or projectId missing
  - 401 when invalid token
  - 404 when project not found or no access
  - 503 on network connectivity issues
  - Generic 500 for unexpected errors
- Security:
  - Wrapped by withSecurity which applies headers, CORS, and IP rate limiting

```mermaid
flowchart TD
Start(["Request Received"]) --> Validate["Validate token and projectId"]
Validate --> |Missing| Err400["Return 400: missing fields"]
Validate --> |Present| FetchBranches["GET /api/v4/projects/{id}/repository/branches"]
FetchBranches --> FetchProject["GET /api/v4/projects/{id}"]
FetchProject --> Transform["Map to BranchInfo[], set isDefault"]
Transform --> Sort["Sort default first, then alphabetical"]
Sort --> Return["Return {branches,defaultBranch,total}"]
```

**Diagram sources**
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)

**Section sources**
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)

### Service Layer: GitLabApiService
- Responsibilities:
  - Encapsulate GitLab API calls with consistent headers and base URL
  - Implement exponential backoff retry for transient failures and rate limits
  - Cache project lists per token and query parameters
  - Normalize errors and provide descriptive messages
  - Expose methods for user, projects, events, groups, snippets, project CRUD, branches, and file commits
- Caching strategy:
  - In-memory Map-based cache with configurable TTL (default 5 minutes)
  - Keys include token and query parameters to avoid cross-user contamination
- Retry strategy:
  - Retries on 5xx and 429 with exponential delay capped at 10 seconds
  - Does not retry on 4xx except 429

```mermaid
classDiagram
class GitLabCache {
+set(key, data, duration)
+get(key) T|null
+clear()
+isExpired(key) boolean
}
class GitLabApiService {
-_baseUrl string
-_token string
+constructor(token, baseUrl)
-_headers
-_request(endpoint, options)
+getUser()
+getProjects(membership, minAccessLevel, perPage)
+getEvents(perPage)
+getGroups(minAccessLevel)
+getSnippets()
+createProject(name, isPrivate)
+getProject(owner, name)
+createBranch(projectId, branchName, ref)
+commitFiles(projectId, commitRequest)
+getFile(projectId, filePath, ref)
+getProjectByPath(projectPath)
+updateProjectVisibility(projectId, visibility)
+createProjectWithFiles(name, isPrivate, files)
+updateProjectWithFiles(projectId, files)
}
GitLabApiService --> GitLabCache : "uses"
```

**Diagram sources**
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)

**Section sources**
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)

### Types: GitLab Contracts
- Defines core response models:
  - GitLabUserResponse, GitLabProjectInfo, GitLabGroupInfo, GitLabEvent, GitLabStats
  - GitLabProjectResponse, GitLabCommitAction, GitLabCommitRequest
- Used by routes and service layer to ensure consistent payloads

**Section sources**
- [app/types/GitLab.ts](file://app/types/GitLab.ts)

### Security Middleware: withSecurity
- Enforces:
  - Security headers (X-Frame-Options, X-Content-Type-Options, CSP, HSTS in production)
  - CORS validation based on origin and configured allowlist
  - Optional authentication gate via requireAuth
  - IP-based rate limiting unless disabled
- Error normalization:
  - Preserves Response objects thrown by routes
  - Detects typed API errors structurally and serializes their body
  - Sanitizes messages to prevent sensitive information leakage

```mermaid
flowchart TD
Req(["Incoming Request"]) --> Options{"Method OPTIONS?"}
Options --> |Yes| CorsCheck["Validate Origin and Method"]
CorsCheck --> CorsResp["Return 204 or 403 with headers"]
Options --> |No| OriginCheck["Validate Origin"]
OriginCheck --> Allowed{"Origin allowed?"}
Allowed --> |No| Reject403["Return 403 with headers"]
Allowed --> |Yes| Methods{"Allowed methods?"}
Methods --> |No| Reject405["Return 405 with headers"]
Methods --> |Yes| RateLimit["checkIpRateLimit"]
RateLimit --> Denied{"Denied?"}
Denied --> |Yes| Reject429["Return rate limit response"]
Denied --> |No| Auth{"requireAuth?"}
Auth --> |Yes| Session["Load session"]
Session --> Valid{"Session valid?"}
Valid --> |No| Reject401["Return unauthorized"]
Valid --> |Yes| Handler["Execute handler"]
Auth --> |No| Handler
Handler --> Headers["Apply security headers"]
Headers --> Resp["Return Response"]
```

**Diagram sources**
- [app/lib/security.ts](file://app/lib/security.ts)

**Section sources**
- [app/lib/security.ts](file://app/lib/security.ts)

### Rate Limiting
- Global prefix rules:
  - /api/github-*: 30 requests per minute
  - /api/netlify-*: 20 requests per minute
- Fallback rule:
  - IP dimension: 100 requests per 15 minutes
- GitLab-specific endpoints (/api/gitlab-*) do not have explicit prefix rules; they fall back to the generic IP rule.

**Section sources**
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)

### UI Integration: GitLabTab and GitLabConnection
- GitLabTab:
  - Manages connection lifecycle, tests connection, displays stats and repository list
  - Integrates permissions control for read_projects action
- GitLabConnection:
  - Renders form for token and GitLab URL
  - Calls connect/disconnect via useGitLabConnection hook
  - Shows connection status and links to GitLab dashboard

```mermaid
sequenceDiagram
participant Tab as "GitLabTab.tsx"
participant Conn as "GitLabConnection.tsx"
participant Hook as "useGitLabConnection"
participant Route as "api.gitlab-projects.ts"
Tab->>Conn : render with fetchStatsOnConnect
Conn->>Hook : connect(token, gitlabUrl)
Hook->>Route : POST {token, gitlabUrl}
Route-->>Hook : {projects,total}
Hook-->>Conn : update connection state
Conn-->>Tab : show stats and repositories
```

**Diagram sources**
- [app/components/@settings/tabs/gitlab/GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)

**Section sources**
- [app/components/@settings/tabs/gitlab/GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)

## Dependency Analysis
- Routes depend on:
  - withSecurity for headers, CORS, and rate limiting
  - GitLab API for data retrieval
- Service depends on:
  - Types for contract consistency
  - In-memory cache for performance
- UI depends on:
  - Routes for data fetching
  - Security indirectly through routes

```mermaid
graph LR
UI["GitLabTab.tsx / GitLabConnection.tsx"] --> Routes["api.gitlab-projects.ts / api.gitlab-branches.ts"]
Routes --> Sec["security.ts"]
Sec --> RL[".server/api/rate-limit.ts"]
Routes --> GL["GitLab API"]
Svc["gitlabApiService.ts"] --> Types["types/GitLab.ts"]
```

**Diagram sources**
- [app/components/@settings/tabs/gitlab/GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [app/types/GitLab.ts](file://app/types/GitLab.ts)

**Section sources**
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/.server/api/rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [app/lib/services/gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [app/types/GitLab.ts](file://app/types/GitLab.ts)

## Performance Considerations
- Caching:
  - Project lists are cached per token and query parameters with a 5-minute TTL to reduce API calls
- Retry:
  - Exponential backoff mitigates transient failures and respects rate limits
- Pagination:
  - Limits max pages to prevent excessive API usage
- Sorting:
  - Default branch prioritization improves UX without extra network cost

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing token or project ID:
  - Ensure the request body includes token and projectId where required
- Invalid token:
  - Verify token validity and scopes (api, read_repository)
- Network connectivity:
  - Check outbound connectivity to GitLab instance URL
- Rate limiting:
  - If hitting limits, wait for reset window or adjust usage patterns
- CORS or origin restrictions:
  - Confirm origin is allowed in environment configuration

**Section sources**
- [app/routes/api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [app/routes/api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [app/lib/security.ts](file://app/lib/security.ts)

## Conclusion
The GitLab integration layer provides secure, resilient, and performant access to GitLab resources. Routes normalize data and handle errors consistently, while the service layer centralizes API interactions with retry and caching. Security middleware ensures safe headers, CORS enforcement, and rate limiting. The UI integrates seamlessly with these components to offer a smooth connection and repository management experience.

[No sources needed since this section summarizes without analyzing specific files]