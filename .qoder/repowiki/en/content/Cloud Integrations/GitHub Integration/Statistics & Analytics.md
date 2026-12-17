# Statistics & Analytics

<cite>
**Referenced Files in This Document**
- [api.github-stats.ts](file://app/routes/api.github-stats.ts)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
- [useGitHubStats.ts](file://app/lib/hooks/useGitHubStats.ts)
- [GitHubStats.tsx](file://app/components/@settings/tabs/github/components/GitHubStats.tsx)
- [GitHubCacheManager.tsx](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx)
- [GitHubTab.tsx](file://app/components/@settings/tabs/github/GitHubTab.tsx)
- [githubConnection.ts](file://app/lib/stores/githubConnection.ts)
- [github.ts](file://app/lib/stores/github.ts)
- [GitHub.ts](file://app/types/GitHub.ts)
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
This document explains the GitHub statistics and analytics features, including how data is collected, aggregated, cached, and visualized. It covers metrics calculation (repositories, stars, forks, languages, activity), caching strategies, refresh intervals, performance optimizations, API endpoints, data structures, error handling, rate limiting, and fallback behaviors.

## Project Structure
The statistics feature spans server routes, client hooks, services, UI components, stores, and types:
- Server route for stats aggregation and rate-limited access
- Client hook for stateful fetching, caching, and refresh logic
- Service layer for GitHub API calls and detailed repository metrics
- UI components for displaying stats and managing cache
- Stores for connection lifecycle and background refresh
- Types defining data contracts

```mermaid
graph TB
subgraph "Server"
A["/api/github-stats<br/>Route"] --> B["GitHub User + Repos"]
A --> C["Branches Count (limited)"]
A --> D["Aggregate Stats"]
end
subgraph "Client"
E["useGitHubStats Hook"] --> F["localStorage Cache"]
E --> G["gitHubApiService"]
H["GitHubStats UI"] --> E
I["GitHubCacheManager UI"] --> J["Local Cache Management"]
end
subgraph "API Layer"
G --> K["GitHub REST API"]
end
subgraph "Stores"
L["githubConnection Store"] --> M["Background fetchStats()"]
N["github Store"] --> O["fetchGitHubStatsViaAPI()"]
end
A --- E
E --- G
H --- E
I --- J
L --- M
N --- O
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [githubApiService.ts:29-454](file://app/lib/services/githubApiService.ts#L29-L454)
- [useGitHubStats.ts:30-322](file://app/lib/hooks/useGitHubStats.ts#L30-L322)
- [GitHubStats.tsx:15-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L15-L290)
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [githubConnection.ts:149-227](file://app/lib/stores/githubConnection.ts#L149-L227)
- [github.ts:72-87](file://app/lib/stores/github.ts#L72-L87)

**Section sources**
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [useGitHubStats.ts:1-322](file://app/lib/hooks/useGitHubStats.ts#L1-L322)
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)
- [GitHubCacheManager.tsx:1-143](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L1-L143)
- [githubConnection.ts:91-227](file://app/lib/stores/githubConnection.ts#L91-L227)
- [github.ts:40-87](file://app/lib/stores/github.ts#L40-L87)

## Core Components
- Server route /api/github-stats: authenticates via token from cookies/env, fetches user info and repositories with pagination, computes aggregate stats, and returns a structured payload.
- Client hook useGitHubStats: manages loading, refreshing, stale detection, localStorage caching, and auto-fetch behavior; supports both server-side and client-side flows.
- Service githubApiService: handles authenticated requests, pagination, detailed repo metrics (branches, contributors, issues, PRs), batched calls, and comprehensive stats generation.
- UI GitHubStats: renders overview, language usage, organizations, and last updated time; integrates refresh and stale indicators.
- Cache manager GitHubCacheManager: inspects and clears local cache entries, compacts data, and shows stats.
- Stores githubConnection and github: manage connection lifecycle, persist tokens, and trigger background stats refresh.

Key responsibilities:
- Data collection: GitHub REST endpoints for user, repos, branches, orgs, events.
- Aggregation: totals for stars/forks, language distribution, health/activity classification, branch/contributor/issue/PR counts.
- Caching: localStorage-based stats cache with timestamp and user login validation; optional compacting and expiry management.
- Refresh: manual refresh button, auto-fetch on mount/connection change, interval-based refresh when stale.
- Error handling: token validation, HTTP errors, 401 handling, fallback to partial data where possible.
- Rate limiting: server route uses security wrapper with rate limiting; prefix rules for /api/github-* endpoints.

**Section sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [githubApiService.ts:78-454](file://app/lib/services/githubApiService.ts#L78-L454)
- [useGitHubStats.ts:30-322](file://app/lib/hooks/useGitHubStats.ts#L30-L322)
- [GitHubStats.tsx:15-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L15-L290)
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [githubConnection.ts:149-227](file://app/lib/stores/githubConnection.ts#L149-L227)
- [github.ts:72-87](file://app/lib/stores/github.ts#L72-L87)

## Architecture Overview
End-to-end flow for statistics retrieval and display:

```mermaid
sequenceDiagram
participant UI as "GitHubStats UI"
participant Hook as "useGitHubStats"
participant Route as "/api/github-stats"
participant Service as "gitHubApiService"
participant GH as "GitHub REST API"
participant Local as "localStorage"
UI->>Hook : render with connection
Hook->>Local : loadCachedStats()
alt Cached valid and not stale
Hook-->>UI : show cached stats
else No cache or stale
Hook->>Route : GET /api/github-stats (server-side)
Route->>GH : GET /user, GET /user/repos (paginated)
Route->>GH : GET /repos/{owner}/{repo}/branches?per_page=1 (first 50)
Route-->>Hook : JSON stats
Hook->>Local : saveCachedStats(stats, userLogin)
Hook-->>UI : update state
end
Note over UI,Local : Manual refresh triggers same flow
```

**Diagram sources**
- [useGitHubStats.ts:113-240](file://app/lib/hooks/useGitHubStats.ts#L113-L240)
- [api.github-stats.ts:24-182](file://app/routes/api.github-stats.ts#L24-L182)
- [githubApiService.ts:348-407](file://app/lib/services/githubApiService.ts#L348-L407)

## Detailed Component Analysis

### Server Route: /api/github-stats
Responsibilities:
- Token resolution from cookies and environment variables
- Fetch user profile and repositories with pagination
- Compute aggregate stats (public/private repos, stars, forks, languages)
- Limit branch count requests to first 50 repos to avoid rate limits
- Return standardized stats structure

Error handling:
- 401 if token invalid or missing
- Generic 500 with details on unexpected errors

Rate limiting:
- Wrapped with security middleware enabling rate limiting

```mermaid
flowchart TD
Start(["Request /api/github-stats"]) --> ResolveToken["Resolve GitHub token from cookies/env"]
ResolveToken --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 'token not found'"]
HasToken --> |Yes| GetUser["GET /user"]
GetUser --> OkUser{"Response ok?"}
OkUser --> |No| HandleErr["Handle 401 or throw error"]
OkUser --> |Yes| ListRepos["GET /user/repos (paginate)"]
ListRepos --> Branches["GET /repos/{owner}/{repo}/branches?per_page=1 (first 50)"]
Branches --> Aggregate["Compute aggregates: public/private repos, stars, forks, languages"]
Aggregate --> BuildPayload["Build GitHubStats payload"]
BuildPayload --> Respond["Return JSON"]
HandleErr --> Respond
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)

**Section sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)

### Client Hook: useGitHubStats
Responsibilities:
- Manage loading, refreshing, stale detection
- Load/save cached stats in localStorage keyed by user login
- Auto-fetch on mount/connection change
- Support refresh intervals
- Choose between server-side route and client service based on connection/token

Caching strategy:
- Key: github_stats_cache
- Payload includes stats, timestamp, and userLogin
- Stale threshold default: 30 minutes
- Clear cache on clearStats

Refresh behavior:
- Debounced auto-fetch on mount
- Prevent concurrent refreshes
- Show success/error toasts only for manual actions

```mermaid
flowchart TD
Init(["Mount Hook"]) --> LoadCache["Load cached stats"]
LoadCache --> CheckStale{"Is cache stale?"}
CheckStale --> |No| UseCache["Use cached stats"]
CheckStale --> |Yes| DecideSource{"isServerSide or has token?"}
DecideSource --> |Server| FetchRoute["Fetch /api/github-stats"]
DecideSource --> |Client| FetchService["Call gitHubApiService.generateComprehensiveStats"]
FetchRoute --> SaveCache["Save to localStorage"]
FetchService --> SaveCache
SaveCache --> UpdateState["Update state and lastUpdated"]
UpdateState --> End(["Ready"])
```

**Diagram sources**
- [useGitHubStats.ts:30-322](file://app/lib/hooks/useGitHubStats.ts#L30-L322)

**Section sources**
- [useGitHubStats.ts:30-322](file://app/lib/hooks/useGitHubStats.ts#L30-L322)

### Service: gitHubApiService
Responsibilities:
- Configure authentication (classic vs fine-grained token)
- Paginate repositories
- Fetch detailed repo metrics (branches, contributors, issues, pull requests) using Link header pagination
- Batch detailed requests with delays to respect API limits
- Calculate comprehensive stats: languages, most used languages by bytes, total branches/contributors/issues/PRs, repository health classification
- Generate full stats payload including organizations and recent activity

Error handling:
- Non-ok responses parsed into typed errors
- Graceful fallbacks for non-critical metrics (e.g., contributors/issues/PRs return 0 on failure)

```mermaid
classDiagram
class GitHubApiServiceClass {
-_config
-_baseURL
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
- [githubApiService.ts:78-454](file://app/lib/services/githubApiService.ts#L78-L454)

### UI: GitHubStats
Responsibilities:
- Display overview cards (total repos, branches, organizations, languages)
- Show most used languages (by bytes) or fallback to language map
- Activity summary (branches, contributors, issues, PRs)
- Organizations list with links
- Last updated timestamp
- Refresh button with disabled state while refreshing
- Stale indicator

Integration:
- Uses useGitHubStats hook for data and refresh control
- Wraps content in error boundary

**Section sources**
- [GitHubStats.tsx:15-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L15-L290)

### Cache Manager: GitHubCacheManager
Responsibilities:
- Enumerate cache entries for GitHub-related keys
- Compute cache stats (size, oldest/newest entry)
- Clear expired entries with configurable max age
- Compact cache entries to minimize storage
- Format size for display

Keys managed:
- github_connection
- github_stats_cache
- github_repositories_cache
- github_user_cache
- github_rate_limits

**Section sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)

### Stores: githubConnection and github
Responsibilities:
- Persist connection details and tokens securely
- Trigger background stats fetch after successful connection
- Provide disconnect and cache clearing utilities
- Expose subscribe for reactive updates

Flow:
- On connect: set cookies/localStorage, update atom, log, then fetch stats
- On disconnect: clear atoms, localStorage, cookies, and API service cache
- Background fetchStats updates connection object with latest stats

**Section sources**
- [githubConnection.ts:91-227](file://app/lib/stores/githubConnection.ts#L91-L227)
- [github.ts:40-87](file://app/lib/stores/github.ts#L40-L87)

## Dependency Analysis
High-level dependencies:
- UI components depend on the useGitHubStats hook
- Hook depends on gitHubApiService and server route /api/github-stats
- Service depends on GitHub REST API
- Stores coordinate connection lifecycle and background refresh
- Types define shared contracts across layers

```mermaid
graph LR
UI["GitHubStats UI"] --> Hook["useGitHubStats"]
Hook --> Service["gitHubApiService"]
Hook --> Route["/api/github-stats"]
Service --> GH["GitHub REST API"]
StoreConn["githubConnection Store"] --> Service
StoreGH["github Store"] --> Route
Types["GitHub.ts"] --> Service
Types --> Hook
Types --> UI
```

**Diagram sources**
- [GitHubStats.tsx:15-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L15-L290)
- [useGitHubStats.ts:30-322](file://app/lib/hooks/useGitHubStats.ts#L30-L322)
- [githubApiService.ts:29-454](file://app/lib/services/githubApiService.ts#L29-L454)
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

**Section sources**
- [GitHubStats.tsx:15-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L15-L290)
- [useGitHubStats.ts:30-322](file://app/lib/hooks/useGitHubStats.ts#L30-L322)
- [githubApiService.ts:29-454](file://app/lib/services/githubApiService.ts#L29-L454)
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Performance Considerations
- Pagination and batching:
  - Repository listing paginates at 100 per page
  - Detailed repo metrics fetched in batches with configurable batch size and delay to respect API limits
- Parallelism:
  - Promise.allSettled used for independent metrics (contributors, issues, PRs) to fail fast without blocking others
- Branch count optimization:
  - Only first 50 repos request branches via per_page=1 and Link header parsing to estimate counts
- Caching:
  - localStorage cache with timestamp and user login validation
  - Default cache timeout of 30 minutes; configurable via hook options
  - Cache compaction and expiry cleanup available via cache manager
- UI responsiveness:
  - Loading states and progress steps shown during stats loading
  - Stale indicator prompts refresh when needed
- Rate limiting:
  - Server route wrapped with security middleware enabling rate limiting
  - Prefix rule for /api/github-* endpoints reduces risk of throttling

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing or invalid GitHub token:
  - Server route returns 401 if token not found or invalid
  - Ensure token is present in cookies or environment variables
- API failures:
  - Non-ok responses are parsed into typed errors; service throws with status and message
  - UI displays error toasts for manual refreshes; auto-fetch suppresses toasts to avoid noise
- Rate limiting:
  - If hitting rate limits, reduce refresh frequency or increase cache timeout
  - Server route enforces prefix-based rate limits for /api/github-*
- Stale data:
  - UI shows stale indicator; click refresh to force re-fetch
- Cache corruption:
  - Hook clears corrupted cache entries automatically
  - Use cache manager to inspect and clear entries

**Section sources**
- [api.github-stats.ts:20-39](file://app/routes/api.github-stats.ts#L20-L39)
- [githubApiService.ts:46-73](file://app/lib/services/githubApiService.ts#L46-L73)
- [useGitHubStats.ts:113-240](file://app/lib/hooks/useGitHubStats.ts#L113-L240)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

## Conclusion
The GitHub statistics and analytics system combines robust server-side aggregation, resilient client-side caching, and responsive UI components. It efficiently collects and calculates key metrics, respects API rate limits through batching and pagination, and provides clear error handling and fallbacks. The design supports flexible refresh intervals, cache management, and performance optimizations suitable for production environments.

[No sources needed since this section summarizes without analyzing specific files]