# GitHub Template API

<cite>
**Referenced Files in This Document**
- [api.github-template.ts](file://app/routes/api.github-template.ts)
- [api.github-branches.ts](file://app/routes/api.github-branches.ts)
- [api.github-stats.ts](file://app/routes/api.github-stats.ts)
- [api.github-user.ts](file://app/routes/api.github-user.ts)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [template.ts](file://app/types/template.ts)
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
This document provides detailed API documentation for GitHub template operations exposed by the application. It covers:
- Template repository management and cloning via server-side routes
- Branch listing and metadata retrieval
- Repository statistics aggregation
- Authentication, rate limiting, and retry strategies
- Handling large repositories and template customization options

The endpoints are implemented as server routes that proxy to the GitHub REST API with robust error handling, environment-aware fallbacks, and rate limit protection.

## Project Structure
The GitHub-related functionality is organized into:
- Server routes under app/routes that expose HTTP endpoints
- A reusable GitHub API service class for authenticated requests
- Rate limiting middleware for protecting endpoints
- Shared types for templates and GitHub data models

```mermaid
graph TB
subgraph "Routes"
T["/api/github-template"]
B["/api/github-branches"]
S["/api/github-stats"]
U["/api/github-user"]
end
subgraph "Services"
G["GitHubApiServiceClass"]
end
subgraph "Rate Limiting"
R["Server Rate Limiter"]
end
subgraph "External"
GH["GitHub REST API"]
end
T --> GH
B --> GH
S --> GH
U --> GH
G --> GH
R --> B
R --> S
R --> U
```

**Diagram sources**
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

**Section sources**
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

## Core Components
- Template loader route: fetches and returns text files from a GitHub repository (template), with environment-specific strategies and size filtering.
- Branches route: lists branches for a given owner/repo, marks default branch, and sorts results.
- Stats route: aggregates user repositories, counts, languages, and recent activity.
- User route: retrieves authenticated user profile and supports actions like listing repos, branches, search, and token retrieval.
- GitHubApiServiceClass: encapsulates authenticated requests, pagination, and comprehensive stats generation.
- Rate limiter: enforces per-endpoint budgets and returns standardized 429 responses with Retry-After headers.

Key responsibilities:
- Authentication: tokens sourced from cookies, environment variables, or request body where applicable.
- Rate limiting: server-side budget enforcement; GitHub API rate limits surfaced to clients.
- Large repo handling: batching, size filters, archive fallbacks, and content decoding safeguards.

**Section sources**
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

## Architecture Overview
The system uses server routes to interact with GitHub’s REST API. Each route authenticates via bearer tokens, applies server-side rate limiting where configured, and returns normalized JSON payloads. The template route includes environment detection to optimize fetching (Cloudflare vs non-Cloudflare).

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "API Route"
participant Limiter as "Rate Limiter"
participant Service as "GitHubApiServiceClass"
participant GH as "GitHub REST API"
Client->>Route : HTTP Request
Route->>Limiter : checkScopedRateLimit()
alt Allowed
Route->>GH : Authenticated Request
GH-->>Route : Response
Route-->>Client : Normalized JSON
else Denied
Route-->>Client : 429 with Retry-After
end
```

**Diagram sources**
- [rate-limit.ts:256-309](file://app/lib/.server/api/rate-limit.ts#L256-L309)
- [githubApiService.ts:46-73](file://app/lib/services/githubApiService.ts#L46-L73)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)

## Detailed Component Analysis

### Template Repository Management (/api/github-template)
Purpose:
- Retrieve text-based files from a GitHub repository to use as a starter template.
- Support both Cloudflare and non-Cloudflare environments with optimized strategies.
- Filter out binary and oversized files to keep responses manageable.

Key behaviors:
- Authentication: optional GitHub token; if invalid, falls back to unauthenticated access for public repos.
- Environment detection: chooses between Contents API tree traversal or release/archive fallbacks.
- File filtering: excludes .git, skips binary files, and limits file sizes unless they are lockfiles.
- Batching: fetches contents in small batches with delays to respect API quotas.
- Error handling: distinguishes rate limit errors from missing repositories and returns clear messages.

Request:
- GET /api/github-template?repo=owner/name

Response:
- Array of { name, path, content } for text files only.

Error handling:
- 400 when repo is missing.
- 500 with details on failures, including rate limit guidance.

```mermaid
flowchart TD
Start(["GET /api/github-template"]) --> Validate["Validate 'repo' param"]
Validate --> |Missing| Err400["Return 400"]
Validate --> DetectEnv["Detect runtime environment"]
DetectEnv --> CF{"Cloudflare?"}
CF --> |Yes| CFPath["fetchCloudflareTemplate()"]
CF --> |No| ZipPath["fetchRepoContentsZip()"]
CFPath --> Filter[".git filter + size/text checks"]
ZipPath --> Filter
Filter --> Return["Return filtered files"]
Err400 --> End(["End"])
Return --> End
```

**Diagram sources**
- [api.github-template.ts:26-44](file://app/routes/api.github-template.ts#L26-L44)
- [api.github-template.ts:46-67](file://app/routes/api.github-template.ts#L46-L67)
- [api.github-template.ts:69-168](file://app/routes/api.github-template.ts#L69-L168)
- [api.github-template.ts:170-300](file://app/routes/api.github-template.ts#L170-L300)
- [api.github-template.ts:302-329](file://app/routes/api.github-template.ts#L302-L329)
- [api.github-template.ts:331-366](file://app/routes/api.github-template.ts#L331-L366)

**Section sources**
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)

### Branch Operations (/api/github-branches)
Purpose:
- List branches for a specified repository, identify the default branch, and sort results.

Authentication:
- Supports POST with token in body or GET with cookie-derived token for backward compatibility.

Request:
- GET /api/github-branches?owner=&repo=
- POST /api/github-branches with { owner, repo, token }

Response:
- { branches: [{ name, sha, protected, isDefault }], defaultBranch, total }

Error handling:
- 400 for missing parameters.
- 401 if token is missing or invalid.
- 404 if repository not found.
- 500/503 for network/API failures.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "Branches Route"
participant GH as "GitHub REST API"
Client->>Route : GET/POST with owner/repo/token
Route->>Route : Validate inputs
Route->>GH : GET /repos/{owner}/{repo}
GH-->>Route : Repo info (default_branch)
Route->>GH : GET /repos/{owner}/{repo}/branches?per_page=100
GH-->>Route : Branches list
Route->>Route : Mark default, sort
Route-->>Client : { branches, defaultBranch, total }
```

**Diagram sources**
- [api.github-branches.ts:20-166](file://app/routes/api.github-branches.ts#L20-L166)

**Section sources**
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

### Repository Metadata and Statistics (/api/github-stats)
Purpose:
- Aggregate comprehensive GitHub statistics for the authenticated user, including repositories, languages, stars/forks, and recent activity.

Authentication:
- Requires a valid GitHub token from cookies/env.

Request:
- GET /api/github-stats

Response:
- Aggregated stats object with repos, organizations, recentActivity, languages, totals, and timestamps.

Error handling:
- 401 if token missing.
- 500 with details on failures.

```mermaid
flowchart TD
Start(["GET /api/github-stats"]) --> Auth["Resolve GitHub token"]
Auth --> |Missing| E401["Return 401"]
Auth --> User["GET /user"]
User --> Repos["Paginate /user/repos"]
Repos --> BranchCounts["Fetch branch counts (first 50 repos)"]
BranchCounts --> Compute["Compute stats and aggregations"]
Compute --> Return["Return stats JSON"]
E401 --> End(["End"])
Return --> End
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)

**Section sources**
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)

### User Profile and Actions (/api/github-user)
Purpose:
- Retrieve authenticated user profile.
- Provide actions for listing repositories, branches, searching repositories, and retrieving the token for git authentication.

Authentication:
- Token resolved from cookies/env.

Actions:
- get_repos: list user repositories.
- get_branches: list branches for a specific repo.
- get_token: return the GitHub token for client git usage.
- search_repos: search repositories by query.

Request:
- GET /api/github-user
- POST /api/github-user with action payload

Response:
- User profile or action-specific result.

Error handling:
- 401 if token missing.
- 400 for invalid action or missing params.
- 500 for processing errors.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "User Route"
participant GH as "GitHub REST API"
Client->>Route : GET /api/github-user
Route->>GH : GET /user
GH-->>Route : User profile
Route-->>Client : { login, name, avatar_url, html_url, type }
Client->>Route : POST action (get_repos/get_branches/search_repos/get_token)
Route->>GH : Appropriate endpoint(s)
GH-->>Route : Data
Route-->>Client : Action response
```

**Diagram sources**
- [api.github-user.ts:4-70](file://app/routes/api.github-user.ts#L4-L70)
- [api.github-user.ts:72-287](file://app/routes/api.github-user.ts#L72-L287)

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)

### GitHub API Service Class
Purpose:
- Centralize authenticated requests, pagination, and comprehensive stats generation.

Key methods:
- configure(): set token and baseURL.
- _makeRequestInternal(): perform fetch with proper headers and error mapping.
- getAuthenticatedUser(), getAllUserRepositories(): user and repo listing with pagination.
- getDetailedRepositoryInfo(): enrich repo with branches and metrics.
- getDetailedRepositoriesInfo(): batched enrichment with delays.
- calculateRepositoryStats(): aggregate language and health metrics.
- generateComprehensiveStats(): assemble full stats payload.
- fetchUser()/fetchStats(): convenience methods combining calls.

```mermaid
classDiagram
class GitHubApiServiceClass {
-_config : GitHubApiServiceConfig
-_baseURL : string
+configure(config)
-_makeRequestInternal(endpoint, options) Promise~T~
+getAuthenticatedUser() Promise~GitHubUserResponse~
+getAllUserRepositories() Promise~GitHubRepoInfo[]~
+getDetailedRepositoryInfo(owner, repo) Promise~DetailedRepoInfo~
+getRepositoryBranches(owner, repo) Promise~GitHubBranch[]~
+getDetailedRepositoriesInfo(repos, batchSize, delayMs) Promise~DetailedRepoInfo[]~
+calculateRepositoryStats(repos) Object
+generateComprehensiveStats(userData) Promise~GitHubStats~
+fetchUser(token, tokenType) Promise~{user, rateLimit}~
+fetchStats(token, tokenType) Promise~GitHubStats~
}
```

**Diagram sources**
- [githubApiService.ts:29-454](file://app/lib/services/githubApiService.ts#L29-L454)

**Section sources**
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)

### Rate Limiting
Purpose:
- Enforce server-side rate limits across dimensions (ip, owner, model, run) and provide standardized 429 responses with Retry-After headers.

Behavior:
- Prefix rules apply to /api/github-* endpoints.
- Scoped checks consider available identities; missing ones are skipped.
- Returns canonical error with Retry-After and X-RateLimit-* headers.

```mermaid
flowchart TD
Req(["Incoming Request"]) --> CheckIP["checkIpRateLimit()"]
CheckIP --> |Denied| R429["429 with Retry-After"]
CheckIP --> |Allowed| Scoped["checkScopedRateLimit()"]
Scoped --> |Denied| R429
Scoped --> |Allowed| Proceed["Proceed to route handler"]
```

**Diagram sources**
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)
- [rate-limit.ts:218-238](file://app/lib/.server/api/rate-limit.ts#L218-L238)
- [rate-limit.ts:256-309](file://app/lib/.server/api/rate-limit.ts#L256-L309)
- [rate-limit.ts:315-339](file://app/lib/.server/api/rate-limit.ts#L315-L339)

**Section sources**
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

## Dependency Analysis
- Routes depend on GitHub REST API and each other minimally; they share common patterns for auth and error handling.
- githubApiService.ts centralizes authenticated requests and pagination logic used by higher-level flows.
- rate-limit.ts provides shared enforcement for endpoints that opt-in via configuration.

```mermaid
graph LR
A["api.github-template.ts"] --> GH["GitHub REST API"]
B["api.github-branches.ts"] --> GH
C["api.github-stats.ts"] --> GH
D["api.github-user.ts"] --> GH
E["githubApiService.ts"] --> GH
F["rate-limit.ts"] --> B
F --> C
F --> D
```

**Diagram sources**
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

**Section sources**
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

## Performance Considerations
- Batched API calls: template contents fetched in small batches with delays to avoid overwhelming GitHub.
- Size filtering: template route excludes large files and binaries to reduce payload size.
- Pagination: stats and user repos use pagination to handle large datasets efficiently.
- Archive fallbacks: template route uses release zipball or branch archives when Contents API is rate-limited or unavailable.
- Rate limiting: server-side budgets protect against abuse and ensure fair usage.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing repository parameter: ensure repo query param is provided to /api/github-template.
- Invalid or missing GitHub token: verify token presence in cookies/env or POST body for branches.
- Rate limit exceeded: set GITHUB_TOKEN to raise GitHub API limits; client should honor Retry-After headers.
- Network errors: check connectivity; some routes return 503 for connection failures.
- Permission errors: ensure token has sufficient permissions for read-only operations; create/modify requires additional scopes.

**Section sources**
- [api.github-template.ts:78-89](file://app/routes/api.github-template.ts#L78-L89)
- [api.github-branches.ts:65-88](file://app/routes/api.github-branches.ts#L65-L88)
- [api.github-stats.ts:20-39](file://app/routes/api.github-stats.ts#L20-L39)
- [api.github-user.ts:19-38](file://app/routes/api.github-user.ts#L19-L38)
- [rate-limit.ts:315-339](file://app/lib/.server/api/rate-limit.ts#L315-L339)

## Conclusion
The GitHub Template API provides robust, secure, and efficient access to template repositories, branch information, and user statistics. It integrates authentication, rate limiting, and resilient fetching strategies to handle large repositories and API constraints gracefully. Clients should implement retries honoring Retry-After headers and ensure tokens are properly configured for optimal performance.

[No sources needed since this section summarizes without analyzing specific files]