# Cloud Integration API

<cite>
**Referenced Files in This Document**
- [api.github-user.ts](file://app/routes/api.github-user.ts)
- [api.github-stats.ts](file://app/routes/api.github-stats.ts)
- [api.github-branches.ts](file://app/routes/api.github-branches.ts)
- [api.gitlab-projects.ts](file://app/routes/api.gitlab-projects.ts)
- [api.gitlab-branches.ts](file://app/routes/api.gitlab-branches.ts)
- [api.netlify-user.ts](file://app/routes/api.netlify-user.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [security.ts](file://app/lib/security.ts)
- [cookies.ts](file://app/lib/api/cookies.ts)
- [platform.ts](file://app/config/platform.ts)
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
This document provides comprehensive API documentation for cloud service integration endpoints that connect to GitHub, GitLab, Netlify, and Vercel. It covers authentication flows (OAuth and API key management), rate limiting, error handling, and data synchronization patterns. The endpoints are implemented as server-side routes that proxy requests to external APIs using tokens sourced from cookies or environment variables.

## Project Structure
The cloud integration endpoints live under the routes directory and follow a consistent pattern:
- Each provider has dedicated route files for user info, stats, branches, projects, and actions.
- Security is enforced via a shared security wrapper that applies CORS, method checks, and IP-based rate limiting.
- Tokens are read from cookies or environment variables through a cookie utility.
- Platform configuration gates whether connectors are enabled.

```mermaid
graph TB
subgraph "Routes"
GUser["GitHub User<br/>api.github-user.ts"]
GStats["GitHub Stats<br/>api.github-stats.ts"]
GBran["GitHub Branches<br/>api.github-branches.ts"]
GLProj["GitLab Projects<br/>api.gitlab-projects.ts"]
GLBran["GitLab Branches<br/>api.gitlab-branches.ts"]
NUser["Netlify User<br/>api.netlify-user.ts"]
VUser["Vercel User<br/>api.vercel-user.ts"]
end
subgraph "Shared"
Sec["Security Wrapper<br/>security.ts"]
Ck["Cookie Token Reader<br/>cookies.ts"]
Plat["Platform Config<br/>platform.ts"]
end
GUser --> Sec
GStats --> Sec
GBran --> Sec
GLProj --> Sec
GLBran --> Sec
NUser --> Sec
VUser --> Sec
GUser --> Ck
GStats --> Ck
GBran --> Ck
NUser --> Ck
VUser --> Ck
NUser --> Plat
VUser --> Plat
```

**Diagram sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.gitlab-projects.ts:1-105](file://app/routes/api.gitlab-projects.ts#L1-L105)
- [api.gitlab-branches.ts:1-144](file://app/routes/api.gitlab-branches.ts#L1-L144)
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

**Section sources**
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

## Core Components
- Security wrapper: Applies CORS, allowed methods, IP-based rate limiting, and optional session auth. It also sanitizes errors and ensures security headers on all responses.
- Cookie token reader: Parses cookies and extracts provider API keys stored in a JSON object under a specific cookie key.
- Platform config: Controls which external connectors are enabled/disabled and returns a standardized disabled response when a connector is not available.

Key responsibilities:
- Rate limiting: All endpoints use IP-only rate limiting by default; some explicitly enable it via options.
- Error handling: Routes return structured JSON with status codes and messages; the security wrapper normalizes typed errors and prevents sensitive information leakage.
- Token resolution: Tokens are resolved from cookies first, then environment variables, with fallbacks per provider.

**Section sources**
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

## Architecture Overview
The integration architecture follows a secure proxy pattern:
- Client calls internal routes.
- The security wrapper validates origin, method, and rate limit.
- The route resolves the provider token from cookies/env.
- The route proxies to the external provider API and returns normalized JSON.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Router as "React Router"
participant Sec as "withSecurity"
participant Route as "Provider Route"
participant Provider as "External API"
Client->>Router : HTTP Request
Router->>Sec : Wrap handler
Sec->>Sec : Validate Origin + Method
Sec->>Sec : Check IP Rate Limit
Sec->>Route : Invoke handler
Route->>Route : Resolve Token (Cookies/Env)
Route->>Provider : Proxy Request
Provider-->>Route : Response
Route-->>Sec : JSON Response
Sec-->>Client : JSON Response (Security Headers)
```

**Diagram sources**
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.gitlab-projects.ts:1-105](file://app/routes/api.gitlab-projects.ts#L1-L105)
- [api.gitlab-branches.ts:1-144](file://app/routes/api.gitlab-branches.ts#L1-L144)
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)

## Detailed Component Analysis

### GitHub Integration
Endpoints:
- GET /api/github-user: Fetches current user profile.
- POST /api/github-user: Actions include get_repos, get_branches, search_repos, get_token.
- GET /api/github-stats: Aggregates repository stats, languages, stars/forks, and recent activity.
- GET/POST /api/github-branches: Lists branches for a given owner/repo, marks default branch.

Authentication:
- Token resolution order: cookies.apiKeys.GITHUB_API_KEY or VITE_GITHUB_ACCESS_TOKEN, then context.env.* or process.env.*.
- Authorization header uses Bearer token when calling GitHub API.

Rate limiting:
- Enabled via withSecurity options for loader/action where specified.

Error handling:
- Returns 401 for missing/invalid tokens.
- Returns 500 with sanitized details for unexpected errors.

Data synchronization:
- Stats endpoint paginates repositories and fetches branch counts via Link header to avoid full pagination.
- Branches endpoint sorts default branch first, then alphabetically.

```mermaid
flowchart TD
Start(["GET /api/github-stats"]) --> Auth["Resolve GitHub Token"]
Auth --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 'GitHub token not found'"]
HasToken --> |Yes| GetUser["GET /user"]
GetUser --> OkUser{"OK?"}
OkUser --> |No| Err401U["Return 401 'Invalid GitHub token'"]
OkUser --> |Yes| ListRepos["GET /user/repos (paginated)"]
ListRepos --> BranchCounts["GET /repos/{owner}/{repo}/branches?per_page=1 (Link header)"]
BranchCounts --> Aggregate["Aggregate stats & languages"]
Aggregate --> Return["Return JSON stats"]
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

### GitLab Integration
Endpoints:
- POST /api/gitlab-projects: Lists user’s projects with membership scope.
- POST /api/gitlab-branches: Lists branches for a project ID, marks default branch, includes push permissions.

Authentication:
- Token provided in request body (token field).
- Base URL configurable via gitlabUrl (defaults to https://gitlab.com).

Rate limiting:
- Enforced via withSecurity wrapper.

Error handling:
- Returns 401 for invalid token, 404 for missing project/access, 503 for network issues, and generic 500 for other errors.

Data synchronization:
- Branches sorted with default first, then alphabetical.
- Default branch name fetched from project metadata.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "GitLab Projects/Branches"
participant GL as "GitLab API"
Client->>Route : POST { token, gitlabUrl?, projectId? }
Route->>GL : GET /api/v4/projects (membership=true)
GL-->>Route : Projects list
Route-->>Client : { projects[], total }
Client->>Route : POST { token, gitlabUrl?, projectId }
Route->>GL : GET /api/v4/projects/{id}/repository/branches
Route->>GL : GET /api/v4/projects/{id}
GL-->>Route : Branches + default branch
Route-->>Client : { branches[], defaultBranch, total }
```

**Diagram sources**
- [api.gitlab-projects.ts:1-105](file://app/routes/api.gitlab-projects.ts#L1-L105)
- [api.gitlab-branches.ts:1-144](file://app/routes/api.gitlab-branches.ts#L1-L144)

**Section sources**
- [api.gitlab-projects.ts:1-105](file://app/routes/api.gitlab-projects.ts#L1-L105)
- [api.gitlab-branches.ts:1-144](file://app/routes/api.gitlab-branches.ts#L1-L144)

### Netlify Integration
Endpoints:
- GET /api/netlify-user: Fetches current user profile.
- POST /api/netlify-user: Action get_sites lists user sites.

Authentication:
- Token resolution order: cookies.apiKeys.VITE_NETLIFY_ACCESS_TOKEN, then context.env.* or process.env.*.

Feature gating:
- Connector must be enabled in platform config; otherwise returns a standardized disabled response.

Rate limiting:
- Enabled via withSecurity options.

Error handling:
- Returns 401 for missing/invalid tokens, 500 for unexpected errors.

```mermaid
flowchart TD
Start(["GET /api/netlify-user"]) --> Gate{"Connector enabled?"}
Gate --> |No| Disabled["Return 403 EXTERNAL_CLOUD_DISABLED"]
Gate --> |Yes| Auth["Resolve Netlify Token"]
Auth --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 'Netlify token not found'"]
HasToken --> |Yes| CallAPI["GET /api/v1/user"]
CallAPI --> Ok{"OK?"}
Ok --> |No| Err401U["Return 401 'Invalid Netlify token'"]
Ok --> |Yes| Return["Return user JSON"]
```

**Diagram sources**
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

**Section sources**
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

### Vercel Integration
Endpoints:
- GET /api/vercel-user: Fetches current user profile.
- POST /api/vercel-user: Action get_projects lists user projects.

Authentication:
- Token resolution order: cookies.apiKeys.VITE_VERCEL_ACCESS_TOKEN, then context.env.* or process.env.*, then Authorization header if present.

Feature gating:
- Connector must be enabled in platform config; otherwise returns a standardized disabled response.

Rate limiting:
- Enabled via withSecurity options.

Error handling:
- Returns 401 for missing/invalid tokens, 500 for unexpected errors.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "Vercel User/Projects"
participant VC as "Vercel API"
Client->>Route : GET /api/vercel-user
Route->>Route : Resolve Token (Cookies/Env/Header)
Route->>VC : GET /v2/user
VC-->>Route : User
Route-->>Client : User JSON
Client->>Route : POST { action : get_projects }
Route->>VC : GET /v13/projects
VC-->>Route : Projects
Route-->>Client : { projects[], totalProjects }
```

**Diagram sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

**Section sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

### Supabase Integration
Note: There is no Supabase user endpoint file in the repository. If you need Supabase user management, consider implementing a new route following the same patterns used by other providers (token resolution from cookies/env, security wrapper, and standardized error handling).

[No sources needed since this section doesn't analyze specific source files]

## Dependency Analysis
- All routes depend on the security wrapper for CORS, method validation, and rate limiting.
- GitHub, Netlify, and Vercel routes depend on the cookie token reader to resolve provider tokens.
- Netlify and Vercel routes depend on platform configuration to gate availability.

```mermaid
graph LR
Sec["security.ts"] --> GUser["api.github-user.ts"]
Sec --> GStats["api.github-stats.ts"]
Sec --> GBran["api.github-branches.ts"]
Sec --> GLProj["api.gitlab-projects.ts"]
Sec --> GLBran["api.gitlab-branches.ts"]
Sec --> NUser["api.netlify-user.ts"]
Sec --> VUser["api.vercel-user.ts"]
Ck["cookies.ts"] --> GUser
Ck --> GStats
Ck --> GBran
Ck --> NUser
Ck --> VUser
Plat["platform.ts"] --> NUser
Plat --> VUser
```

**Diagram sources**
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.gitlab-projects.ts:1-105](file://app/routes/api.gitlab-projects.ts#L1-L105)
- [api.gitlab-branches.ts:1-144](file://app/routes/api.gitlab-branches.ts#L1-L144)
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)

**Section sources**
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

## Performance Considerations
- Pagination: GitHub stats endpoint paginates repositories and limits branch count queries to the first 50 repos to reduce API calls.
- Parallel requests: Uses Promise.allSettled to concurrently fetch branch counts while tolerating failures.
- Link header parsing: Extracts last page number from Link header to estimate branch counts without full pagination.
- Sorting: Branch lists sort default branch first, then alphabetically to improve UX.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing or invalid tokens:
  - Ensure provider tokens are set in cookies.apiKeys or environment variables.
  - For Vercel, Authorization header can supply a token if cookies/env are absent.
- Rate limiting:
  - Requests may be throttled; check Retry-After and X-RateLimit-Reset headers.
- Network connectivity:
  - GitLab/GitHub endpoints return 503 when fetch fails; verify network and DNS.
- Feature gating:
  - Netlify/Vercel endpoints return 403 if connectors are disabled in platform config.

Error normalization:
- The security wrapper preserves typed API errors and standardizes 500 responses with sanitized messages.

**Section sources**
- [security.ts:208-227](file://app/lib/security.ts#L208-L227)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [api.gitlab-projects.ts:74-101](file://app/routes/api.gitlab-projects.ts#L74-L101)
- [api.gitlab-branches.ts:113-141](file://app/routes/api.gitlab-branches.ts#L113-L141)
- [platform.ts:36-44](file://app/config/platform.ts#L36-L44)

## Conclusion
The cloud integration endpoints provide a consistent, secure, and rate-limited interface to GitHub, GitLab, Netlify, and Vercel. They centralize authentication token resolution, enforce security headers, and normalize errors. Use the documented endpoints to retrieve user profiles, repository/project listings, and branch information, and integrate them into your workflows for seamless external service management.

[No sources needed since this section summarizes without analyzing specific files]