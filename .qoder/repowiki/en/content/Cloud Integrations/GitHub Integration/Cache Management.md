# Cache Management

<cite>
**Referenced Files in This Document**
- [GitHubCacheManager.tsx](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx)
- [useGitHubStats.ts](file://app/lib/hooks/useGitHubStats.ts)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
- [localStorage.ts](file://app/lib/persistence/localStorage.ts)
- [chatCache.ts](file://app/lib/persistence/chatCache.ts)
- [prefetch.ts](file://app/lib/performance/prefetch.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [rate-limiter.ts](file://app/lib/.server/security/rate-limiter.ts)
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
This document explains the GitHub API response caching system used across the application. It covers storage mechanisms (browser localStorage and in-memory caches), expiration policies, invalidation strategies, size limits and cleanup procedures, memory management for large datasets, monitoring tools, performance metrics, debugging utilities, cache warming and prefetching, offline support considerations, corruption recovery, manual cache clearing, and migration between cache versions. The goal is to help developers understand how data is cached, how it is kept fresh, and how to troubleshoot and optimize cache behavior.

## Project Structure
The GitHub-related caching spans several layers:
- UI-level cache manager for inspecting and managing browser localStorage entries
- Hook-level caching for stats with TTL and user-scoped keys
- Service layer that performs network requests and exposes cache-clearing hooks
- Persistence utilities for safe localStorage reads/writes
- In-memory caches for chat messages/snapshots and a generic prefetch manager
- Server-side rate limiting utilities that influence cache freshness and request throttling

```mermaid
graph TB
subgraph "UI Layer"
A["GitHubCacheManager.tsx<br/>localStorage inspection & controls"]
B["useGitHubStats.ts<br/>TTL-based stats cache"]
end
subgraph "Service Layer"
C["githubApiService.ts<br/>API calls & clearCache()"]
end
subgraph "Persistence"
D["localStorage.ts<br/>safe read/write"]
E["chatCache.ts<br/>in-memory message/snapshot cache"]
F["prefetch.ts<br/>generic prefetch manager"]
end
subgraph "Server"
G["rate-limit.ts<br/>in-process store"]
H["rate-limiter.ts<br/>sliding window limiter"]
end
A --> D
B --> D
B --> C
C --> D
E --> D
F --> D
G --> C
H --> C
```

**Diagram sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [useGitHubStats.ts:27-148](file://app/lib/hooks/useGitHubStats.ts#L27-L148)
- [githubApiService.ts:409-449](file://app/lib/services/githubApiService.ts#L409-L449)
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)
- [chatCache.ts:1-92](file://app/lib/persistence/chatCache.ts#L1-L92)
- [prefetch.ts:51-100](file://app/lib/performance/prefetch.ts#L51-L100)
- [rate-limit.ts:30-344](file://app/lib/.server/api/rate-limit.ts#L30-L344)
- [rate-limiter.ts:1-50](file://app/lib/.server/security/rate-limiter.ts#L1-L50)

**Section sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [useGitHubStats.ts:27-148](file://app/lib/hooks/useGitHubStats.ts#L27-L148)
- [githubApiService.ts:409-449](file://app/lib/services/githubApiService.ts#L409-L449)
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)
- [chatCache.ts:1-92](file://app/lib/persistence/chatCache.ts#L1-L92)
- [prefetch.ts:51-100](file://app/lib/performance/prefetch.ts#L51-L100)
- [rate-limit.ts:30-344](file://app/lib/.server/api/rate-limit.ts#L30-L344)
- [rate-limiter.ts:1-50](file://app/lib/.server/security/rate-limiter.ts#L1-L50)

## Core Components
- Browser localStorage cache manager: Provides listing, stats, compacting, and clearing of GitHub-related keys stored in localStorage.
- Stats hook with TTL: Loads, saves, and refreshes GitHub stats using localStorage with a configurable timeout and user-scoped key.
- API service: Performs GitHub API calls; exposes placeholder methods for cache clearing.
- Safe localStorage helpers: Encapsulate JSON serialization and error handling for persistence.
- In-memory caches: Chat message/snapshot caches keyed by database scope; generic prefetch manager for deduplicating and canceling pending loads.
- Server-side rate limiters: In-process stores and sliding-window counters that affect request patterns and cache freshness.

Key responsibilities:
- Storage: localStorage for durable client-side entries; in-memory Maps for ephemeral caches.
- Expiration: Time-based TTL for stats; explicit compaction and manual/expired entry removal.
- Invalidation: User login change, explicit clear, stale checks, and server-side reset utilities.
- Monitoring: UI panel showing total size, entry count, oldest/newest timestamps, and status.
- Prefetching: Generic prefetch manager and chat cache prefetch to prime in-memory caches before use.

**Section sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [useGitHubStats.ts:27-148](file://app/lib/hooks/useGitHubStats.ts#L27-L148)
- [githubApiService.ts:409-449](file://app/lib/services/githubApiService.ts#L409-L449)
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)
- [chatCache.ts:1-92](file://app/lib/persistence/chatCache.ts#L1-L92)
- [prefetch.ts:51-100](file://app/lib/performance/prefetch.ts#L51-L100)
- [rate-limit.ts:30-344](file://app/lib/.server/api/rate-limit.ts#L30-L344)
- [rate-limiter.ts:1-50](file://app/lib/.server/security/rate-limiter.ts#L1-L50)

## Architecture Overview
The caching architecture combines persistent browser storage with in-memory caches and server-side rate limiting.

```mermaid
sequenceDiagram
participant UI as "GitHubCacheManager.tsx"
participant LS as "localStorage.ts"
participant Hook as "useGitHubStats.ts"
participant Svc as "githubApiService.ts"
participant GH as "GitHub API"
participant Mem as "In-memory caches"
UI->>LS : Read/Write GitHub keys
Hook->>LS : Load stats by key + timestamp
alt Stale or missing
Hook->>Svc : generateComprehensiveStats()
Svc->>GH : GET /user, repos, orgs, events
GH-->>Svc : JSON responses
Svc-->>Hook : Aggregated stats
Hook->>LS : Save stats with timestamp
else Fresh
Hook-->>UI : Use cached stats
end
Mem->>Mem : Prefetch chat messages/snapshots
```

**Diagram sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [useGitHubStats.ts:113-206](file://app/lib/hooks/useGitHubStats.ts#L113-L206)
- [githubApiService.ts:348-407](file://app/lib/services/githubApiService.ts#L348-L407)
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)
- [chatCache.ts:15-49](file://app/lib/persistence/chatCache.ts#L15-L49)

## Detailed Component Analysis

### GitHubCacheManager (Browser localStorage Manager)
Responsibilities:
- Enumerates known GitHub cache keys from localStorage
- Computes total size, entry count, oldest/newest timestamps
- Clears all or specific keys
- Removes expired entries based on timestamp field
- Compacts entries by re-serializing with updated lastAccessed
- Formats byte sizes for display

Expiration and cleanup:
- Expired entries are removed if now - timestamp exceeds maxAge (default 24 hours).
- Compaction updates lastAccessed and rewrites entries.

Size limits and memory management:
- No hard cap enforced; relies on localStorage quotas and manual/expired cleanup.
- Size formatting helps users monitor usage.

Monitoring and debugging:
- Displays total size, entry count, oldest/newest timestamps, and active/empty status.
- Provides per-entry actions to remove individual keys.

```mermaid
flowchart TD
Start(["Start"]) --> List["List known GitHub keys"]
List --> Parse["Parse each entry<br/>compute size & timestamps"]
Parse --> Stats["Compute total size,<br/>entry count,<br/>oldest/newest"]
Stats --> Actions{"User action?"}
Actions --> |Clear All| ClearAll["Remove all keys"]
Actions --> |Clear Expired| ClearExpired["Remove entries older than maxAge"]
Actions --> |Compact| Compact["Re-serialize with lastAccessed"]
Actions --> |Clear Specific| ClearSpecific["Remove selected key"]
ClearAll --> End(["Done"])
ClearExpired --> End
Compact --> End
ClearSpecific --> End
```

**Diagram sources**
- [GitHubCacheManager.tsx:38-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L38-L138)

**Section sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)

### useGitHubStats (TTL-based Stats Cache)
Responsibilities:
- Maintains state for stats loading, refreshing, errors, and lastUpdated time
- Checks staleness against a configurable cacheTimeout
- Loads cached stats from localStorage when available and matches current user
- Saves new stats with timestamp and userLogin for isolation
- Refreshes stats via server route or direct API service call
- Updates connection object and persists changes

Expiration policy:
- Default TTL is 30 minutes; can be overridden via options.
- Staleness computed from lastUpdated vs cacheTimeout.

Invalidation strategies:
- Manual clear removes the stats key
- Corrupted cache detected during parse triggers removal
- Auto-fetch respects autoFetch flag and connection availability

Warming and prefetching:
- Hooks can trigger auto-fetch after mount or on connection change
- Can integrate with prefetch utilities to prime data before interaction

Offline support:
- Falls back to cached stats when network unavailable or stale
- Errors are surfaced without crashing UI

```mermaid
sequenceDiagram
participant UI as "Consumer"
participant Hook as "useGitHubStats.ts"
participant LS as "localStorage.ts"
participant Svc as "githubApiService.ts"
UI->>Hook : Mount / connect
Hook->>LS : Load stats by key
alt Found & not stale
Hook-->>UI : Return cached stats
else Missing or stale
Hook->>Svc : Fetch stats
Svc-->>Hook : Stats payload
Hook->>LS : Save stats + timestamp + userLogin
Hook-->>UI : Return fresh stats
end
```

**Diagram sources**
- [useGitHubStats.ts:27-148](file://app/lib/hooks/useGitHubStats.ts#L27-L148)
- [useGitHubStats.ts:150-240](file://app/lib/hooks/useGitHubStats.ts#L150-L240)
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)
- [githubApiService.ts:348-407](file://app/lib/services/githubApiService.ts#L348-L407)

**Section sources**
- [useGitHubStats.ts:27-148](file://app/lib/hooks/useGitHubStats.ts#L27-L148)
- [useGitHubStats.ts:150-240](file://app/lib/hooks/useGitHubStats.ts#L150-L240)

### githubApiService (Network Layer & Cache Hooks)
Responsibilities:
- Configures token and base URL
- Makes authenticated requests to GitHub endpoints
- Aggregates repository details and computes comprehensive stats
- Exposes clearCache() and clearUserCache() placeholders for future caching logic

Integration points:
- Called by useGitHubStats for stats generation
- Rate limit headers may be returned by server middleware (see server sections)

Cache-related notes:
- clearCache() and clearUserCache() are currently placeholders; actual persistence is handled by UI and hooks.

**Section sources**
- [githubApiService.ts:29-73](file://app/lib/services/githubApiService.ts#L29-L73)
- [githubApiService.ts:348-407](file://app/lib/services/githubApiService.ts#L348-L407)
- [githubApiService.ts:409-449](file://app/lib/services/githubApiService.ts#L409-L449)

### localStorage Utilities (Safe Persistence)
Responsibilities:
- Guard against non-browser environments
- Wrap JSON.parse/stringify with try/catch and log errors
- Provide get/set helpers for consistent access

Usage:
- Used by hooks and managers to safely persist and retrieve cache entries

**Section sources**
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)

### In-Memory Caches (Chat Messages/Snapshots & Prefetch)
Responsibilities:
- chatCache.ts: Prefetches and caches promises for messages and snapshots scoped by database instance; invalidates on save/update
- prefetch.ts: Generic manager to deduplicate pending loads, cancel timeouts, and invalidate entries

Memory management:
- WeakMap scoping prevents leaks across database instances
- Failed prefetches are removed so retries succeed

**Section sources**
- [chatCache.ts:1-92](file://app/lib/persistence/chatCache.ts#L1-L92)
- [prefetch.ts:51-100](file://app/lib/performance/prefetch.ts#L51-L100)

### Server-Side Rate Limiting (Request Control)
Responsibilities:
- rate-limit.ts: In-process store for request budgets; sets response headers for limit/remaining
- rate-limiter.ts: Sliding window limiter with bucket pruning to bound memory

Impact on caching:
- Rate limits influence when clients should rely on cached data and avoid repeated requests

**Section sources**
- [rate-limit.ts:30-344](file://app/lib/.server/api/rate-limit.ts#L30-L344)
- [rate-limiter.ts:1-50](file://app/lib/.server/security/rate-limiter.ts#L1-L50)

## Dependency Analysis
```mermaid
graph LR
UI["GitHubCacheManager.tsx"] --> LS["localStorage.ts"]
Hook["useGitHubStats.ts"] --> LS
Hook --> Svc["githubApiService.ts"]
Svc --> LS
Mem["chatCache.ts"] --> LS
Pref["prefetch.ts"] --> LS
RL["rate-limit.ts"] --> Svc
RW["rate-limiter.ts"] --> Svc
```

**Diagram sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [useGitHubStats.ts:27-148](file://app/lib/hooks/useGitHubStats.ts#L27-L148)
- [githubApiService.ts:409-449](file://app/lib/services/githubApiService.ts#L409-L449)
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)
- [chatCache.ts:1-92](file://app/lib/persistence/chatCache.ts#L1-L92)
- [prefetch.ts:51-100](file://app/lib/performance/prefetch.ts#L51-L100)
- [rate-limit.ts:30-344](file://app/lib/.server/api/rate-limit.ts#L30-L344)
- [rate-limiter.ts:1-50](file://app/lib/.server/security/rate-limiter.ts#L1-L50)

**Section sources**
- [GitHubCacheManager.tsx:28-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L28-L138)
- [useGitHubStats.ts:27-148](file://app/lib/hooks/useGitHubStats.ts#L27-L148)
- [githubApiService.ts:409-449](file://app/lib/services/githubApiService.ts#L409-L449)
- [localStorage.ts:1-29](file://app/lib/persistence/localStorage.ts#L1-L29)
- [chatCache.ts:1-92](file://app/lib/persistence/chatCache.ts#L1-L92)
- [prefetch.ts:51-100](file://app/lib/performance/prefetch.ts#L51-L100)
- [rate-limit.ts:30-344](file://app/lib/.server/api/rate-limit.ts#L30-L344)
- [rate-limiter.ts:1-50](file://app/lib/.server/security/rate-limiter.ts#L1-L50)

## Performance Considerations
- Prefer in-memory caches for hot paths (e.g., chat messages/snapshots) to reduce I/O overhead.
- Use TTL-based stats caching to minimize expensive aggregation and network calls.
- Leverage prefetching to prime caches before user interactions.
- Monitor localStorage size via the UI manager; consider periodic compaction and expired entry cleanup.
- Respect server-side rate limits; back off and rely on cached data when approaching limits.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Corrupted cache entries:
  - The stats hook detects parse failures and removes the corrupted key automatically.
  - The cache manager logs warnings for failed parsing and allows manual clearing.
- Stale data:
  - Increase cacheTimeout or force refresh via UI controls.
  - Use clearStats() to remove cached stats and refetch.
- High memory usage:
  - Run compaction to update lastAccessed and re-serialize entries.
  - Remove expired entries and unused keys.
- Rate limiting:
  - Check server headers and adjust request frequency.
  - Rely on cached data until reset time passes.

Operational steps:
- Clear all GitHub cache keys via the UI manager.
- Clear expired entries with default 24-hour threshold.
- Compact entries to keep metadata current.
- Use server-side reset utilities to clear in-process rate limit stores during testing.

**Section sources**
- [useGitHubStats.ts:113-148](file://app/lib/hooks/useGitHubStats.ts#L113-L148)
- [GitHubCacheManager.tsx:38-138](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L38-L138)
- [rate-limit.ts:30-344](file://app/lib/.server/api/rate-limit.ts#L30-L344)

## Conclusion
The GitHub API caching strategy combines durable localStorage entries with in-memory caches and server-side rate limiting. Expiration is TTL-driven for stats, while the UI provides tools to inspect, compact, and clear cache entries. Prefetching and in-memory deduplication improve responsiveness. For robust operations, monitor size and staleness, handle corruption gracefully, and align request patterns with server rate limits.

[No sources needed since this section summarizes without analyzing specific files]