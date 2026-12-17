# Repository Operations

<cite>
**Referenced Files in This Document**
- [api.github-user.ts](file://app/routes/api.github-user.ts)
- [api.system.git-info.ts](file://app/route s/api.system.git-info.ts)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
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
This document provides comprehensive API documentation for GitHub repository operations exposed by the application’s server routes. It focuses on three POST actions:
- get_repos: Fetches the authenticated user’s repositories sorted by updated date.
- search_repos: Searches repositories using query parameters and supports pagination via per_page.
- get_token: Returns a GitHub token suitable for git authentication.

The endpoints accept both JSON and form data payloads, return normalized repository metadata (stars, forks, topics, languages), and include error handling for missing fields and GitHub API errors. Rate limiting is applied at the route level to protect against abuse and respect GitHub API constraints.

## Project Structure
The repository operations are implemented as React Router server-side routes under app/routes. The primary endpoint for these operations is api.github-user.ts, which exposes a single POST action that dispatches based on an action field. A secondary legacy route exists in api.system.git-info.ts for GET-based operations.

```mermaid
graph TB
Client["Client App"] --> Route["POST /api/github-user<br/>action dispatcher"]
Route --> GHUser["GitHub User Profile"]
Route --> GetRepos["get_repos"]
Route --> SearchRepos["search_repos"]
Route --> GetToken["get_token"]
GetRepos --> GHAPI["GitHub API /user/repos"]
SearchRepos --> GHAPI2["GitHub API /search/repositories"]
GetToken --> Local["Local Token Resolution"]
```

**Diagram sources**
- [api.github-user.ts:72-286](file://app/routes/api.github-user.ts#L72-L286)

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.system.git-info.ts:1-335](file://app/route s/api.system.git-info.ts#L1-L335)

## Core Components
- Endpoint: POST /api/github-user
  - Action: get_repos
    - Purpose: Fetch the authenticated user’s repositories sorted by updated date.
    - Request schema:
      - JSON body: { "action": "get_repos" }
      - Form data: action=get_repos
    - Response:
      - repos: Array of repository objects with id, name, full_name, html_url, description, private, language, updated_at, stargazers_count, forks_count, topics.
    - Notes:
      - Sorting is performed by updated date on the GitHub side.
      - Per-page parameter is accepted but not used in this action; the implementation fetches up to 100 items.
  - Action: search_repos
    - Purpose: Search repositories using a query string.
    - Request schema:
      - JSON body: { "action": "search_repos", "query": "<string>", "per_page": <number> }
      - Form data: action=search_repos&query=<string>&per_page=<number>
    - Response:
      - repos: Array of repository objects including owner.login and owner.avatar_url.
      - total_count: Number of matching repositories.
      - incomplete_results: Boolean indicating if results may be truncated.
    - Notes:
      - Results are sorted by updated date.
      - Missing query returns a 400 error.
  - Action: get_token
    - Purpose: Return a GitHub token for git authentication.
    - Request schema:
      - JSON body: { "action": "get_token" }
      - Form data: action=get_token
    - Response:
      - token: String containing the resolved GitHub token.
    - Notes:
      - Token resolution order: cookie-stored keys, Cloudflare environment variables, process.env variables.

Error handling:
- Missing required fields:
  - search_repos without query returns { error: "Search query is required" } with status 400.
- Authentication:
  - If no GitHub token is found, returns { error: "GitHub token not found" } with status 401.
- GitHub API errors:
  - Non-ok responses from GitHub throw errors that are caught and returned as { error: "Failed to process GitHub request", details: ... } with status 500.

Rate limiting:
- The action is wrapped with security middleware enabling rate limiting.
- Prefix rule applies to /api/github-* endpoints with a window of 60 seconds and maxRequests of 30.

**Section sources**
- [api.github-user.ts:72-286](file://app/routes/api.github-user.ts#L72-L286)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

## Architecture Overview
The POST /api/github-user endpoint acts as a dispatcher for multiple GitHub-related actions. It resolves the GitHub token from multiple sources, validates inputs, calls the GitHub REST API, normalizes responses, and returns structured JSON.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "POST /api/github-user"
participant S as "Security Middleware"
participant G as "GitHub API"
C->>R : POST {action, optional fields}
R->>S : Validate and apply rate limit
S-->>R : Allow or reject
alt get_repos
R->>G : GET /user/repos?sort=updated&per_page=100
G-->>R : Repositories array
R-->>C : { repos : [...] }
else search_repos
R->>G : GET /search/repositories?q=...&per_page=...&sort=updated
G-->>R : { items : [...], total_count, incomplete_results }
R-->>C : { repos : [...], total_count, incomplete_results }
else get_token
R-->>C : { token : "<token>" }
end
```

**Diagram sources**
- [api.github-user.ts:72-286](file://app/routes/api.github-user.ts#L72-L286)

## Detailed Component Analysis

### POST /api/github-user — get_repos
- Behavior:
  - Resolves GitHub token from cookies, environment variables, and context.
  - Calls GitHub /user/repos with sort=updated and per_page=100.
  - Normalizes response fields to ensure consistent types and defaults.
- Request schemas:
  - JSON: { "action": "get_repos" }
  - Form: action=get_repos
- Response structure:
  - repos: Array of objects with id, name, full_name, html_url, description, private, language, updated_at, stargazers_count, forks_count, topics.
- Pagination:
  - The action does not honor per_page; it always requests up to 100 items. Clients should consider caching or additional logic if more pages are needed.
- Error handling:
  - Missing token: 401 with { error: "GitHub token not found" }.
  - GitHub API non-ok: throws error, caught and returned as 500 with { error: "Failed to process GitHub request", details: ... }.

```mermaid
flowchart TD
Start(["Start get_repos"]) --> ResolveToken["Resolve GitHub token"]
ResolveToken --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 { error: 'GitHub token not found' }"]
HasToken --> |Yes| CallAPI["Call GitHub /user/repos?sort=updated&per_page=100"]
CallAPI --> Ok{"Response ok?"}
Ok --> |No| Err500["Throw error -> Return 500 { error: 'Failed to process GitHub request', details: ... }"]
Ok --> |Yes| Normalize["Normalize repo fields and defaults"]
Normalize --> Return["Return { repos: [...] }"]
```

**Diagram sources**
- [api.github-user.ts:113-156](file://app/routes/api.github-user.ts#L113-L156)

**Section sources**
- [api.github-user.ts:113-156](file://app/routes/api.github-user.ts#L113-L156)

### POST /api/github-user — search_repos
- Behavior:
  - Validates presence of query parameter.
  - Calls GitHub /search/repositories with q, per_page, and sort=updated.
  - Normalizes items into a consistent shape and includes owner information.
- Request schemas:
  - JSON: { "action": "search_repos", "query": "<string>", "per_page": <number> }
  - Form: action=search_repos&query=<string>&per_page=<number>
- Response structure:
  - repos: Array of objects with id, name, full_name, html_url, description, private, language, updated_at, stargazers_count, forks_count, topics, owner.login, owner.avatar_url.
  - total_count: Number of matches.
  - incomplete_results: Boolean flag.
- Pagination:
  - per_page controls page size; clients can implement client-side pagination using total_count.
- Error handling:
  - Missing query: 400 with { error: "Search query is required" }.
  - Missing token: 401 with { error: "GitHub token not found" }.
  - GitHub API non-ok: 500 with { error: "Failed to process GitHub request", details: ... }.

```mermaid
flowchart TD
Start(["Start search_repos"]) --> ValidateQuery{"Query provided?"}
ValidateQuery --> |No| Err400["Return 400 { error: 'Search query is required' }"]
ValidateQuery --> |Yes| ResolveToken["Resolve GitHub token"]
ResolveToken --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 { error: 'GitHub token not found' }"]
HasToken --> |Yes| CallAPI["Call GitHub /search/repositories?q=...&per_page=...&sort=updated"]
CallAPI --> Ok{"Response ok?"}
Ok --> |No| Err500["Throw error -> Return 500 { error: 'Failed to process GitHub request', details: ... }"]
Ok --> Normalize["Normalize items and include owner info"]
Normalize --> Return["Return { repos: [...], total_count, incomplete_results }"]
```

**Diagram sources**
- [api.github-user.ts:204-268](file://app/routes/api.github-user.ts#L204-L268)

**Section sources**
- [api.github-user.ts:204-268](file://app/routes/api.github-user.ts#L204-L268)

### POST /api/github-user — get_token
- Behavior:
  - Resolves GitHub token from multiple sources and returns it to the client for git authentication.
- Request schemas:
  - JSON: { "action": "get_token" }
  - Form: action=get_token
- Response structure:
  - token: String containing the resolved GitHub token.
- Error handling:
  - Missing token: 401 with { error: "GitHub token not found" }.

```mermaid
flowchart TD
Start(["Start get_token"]) --> ResolveToken["Resolve GitHub token"]
ResolveToken --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 { error: 'GitHub token not found' }"]
HasToken --> |Yes| Return["Return { token: '<token>' }"]
```

**Diagram sources**
- [api.github-user.ts:197-202](file://app/routes/api.github-user.ts#L197-L202)

**Section sources**
- [api.github-user.ts:197-202](file://app/routes/api.github-user.ts#L197-L202)

### Legacy GET /api/system/git-info — getRepos
- Behavior:
  - Uses server-side token from environment or Authorization header.
  - Calls GitHub /user/repos?per_page=100&sort=updated.
  - Aggregates stats across repositories and gists.
- Request schema:
  - Query param: action=getRepos
- Response structure:
  - repos: Array of repository objects.
  - stats: { totalStars, totalForks, languages, totalGists }.
- Notes:
  - Language statistics are computed from top-level language fields; detailed per-repo language breakdowns are intentionally omitted to avoid rate limiting.

```mermaid
flowchart TD
Start(["Start getRepos"]) --> ResolveToken["Resolve server token"]
ResolveToken --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 { error: 'No GitHub token available' }"]
HasToken --> |Yes| CallAPI["Call GitHub /user/repos?per_page=100&sort=updated"]
CallAPI --> Ok{"Response ok?"}
Ok --> |No| Err500["Return 500 { error: 'GitHub API error: <status>' }"]
Ok --> Aggregate["Aggregate stars/forks/language stats"]
Aggregate --> Return["Return { repos, stats }"]
```

**Diagram sources**
- [api.system.git-info.ts:145-226](file://app/route s/api.system.git-info.ts#L145-L226)

**Section sources**
- [api.system.git-info.ts:145-226](file://app/route s/api.system.git-info.ts#L145-L226)

## Dependency Analysis
- Security and rate limiting:
  - The action is protected by withSecurity middleware enabling rate limiting.
  - Prefix rules apply to /api/github-* endpoints with a 60-second window and 30 requests maximum.
- GitHub API service:
  - A dedicated service class handles authenticated requests, error normalization, and pagination patterns.
  - It demonstrates best practices for handling GitHub API errors and fetching rate limit information.

```mermaid
graph TB
Route["POST /api/github-user"] --> Security["withSecurity(rateLimit=true)"]
Security --> Limit["Prefix rule '/api/github-'"]
Route --> GHService["GitHubApiServiceClass"]
GHService --> Requests["_makeRequestInternal()"]
Requests --> Errors["Error normalization & status mapping"]
```

**Diagram sources**
- [api.github-user.ts:283-286](file://app/routes/api.github-user.ts#L283-L286)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)
- [githubApiService.ts:51-73](file://app/lib/services/githubApiService.ts#L51-L73)

**Section sources**
- [api.github-user.ts:283-286](file://app/routes/api.github-user.ts#L283-L286)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)
- [githubApiService.ts:51-73](file://app/lib/services/githubApiService.ts#L51-L73)

## Performance Considerations
- Pagination:
  - get_repos does not support per_page; it fetches up to 100 items. For larger datasets, consider implementing client-side pagination or using the GitHubApiService getAllUserRepositories method which paginates automatically.
- Rate limiting:
  - The route-level limiter restricts requests to 30 per minute for /api/github-* prefixes.
  - GitHub API rate limits apply; use the GitHubApiService fetchUser method to retrieve rate limit information when needed.
- Network efficiency:
  - Avoid unnecessary repeated calls; cache repository lists where appropriate.
  - Use search_repos with per_page to control payload size.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing required fields:
  - search_repos without query returns 400 with { error: "Search query is required" }. Ensure query is included in the request.
- Authentication failures:
  - If no GitHub token is found, the endpoint returns 401 with { error: "GitHub token not found" }. Verify token resolution from cookies, environment variables, or context.
- GitHub API errors:
  - Non-ok responses result in 500 with { error: "Failed to process GitHub request", details: ... }. Check network connectivity and token permissions.
- Rate limiting:
  - Exceeding the route-level limit will trigger rejection. Monitor usage and implement backoff strategies.
  - GitHub API rate limits can be checked via the GitHubApiService fetchUser method.

**Section sources**
- [api.github-user.ts:204-268](file://app/routes/api.github-user.ts#L204-L268)
- [api.github-user.ts:113-156](file://app/routes/api.github-user.ts#L113-L156)
- [githubApiService.ts:412-424](file://app/lib/services/githubApiService.ts#L412-L424)

## Conclusion
The POST /api/github-user endpoint provides a unified interface for GitHub repository operations with robust error handling, normalized responses, and rate limiting. Use get_repos for listing user repositories, search_repos for querying repositories with pagination, and get_token for retrieving a GitHub token. For advanced pagination and rate limit awareness, leverage the GitHubApiService methods.

[No sources needed since this section summarizes without analyzing specific files]