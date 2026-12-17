# Statistics & Analytics API

<cite>
**Referenced Files in This Document**
- [api.github-stats.ts](file://app/routes/api.github-stats.ts)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
- [useGitHubStats.ts](file://app/lib/hooks/useGitHubStats.ts)
- [security.ts](file://app/lib/security.ts)
- [GitHub.ts](file://app/types/GitHub.ts)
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
This document provides comprehensive API documentation for the GitHub statistics and analytics endpoints used to collect repository metrics, user activity statistics, and performance analytics. It covers data aggregation patterns, caching strategies for expensive calculations, response formatting for dashboard displays, rate limiting behavior, data retention considerations, and privacy aspects of statistical data collection.

## Project Structure
The statistics feature is implemented as a server route that aggregates GitHub data and returns a structured payload suitable for dashboards. A client hook orchestrates fetching, caching, and refreshing of stats.

```mermaid
graph TB
Client["Client App"] --> Route["/api/github-stats<br/>Route Handler"]
Route --> Security["Security Wrapper<br/>Rate Limit + Headers"]
Route --> GHUser["GET /user"]
Route --> GHRepos["GET /user/repos (paginated)"]
Route --> GHBranches["GET /repos/{owner}/{repo}/branches?per_page=1"]
Route --> Aggregate["Aggregate Stats"]
Aggregate --> Response["JSON Payload"]
ClientHook["useGitHubStats Hook"] --> |Optional direct path| Service["GitHubApiService"]
Service --> GHUser
Service --> GHRepos
Service --> GHBranches
Service --> Aggregate
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [githubApiService.ts:78-407](file://app/lib/services/githubApiService.ts#L78-L407)
- [useGitHubStats.ts:150-240](file://app/lib/hooks/useGitHubStats.ts#L150-L240)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)

**Section sources**
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [useGitHubStats.ts:1-322](file://app/lib/hooks/useGitHubStats.ts#L1-L322)
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)

## Core Components
- Server route handler for GitHub statistics aggregation
- Security wrapper providing rate limiting and security headers
- Client-side hook for fetching, caching, and refreshing stats
- GitHub API service for authenticated calls and detailed metrics
- Type definitions for responses and connection state

Key responsibilities:
- Authenticate via token from cookies or environment
- Fetch user profile and repositories with pagination
- Enrich repository data with branch counts and other metrics
- Aggregate totals and language statistics
- Return a normalized JSON payload for dashboards

**Section sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [githubApiService.ts:78-407](file://app/lib/services/githubApiService.ts#L78-L407)
- [useGitHubStats.ts:150-240](file://app/lib/hooks/useGitHubStats.ts#L150-L240)
- [GitHub.ts:118-143](file://app/types/GitHub.ts#L118-L143)

## Architecture Overview
The endpoint is protected by a security wrapper that enforces allowed methods, CORS, and IP-based rate limiting. The route fetches GitHub data, aggregates it, and returns a standardized JSON object. The client hook can either call this server route or use the GitHub API service directly when running on the client.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Route /api/github-stats"
participant S as "Security Wrapper"
participant G as "GitHub API"
participant H as "Hook useGitHubStats"
C->>R : GET /api/github-stats
R->>S : withSecurity(handler, {rateLimit : true})
S-->>R : Allow or Rate Limit Response
R->>G : GET /user
G-->>R : User Profile
R->>G : GET /user/repos (pagination)
G-->>R : Repositories
R->>G : GET /repos/{owner}/{repo}/branches?per_page=1
G-->>R : Branch Link Header
R->>R : Aggregate stats
R-->>C : JSON Stats
Note over H,C : Optional client path uses GitHubApiService
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [githubApiService.ts:78-407](file://app/lib/services/githubApiService.ts#L78-L407)
- [useGitHubStats.ts:150-240](file://app/lib/hooks/useGitHubStats.ts#L150-L240)

## Detailed Component Analysis

### Endpoint: GET /api/github-stats
- Purpose: Return aggregated GitHub statistics for the authenticated user.
- Authentication: Token resolved from cookie or environment variables; if missing, returns 401.
- Rate limiting: Enabled via security wrapper.
- Data sources:
  - User profile
  - Repositories (paginated)
  - Branch counts via Link header for up to 50 repos
- Aggregation:
  - Public/private repo counts
  - Total stars/forks
  - Language distribution
  - Repository list normalized for display
- Response format: JSON object conforming to GitHubStats type.

```mermaid
flowchart TD
Start(["Request Received"]) --> Auth["Resolve GitHub Token"]
Auth --> HasToken{"Token Present?"}
HasToken --> |No| Err401["Return 401 Unauthorized"]
HasToken --> |Yes| GetUser["GET /user"]
GetUser --> UserOK{"Response OK?"}
UserOK --> |No| Err401
UserOK --> |Yes| GetRepos["GET /user/repos (paginate)"]
GetRepos --> Branches["GET branches per_repo?per_page=1 (limit 50)"]
Branches --> Aggregate["Compute totals and languages"]
Aggregate --> Normalize["Normalize repo fields"]
Normalize --> Return["Return JSON Stats"]
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)

**Section sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)

### Security Wrapper and Rate Limiting
- Allowed methods: Configurable per route; the stats route allows GET only.
- Rate limiting: IP-based limiter applied before handler execution; returns canonical error when unavailable or blocked.
- Security headers: Applied to all responses, including errors.
- CORS: Origin validation and exposure of Retry-After and X-RateLimit-Reset headers.

```mermaid
flowchart TD
Req(["Incoming Request"]) --> CheckMethod["Check allowedMethods"]
CheckMethod --> MethodOK{"Allowed?"}
MethodOK --> |No| M405["405 Method Not Allowed"]
MethodOK --> |Yes| Rate["checkIpRateLimit"]
Rate --> RLUnavail{"Unavailable?"}
RLUnavail --> |Yes| RLResp["Provider Unavailable Error"]
RLUnavail --> |No| RLBlocked{"Blocked?"}
RLBlocked --> |Yes| RL429["429 Rate Limited"]
RLBlocked --> |No| Handler["Execute Route Handler"]
Handler --> Headers["Apply Security Headers"]
Headers --> Resp(["Response"])
```

**Diagram sources**
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)

**Section sources**
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)

### Client Hook: useGitHubStats
- Responsibilities:
  - Configure GitHubApiService with current connection
  - Load cached stats from localStorage
  - Auto-fetch on mount or when stale
  - Refresh interval support
  - Save stats to cache keyed by user login
- Fetch strategy:
  - Server-side or no token: call /api/github-stats
  - Client-side with token: call GitHubApiService.generateComprehensiveStats
- State management:
  - isLoading, isRefreshing, error, lastUpdated
  - isStale based on cacheTimeout

```mermaid
sequenceDiagram
participant UI as "UI Component"
participant Hook as "useGitHubStats"
participant LS as "localStorage"
participant Route as "/api/github-stats"
participant Service as "GitHubApiService"
UI->>Hook : Mount with connection
Hook->>LS : Load cached stats
alt AutoFetch && Stale
Hook->>Route : GET /api/github-stats
Route-->>Hook : JSON Stats
Hook->>LS : Save stats with timestamp
else Client with token
Hook->>Service : generateComprehensiveStats(user)
Service-->>Hook : JSON Stats
Hook->>LS : Save stats with timestamp
end
UI->>Hook : refreshStats()
Hook->>Route : GET /api/github-stats
Route-->>Hook : JSON Stats
```

**Diagram sources**
- [useGitHubStats.ts:150-240](file://app/lib/hooks/useGitHubStats.ts#L150-L240)
- [githubApiService.ts:348-407](file://app/lib/services/githubApiService.ts#L348-L407)

**Section sources**
- [useGitHubStats.ts:1-322](file://app/lib/hooks/useGitHubStats.ts#L1-L322)

### GitHub API Service
- Provides authenticated requests to GitHub API
- Methods:
  - getAuthenticatedUser
  - getAllUserRepositories (paginated)
  - getDetailedRepositoryInfo (branches, contributors, issues, PRs)
  - getDetailedRepositoriesInfo (batched)
  - calculateRepositoryStats (languages, health, totals)
  - generateComprehensiveStats (full aggregation)
  - fetchUser (user + rate limit info)
- Error handling:
  - Normalizes GitHub errors into typed structure
  - Graceful fallbacks for optional metrics

```mermaid
classDiagram
class GitHubApiServiceClass {
+configure(config)
+getAuthenticatedUser()
+getAllUserRepositories()
+getDetailedRepositoryInfo(owner, repo)
+getRepositoryBranches(owner, repo)
+getDetailedRepositoriesInfo(repos, batchSize, delayMs)
+calculateRepositoryStats(repos)
+generateComprehensiveStats(userData)
+fetchUser(token, tokenType)
+fetchStats(token, tokenType)
+clearCache()
+clearUserCache(token)
}
```

**Diagram sources**
- [githubApiService.ts:29-454](file://app/lib/services/githubApiService.ts#L29-L454)

**Section sources**
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)

### Data Models
- GitHubStats: Aggregated stats including repos, organizations, recentActivity, languages, totals, followers, gists, timestamps, and optional aggregate fields like totalBranches, totalContributors, totalIssues, totalPullRequests, mostUsedLanguages.
- GitHubRepoInfo: Repository metadata used in the response.
- GitHubConnectionState: Connection state including token type and optional rate limits.

```mermaid
erDiagram
GITHUB_STATS {
array repos
number totalStars
number totalForks
array organizations
array recentActivity
object languages
number totalGists
number publicRepos
number privateRepos
number stars
number forks
number followers
number publicGists
number privateGists
string lastUpdated
number totalBranches
number totalContributors
number totalIssues
number totalPullRequests
array mostUsedLanguages
}
GITHUB_REPO_INFO {
string id
string name
string full_name
string html_url
string clone_url
string description
boolean private
string language
string updated_at
number stargazers_count
number forks_count
number watchers_count
array topics
boolean fork
boolean archived
number size
string default_branch
string languages_url
}
GITHUB_STATS ||--o{ GITHUB_REPO_INFO : contains
```

**Diagram sources**
- [GitHub.ts:118-143](file://app/types/GitHub.ts#L118-L143)
- [GitHub.ts:31-56](file://app/types/GitHub.ts#L31-L56)

**Section sources**
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Dependency Analysis
- Route depends on:
  - Cookie parsing for API keys
  - Security wrapper for rate limiting and headers
  - GitHub REST API for user, repos, and branches
- Hook depends on:
  - GitHubApiService for direct client calls
  - localStorage for caching
- Service depends on:
  - GitHub REST API for user, repos, branches, orgs, events, rate_limit

```mermaid
graph LR
Route["/api/github-stats"] --> Security["withSecurity"]
Route --> GHAPI["GitHub REST API"]
Hook["useGitHubStats"] --> Service["GitHubApiService"]
Service --> GHAPI
Security --> Rate["IP Rate Limiter"]
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [githubApiService.ts:78-407](file://app/lib/services/githubApiService.ts#L78-L407)
- [useGitHubStats.ts:150-240](file://app/lib/hooks/useGitHubStats.ts#L150-L240)

**Section sources**
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [useGitHubStats.ts:1-322](file://app/lib/hooks/useGitHubStats.ts#L1-L322)

## Performance Considerations
- Pagination: Repositories are fetched in pages of 100 until fewer than 100 are returned.
- Branch count optimization: Only the first 50 repositories request branch counts using per_page=1 and parse Link header to avoid full enumeration.
- Parallelism: Uses Promise.allSettled to concurrently fetch optional metrics without blocking on failures.
- Batched detailed info: When using the service, detailed repository info is fetched in batches with configurable delays to respect API quotas.
- Client caching: The hook caches stats in localStorage with a default timeout of 30 minutes and supports refresh intervals.

Recommendations:
- Monitor GitHub API rate limits and back off on 429 responses.
- Consider server-side caching for expensive aggregations if traffic increases.
- Use batch sizes and delays tuned to your expected load.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing GitHub token:
  - Symptom: 401 Unauthorized with message indicating token not found.
  - Resolution: Ensure token is present in cookies or environment variables.
- Invalid GitHub token:
  - Symptom: 401 Unauthorized from GitHub API.
  - Resolution: Verify token validity and scopes.
- Rate limiting:
  - Symptom: 429 Too Many Requests or provider unavailable error.
  - Resolution: Respect Retry-After and X-RateLimit-Reset headers; reduce frequency or implement exponential backoff.
- Network errors:
  - Symptom: Generic failure messages.
  - Resolution: Check network connectivity and CORS configuration; ensure allowed origins.

Error handling paths:
- Route returns structured error objects on failures.
- Security wrapper sanitizes error messages and applies consistent headers.
- Hook surfaces user-friendly messages and updates UI state accordingly.

**Section sources**
- [api.github-stats.ts:20-39](file://app/routes/api.github-stats.ts#L20-L39)
- [api.github-stats.ts:183-192](file://app/routes/api.github-stats.ts#L183-L192)
- [security.ts:208-227](file://app/lib/security.ts#L208-L227)
- [security.ts:279-297](file://app/lib/security.ts#L279-L297)
- [useGitHubStats.ts:171-239](file://app/lib/hooks/useGitHubStats.ts#L171-L239)

## Conclusion
The GitHub statistics and analytics API provides a robust, secure, and efficient way to aggregate repository metrics and user activity for dashboard displays. It leverages pagination, parallel requests, and careful rate limit handling to remain resilient under load. Client-side caching reduces redundant work, while the security wrapper ensures safe and controlled access. For production deployments, consider implementing server-side caching and monitoring GitHub rate limits to maintain performance and reliability.

[No sources needed since this section summarizes without analyzing specific files]