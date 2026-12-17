# Repository Management

<cite>
**Referenced Files in This Document**
- [GitHubTab.tsx](file://app/components/@settings/tabs/github/GitHubTab.tsx)
- [GitHubRepositoryCard.tsx](file://app/components/@settings/tabs/github/components/GitHubRepositoryCard.tsx)
- [RepositoryCard.tsx](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx)
- [GitHubStats.tsx](file://app/components/@settings/tabs/github/components/GitHubStats.tsx)
- [api.github-stats.ts](file://app/routes/api.github-stats.ts)
- [api.github-user.ts](file://app/routes/api.github-user.ts)
- [api.github-branches.ts](file://app/routes/api.github-branches.ts)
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
This document explains the repository management features for GitHub integration, including listing, filtering, selection, search, sorting, pagination, health scoring, activity metrics, permissions, and branch management. It covers both UI components and server routes that fetch data from GitHub APIs.

## Project Structure
The repository management feature spans settings tabs, shared UI components, and API routes:
- Settings tab orchestrates connection, stats, and repository list rendering
- Shared repository card components display metadata and optional health scores
- Server routes provide user info, repository lists, search, branches, and aggregated stats

```mermaid
graph TB
subgraph "UI"
A["GitHubTab.tsx"]
B["GitHubStats.tsx"]
C["RepositoryCard.tsx (shared)"]
D["GitHubRepositoryCard.tsx"]
end
subgraph "API Routes"
E["api.github-user.ts"]
F["api.github-stats.ts"]
G["api.github-branches.ts"]
end
subgraph "Types"
H["GitHub.ts"]
end
A --> B
A --> C
A --> D
B --> F
A --> E
C --> H
D --> H
E --> H
F --> H
G --> H
```

**Diagram sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)
- [RepositoryCard.tsx:1-363](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx#L1-L363)
- [GitHubRepositoryCard.tsx:1-123](file://app/components/@settings/tabs/github/components/GitHubRepositoryCard.tsx#L1-L123)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

**Section sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)
- [RepositoryCard.tsx:1-363](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx#L1-L363)
- [GitHubRepositoryCard.tsx:1-123](file://app/components/@settings/tabs/github/components/GitHubRepositoryCard.tsx#L1-L123)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Core Components
- GitHubTab: Entry point for GitHub integration; manages connection state, permissions, stats, and repository list rendering with collapsible sections and pagination-like expansion.
- GitHubStats: Displays aggregated stats, languages, organizations, and activity summaries; supports refresh and stale indicators.
- RepositoryCard (shared): Detailed and compact variants showing stars, forks, default branch, size, last update, topics, license, and optional health score and extended metrics.
- GitHubRepositoryCard: Simpler card variant focused on name, private/fork/archived badges, stars, forks, description, default branch, language, last update, topics, size, and clone action.

Key responsibilities:
- Listing repositories via server routes and displaying them in cards
- Filtering and searching through actions exposed by the user route
- Sorting and pagination handled by server-side pagination and UI expansion
- Health scoring computed locally in the detailed card component
- Branch management via dedicated branches route

**Section sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)
- [RepositoryCard.tsx:1-363](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx#L1-L363)
- [GitHubRepositoryCard.tsx:1-123](file://app/components/@settings/tabs/github/components/GitHubRepositoryCard.tsx#L1-L123)

## Architecture Overview
The system uses a client-server pattern:
- Client components call hooks to fetch data or trigger actions
- Server routes authenticate using tokens from cookies/env and call GitHub APIs
- Data is normalized into typed models and rendered in cards and stats panels

```mermaid
sequenceDiagram
participant UI as "GitHubTab / GitHubStats"
participant Hooks as "useGitHubConnection / useGitHubStats"
participant UserAPI as "api.github-user.ts"
participant StatsAPI as "api.github-stats.ts"
participant BranchesAPI as "api.github-branches.ts"
participant GH as "GitHub REST API"
UI->>Hooks : Initialize connection and stats
Hooks->>UserAPI : GET user info
UserAPI->>GH : /user
GH-->>UserAPI : user payload
UserAPI-->>Hooks : {login, avatar_url, ...}
Hooks->>StatsAPI : GET aggregated stats
StatsAPI->>GH : /user/repos (paginated)
StatsAPI->>GH : /repos/{owner}/{repo}/branches (per repo, limited)
GH-->>StatsAPI : repos + branch counts
StatsAPI-->>Hooks : {repos, totalStars, totalForks, ...}
UI->>BranchesAPI : POST {owner, repo, token}
BranchesAPI->>GH : /repos/{owner}/{repo}/branches
GH-->>BranchesAPI : branches
BranchesAPI-->>UI : {branches, defaultBranch, total}
```

**Diagram sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

## Detailed Component Analysis

### GitHubTab (Settings Tab)
Responsibilities:
- Manages connection testing and error/loading states
- Renders user profile when account read permission is enabled
- Shows GitHub stats panel with refresh and stale indicator
- Lists repositories with a collapsible section and initial pagination (first 12), with “Show more” behavior
- Integrates cache manager and connector permissions

Key behaviors:
- Permissions gating for read_account and read_repositories
- Auto-fetching stats with caching and server-side fallback when no token
- Progressive loading steps shown during stats fetch

```mermaid
flowchart TD
Start(["Mount GitHubTab"]) --> CheckConn["Check connection state"]
CheckConn --> |Connected| ShowProfile["Render user profile if permitted"]
ShowProfile --> ShowStats["Render GitHubStats"]
ShowStats --> RenderRepos["Render repository list (collapsible)"]
RenderRepos --> Paginate{"More than 12 repos?"}
Paginate --> |Yes| ShowMore["Show 'Show more' button"]
Paginate --> |No| End(["Done"])
ShowMore --> ExpandAll["Expand all repos"]
ExpandAll --> End
CheckConn --> |Not connected| ConnectFlow["Connect flow"]
ConnectFlow --> End
```

**Diagram sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)

**Section sources**
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)

### GitHubStats Panel
Responsibilities:
- Fetches and displays aggregated stats, most used languages, organizations, and activity summary
- Supports manual refresh and shows stale indicator based on cache timeout
- Collapsible content with clear status messages

Key behaviors:
- Auto-fetch with 30-minute cache timeout
- Refresh button triggers re-fetch
- Displays total branches, contributors, issues, PRs when available

**Section sources**
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)

### RepositoryCard (Shared)
Responsibilities:
- Displays repository metadata: stars, forks, default branch, size, last update, topics, license
- Optional health score calculation and extended metrics (issues count, pull requests count, branches count, contributors count)
- Compact and detailed variants

Health score logic:
- Considers stars, recent activity, contributors, description, topics, license
- Computes percentage and color based on thresholds

Activity indicator:
- Color-coded dot reflecting archived, very active, healthy, or needs attention

```mermaid
flowchart TD
A["Receive repository data"] --> B["Compute daysSinceUpdate"]
B --> C["Calculate healthScore factors"]
C --> D["Derive percentage and color"]
D --> E["Determine health indicator color"]
E --> F["Render card with metadata and optional health score"]
```

**Diagram sources**
- [RepositoryCard.tsx:1-363](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx#L1-L363)

**Section sources**
- [RepositoryCard.tsx:1-363](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx#L1-L363)

### GitHubRepositoryCard
Responsibilities:
- Simplified card focusing on core metadata and quick actions
- Shows private/fork/archived badges, stars, forks, description, default branch, language, last update, topics, size
- Optional clone action handler

**Section sources**
- [GitHubRepositoryCard.tsx:1-123](file://app/components/@settings/tabs/github/components/GitHubRepositoryCard.tsx#L1-L123)

### API: User Info and Actions
Responsibilities:
- GET user info endpoint returns basic profile fields
- POST actions support:
  - get_repos: paginated user repos
  - get_branches: branches for a specific repo
  - get_token: returns configured token for git auth
  - search_repos: search repositories with query and per_page

Security:
- Token sourced from cookies, env, or context
- Rate limiting applied

```mermaid
sequenceDiagram
participant Client as "Client"
participant UserAPI as "api.github-user.ts"
participant GH as "GitHub REST API"
Client->>UserAPI : GET /api/github-user
UserAPI->>GH : GET /user
GH-->>UserAPI : user payload
UserAPI-->>Client : {login, name, avatar_url, html_url, type}
Client->>UserAPI : POST {action : "search_repos", query, per_page}
UserAPI->>GH : GET /search/repositories?q=...&per_page=...
GH-->>UserAPI : items, total_count
UserAPI-->>Client : {repos, total_count, incomplete_results}
```

**Diagram sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)

### API: Aggregated Stats
Responsibilities:
- Fetches user info and paginates repositories
- Enriches repositories with branch counts (limited to first 50)
- Calculates totals (stars, forks), public/private counts, language stats
- Returns normalized stats model

Pagination:
- Loops through pages until fewer than 100 repos are returned

Branch counting:
- Uses Link header to infer total branches without fetching all

```mermaid
flowchart TD
S["Start"] --> U["GET /user"]
U --> P["Paginate /user/repos?affiliation=owner,organization_member"]
P --> E["Enrich first 50 repos with branch counts"]
E --> C["Compute totals and language stats"]
C --> R["Return normalized stats"]
```

**Diagram sources**
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)

**Section sources**
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)

### API: Branches
Responsibilities:
- Supports GET (query params) and POST (body) to fetch branches for a repo
- Determines default branch from repo info
- Sorts branches with default first, then alphabetically
- Returns transformed branch list with protection flags

Error handling:
- Distinguishes network errors vs API errors
- Returns appropriate HTTP status codes

```mermaid
sequenceDiagram
participant Client as "Client"
participant BranchesAPI as "api.github-branches.ts"
participant GH as "GitHub REST API"
Client->>BranchesAPI : POST {owner, repo, token}
BranchesAPI->>GH : GET /repos/{owner}/{repo}
GH-->>BranchesAPI : default_branch
BranchesAPI->>GH : GET /repos/{owner}/{repo}/branches?per_page=100
GH-->>BranchesAPI : branches[]
BranchesAPI-->>Client : {branches, defaultBranch, total}
```

**Diagram sources**
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

**Section sources**
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

### Data Models
- GitHubRepoInfo: Core repository metadata including stars, forks, default branch, updated_at, language, topics, license, size, contributors_count, branches_count, issues_count, pull_requests_count
- GitHubStats: Aggregated stats including repos, organizations, recentActivity, languages, totals, and optional mostUsedLanguages
- GitHubConnectionState: Connection state including user, rate limits, and token type

These types ensure consistent data across UI and API layers.

**Section sources**
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Dependency Analysis
- UI components depend on typed models from GitHub.ts
- GitHubTab composes GitHubStats and RepositoryCard(s)
- GitHubStats depends on useGitHubStats hook which calls api.github-stats.ts
- GitHubTab also uses api.github-user.ts for user info and actions
- Branch management relies on api.github-branches.ts

```mermaid
graph LR
Types["GitHub.ts"] --> Cards["RepositoryCard.tsx / GitHubRepositoryCard.tsx"]
Types --> Stats["GitHubStats.tsx"]
Types --> UserAPI["api.github-user.ts"]
Types --> StatsAPI["api.github-stats.ts"]
Types --> BranchesAPI["api.github-branches.ts"]
Tabs["GitHubTab.tsx"] --> Stats
Tabs --> Cards
Stats --> StatsAPI
Tabs --> UserAPI
Cards --> Types
```

**Diagram sources**
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)
- [RepositoryCard.tsx:1-363](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx#L1-L363)
- [GitHubRepositoryCard.tsx:1-123](file://app/components/@settings/tabs/github/components/GitHubRepositoryCard.tsx#L1-L123)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

**Section sources**
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)
- [RepositoryCard.tsx:1-363](file://app/components/@settings/tabs/github/components/shared/RepositoryCard.tsx#L1-L363)
- [GitHubRepositoryCard.tsx:1-123](file://app/components/@settings/tabs/github/components/GitHubRepositoryCard.tsx#L1-L123)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

## Performance Considerations
- Pagination: The stats route paginates repositories in loops until fewer than 100 results are returned, preventing excessive single-page payloads.
- Branch enrichment limit: Only the first 50 repositories are enriched with branch counts to reduce API calls and avoid rate limits.
- Cache timeout: Stats panel uses a 30-minute cache timeout to minimize repeated fetches.
- Sorting: Repositories are sorted by updated time at the API level; branches are sorted with default first and alphabetical order thereafter.
- UI expansion: Initial render shows up to 12 repositories with a “Show more” option to reduce initial DOM size.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid or missing GitHub token:
  - Ensure token is present in cookies or environment variables; endpoints return 401 when not found.
- Network connectivity failures:
  - Branches route detects fetch-related errors and returns 503 with a friendly message.
- Rate limiting:
  - Use cached stats and respect per_page limits; consider reducing per_page for search queries.
- Stale data:
  - Use the refresh button in the stats panel to force a re-fetch; check the stale indicator.

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [GitHubStats.tsx:1-290](file://app/components/@settings/tabs/github/components/GitHubStats.tsx#L1-L290)

## Conclusion
The repository management feature integrates GitHub data through secure server routes and presents it via reusable UI components. It supports listing, filtering, search, sorting, pagination, health scoring, and branch management while providing robust error handling and performance optimizations.

[No sources needed since this section summarizes without analyzing specific files]