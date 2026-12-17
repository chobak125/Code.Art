# User Profile Management

<cite>
**Referenced Files in This Document**
- [GitHubUserProfile.tsx](file://app/components/@settings/tabs/github/components/GitHubUserProfile.tsx)
- [GitHubTab.tsx](file://app/components/@settings/tabs/github/GitHubTab.tsx)
- [api.github-user.ts](file://app/routes/api.github-user.ts)
- [github.ts](file://app/lib/stores/github.ts)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
- [useGitHubStats.ts](file://app/lib/hooks/useGitHubStats.ts)
- [GitHubCacheManager.tsx](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx)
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
This document explains how GitHub user profile data is fetched, cached, and displayed within the application. It covers the profile data structure, avatar handling, account information rendering, server-side API usage, local caching, permissions, privacy considerations, synchronization patterns, component props, styling options, customization capabilities, error states, and fallback behaviors.

## Project Structure
The GitHub profile feature spans UI components, hooks, stores, services, and server routes:
- UI: GitHub tab and profile card
- Data flow: Store initialization, stats fetching, and service calls
- Server: Secure token handling and GitHub API proxying
- Types: Shared TypeScript interfaces for profiles and stats
- Cache: Local storage management utilities

```mermaid
graph TB
subgraph "UI"
A["GitHubTab.tsx"]
B["GitHubUserProfile.tsx"]
C["GitHubCacheManager.tsx"]
end
subgraph "Client Logic"
D["stores/github.ts"]
E["hooks/useGitHubStats.ts"]
F["services/githubApiService.ts"]
end
subgraph "Server"
G["routes/api.github-user.ts"]
end
subgraph "Types"
H["types/GitHub.ts"]
end
A --> B
A --> D
A --> E
A --> C
D --> G
E --> F
F --> G
B --> H
D --> H
```

**Diagram sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitHubUserProfile.tsx:1-49](file://app/components/@settings/tabs/github/components/GitHubUserProfile.tsx#L1-L49)
- [github.ts:1-138](file://app/lib/stores/github.ts#L1-L138)
- [useGitHubStats.ts:1-49](file://app/lib/hooks/useGitHubStats.ts#L1-L49)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

**Section sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitHubUserProfile.tsx:1-49](file://app/components/@settings/tabs/github/components/GitHubUserProfile.tsx#L1-L49)
- [github.ts:1-138](file://app/lib/stores/github.ts#L1-L138)
- [useGitHubStats.ts:1-49](file://app/lib/hooks/useGitHubStats.ts#L1-L49)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [GitHubCacheManager.tsx:1-143](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L1-L143)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Core Components
- GitHubUserProfile: Renders the connected user’s avatar, name, handle, optional bio, and public metrics (followers, public repos, public gists). Accepts a user object and an optional className for styling.
- GitHubTab: Orchestrates connection state, permission checks, profile display, stats loading, repository listing, and cache management.
- Store (github.ts): Initializes connection via server route, persists minimal connection info to localStorage, and fetches initial stats.
- Service (githubApiService.ts): Encapsulates GitHub API calls, including authenticated user retrieval and comprehensive stats generation.
- Hook (useGitHubStats.ts): Manages stats state, caching, auto-fetch, refresh intervals, and staleness.
- Cache Manager (GitHubCacheManager.tsx): Provides UI and utilities to inspect, clear, and compact GitHub-related local storage entries.

Key responsibilities:
- Fetching: Server route proxies GitHub API requests with secure tokens; client store/hook coordinates calls.
- Caching: Stats and connection metadata are persisted locally; cache manager exposes operations.
- Rendering: Profile card displays avatar and account details; tab composes sections based on permissions and state.

**Section sources**
- [GitHubUserProfile.tsx:1-49](file://app/components/@settings/tabs/github/components/GitHubUserProfile.tsx#L1-L49)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [github.ts:1-138](file://app/lib/stores/github.ts#L1-L138)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [useGitHubStats.ts:1-49](file://app/lib/hooks/useGitHubStats.ts#L1-L49)
- [GitHubCacheManager.tsx:1-143](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L1-L143)

## Architecture Overview
The profile data flow uses a server-side proxy for security and rate-limit control, with client-side persistence and UI composition.

```mermaid
sequenceDiagram
participant UI as "GitHubTab"
participant Store as "stores/github.ts"
participant API as "routes/api.github-user.ts"
participant GH as "GitHub API"
participant Hook as "hooks/useGitHubStats.ts"
participant Service as "services/githubApiService.ts"
UI->>Store : initializeGitHubConnection()
Store->>API : GET /api/github-user
API->>GH : GET /user (server token)
GH-->>API : user payload
API-->>Store : { login, name, avatar_url, html_url, type }
Store->>Store : persist github_connection (localStorage)
Store->>API : POST /api/github-user { action : get_repos }
API->>GH : GET /user/repos (server token)
GH-->>API : repos list
API-->>Store : { repos }
Store->>Store : update stats in store
UI->>Hook : useGitHubStats(connection, options)
Hook->>Service : fetchUser()/fetchStats()
Service->>GH : GET /user, GET /rate_limit
GH-->>Service : user + rate limit
Service-->>Hook : user + rateLimit
Hook->>Hook : apply cacheTimeout, autoFetch
Hook-->>UI : stats, isLoading, error
```

**Diagram sources**
- [github.ts:20-126](file://app/lib/stores/github.ts#L20-L126)
- [api.github-user.ts:4-287](file://app/routes/api.github-user.ts#L4-L287)
- [githubApiService.ts:78-435](file://app/lib/services/githubApiService.ts#L78-L435)
- [useGitHubStats.ts:30-49](file://app/lib/hooks/useGitHubStats.ts#L30-L49)

## Detailed Component Analysis

### GitHubUserProfile Component
Renders a compact profile card with:
- Avatar image from user.avatar_url
- Display name or login fallback
- Handle (@login)
- Optional bio
- Public metrics: followers, public_repos, public_gists

Props:
- user: GitHubUserResponse
- className?: string

Styling:
- Uses utility classes for layout, colors, and dark mode variants
- Avatar is circular with accent border

Fallbacks:
- If user.name is missing, shows user.login
- Bio is conditionally rendered only when present

Customization:
- className prop allows external styling overrides

Error handling:
- No explicit error boundary; relies on parent to provide valid user data

**Section sources**
- [GitHubUserProfile.tsx:1-49](file://app/components/@settings/tabs/github/components/GitHubUserProfile.tsx#L1-L49)

### GitHubTab Orchestration
Responsibilities:
- Permission gating for read_account and read_repositories
- Connection lifecycle and test results
- Conditional rendering of profile, stats, and repositories
- Progressive loading indicators and error states
- Integration with cache manager

Key flows:
- Loading and error states for connection
- Not connected state with connection form and permissions
- Connected state showing profile card if read_account is allowed
- Stats section gated by read_repositories
- Repository grid with collapsible expansion
- Error and loading overlays for stats

Permissions:
- ConnectorActionPermissions controls visibility of profile and stats sections

Caching and stats:
- useGitHubStats integrates autoFetch, cacheTimeout, and server-side mode when no token but connected

**Section sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)

### Store: Connection Initialization and Persistence
- Reads existing github_connection from localStorage on init
- Calls GET /api/github-user to fetch user profile
- Persists minimal connection data (no token) to localStorage
- Updates store atomically
- Triggers stats fetch via POST /api/github-user { action: get_repos }
- Logs system events and errors

Privacy:
- Token is not stored client-side; only user metadata and stats are persisted

**Section sources**
- [github.ts:1-138](file://app/lib/stores/github.ts#L1-L138)

### Service: GitHub API Client
- Configures base URL and authentication headers
- Provides methods to:
  - Get authenticated user
  - List all user repositories with pagination
  - Get detailed repo info (branches, contributors, issues, PRs)
  - Generate comprehensive stats (languages, health, totals)
  - Fetch user and rate limits concurrently
- Error mapping for non-OK responses

Complexity notes:
- Pagination loops until fewer than per_page items are returned
- Batched detailed repo info with delays to respect API limits
- Aggregations compute totals and language distributions

**Section sources**
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)

### Hook: useGitHubStats
- Manages stats state: stats, isLoading, isRefreshing, error, lastUpdated
- Options: autoFetch, refreshInterval, cacheTimeout
- Integrates with service to fetch user and stats
- Applies cache timeout logic and staleness flag
- Returns fetch/refresh/clear helpers

Synchronization:
- Auto-fetch can be toggled based on permissions
- Server-side mode used when no token but connected

**Section sources**
- [useGitHubStats.ts:1-49](file://app/lib/hooks/useGitHubStats.ts#L1-L49)

### Cache Manager: Local Storage Utilities
- Enumerates known GitHub cache keys (connection, stats, repositories, user, rate limits)
- Computes total size, entry counts, oldest/newest timestamps
- Clears expired entries beyond maxAge
- Compacts entries to minimize storage footprint
- Formats byte sizes for display

Usage:
- Integrated into GitHubTab when connected
- Provides UI to inspect and manage cache

**Section sources**
- [GitHubCacheManager.tsx:1-143](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L1-L143)

### Types: Profile and Stats Models
- GitHubUserResponse defines profile fields used by UI and service
- GitHubStats aggregates repositories, languages, activity, and metrics
- GitHubConnectionState extends base service state with tokenType and rateLimit
- GitHubRateLimits tracks limit, remaining, reset, used

Data contract:
- Ensures consistent shape across client, service, and server responses

**Section sources**
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Dependency Analysis
```mermaid
classDiagram
class GitHubUserProfile {
+props.user : GitHubUserResponse
+props.className : string
}
class GitHubTab {
+permissions : read_account, read_repositories
+state : connection, stats, error
}
class StoreGithub {
+initializeGitHubConnection()
+fetchGitHubStatsViaAPI()
+updateGitHubConnection()
}
class GitHubApiServiceClass {
+getAuthenticatedUser()
+getAllUserRepositories()
+generateComprehensiveStats()
+fetchUser()
+fetchStats()
}
class UseGitHubStats {
+autoFetch
+cacheTimeout
+isStale
}
class ApiGithubUser {
+loader()
+action()
}
GitHubUserProfile --> GitHubUserResponse : "renders"
GitHubTab --> StoreGithub : "uses"
GitHubTab --> UseGitHubStats : "uses"
StoreGithub --> ApiGithubUser : "calls"
UseGitHubStats --> GitHubApiServiceClass : "delegates"
```

**Diagram sources**
- [GitHubUserProfile.tsx:1-49](file://app/components/@settings/tabs/github/components/GitHubUserProfile.tsx#L1-L49)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [github.ts:1-138](file://app/lib/stores/github.ts#L1-L138)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [useGitHubStats.ts:1-49](file://app/lib/hooks/useGitHubStats.ts#L1-L49)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)

## Performance Considerations
- Pagination: Repositories are paginated at 100 per page; loop continues while full pages are returned.
- Batched detail fetching: Detailed repo info is fetched in batches with configurable delay to avoid rate limiting.
- Parallel requests: User and rate limit are fetched concurrently; organizations and events are settled in parallel.
- Cache timeouts: Stats hook supports cacheTimeout to reduce network calls.
- Local storage: Minimal connection metadata and stats are persisted; cache manager compacts entries to save space.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing GitHub token on server: The server route returns 401 when no token is available; ensure environment variables or cookies contain a valid token.
- Invalid token: GitHub API returns 401; surface error to user and prompt re-authentication.
- Network failures: Non-OK responses throw errors; UI shows error states with retry options.
- Empty or partial data: Fallbacks render login when name is missing; stats may show zeros if API calls fail.
- Cache inconsistencies: Use cache manager to clear or compact entries; verify localStorage keys for github_connection, github_stats_cache, etc.

**Section sources**
- [api.github-user.ts:19-64](file://app/routes/api.github-user.ts#L19-L64)
- [github.ts:32-70](file://app/lib/stores/github.ts#L32-L70)
- [githubApiService.ts:46-73](file://app/lib/services/githubApiService.ts#L46-L73)
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)

## Conclusion
The GitHub profile feature combines secure server-side API access, robust client-side state management, and a clean UI for displaying user information. Permissions gate sensitive sections, while caching and batching optimize performance. Clear error states and fallbacks ensure resilience when data is unavailable.

[No sources needed since this section summarizes without analyzing specific files]