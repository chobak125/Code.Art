# GitHub Integration API

<cite>
**Referenced Files in This Document**
- [api.github-user.ts](file://app/routes/api.github-user.ts)
- [api.github-branches.ts](file://app/routes/api.github-branches.ts)
- [api.github-stats.ts](file://app/routes/api.github-stats.ts)
- [GitHub.ts](file://app/types/GitHub.ts)
- [security.ts](file://app/lib/security.ts)
- [cookies.ts](file://app/lib/api/cookies.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
- [useGitHubConnection.ts](file://app/lib/hooks/useGitHubConnection.ts)
- [githubConnection.ts](file://app/lib/stores/githubConnection.ts)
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
This document provides comprehensive API documentation for the GitHub integration endpoints. It covers user information retrieval, repository management, branch operations, and statistics collection. It also documents authentication via cookies and environment variables, rate limiting behavior, error handling patterns, and token validation flows. The goal is to help developers integrate with the GitHub endpoints safely and efficiently.

## Project Structure
The GitHub integration is implemented as server-side routes that:
- Extract tokens from cookies or environment variables
- Call the GitHub REST API on behalf of authenticated clients
- Apply security headers and IP-based rate limiting
- Return normalized responses typed by shared TypeScript interfaces

```mermaid
graph TB
Client["Client App"] --> Router["React Router Routes"]
Router --> UserRoute["GET /api/github-user<br/>POST /api/github-user"]
Router --> BranchesRoute["GET /api/github-branches<br/>POST /api/github-branches"]
Router --> StatsRoute["GET /api/github-stats"]
UserRoute --> Security["withSecurity wrapper"]
BranchesRoute --> Security
StatsRoute --> Security
Security --> RateLimit["IP rate limiter"]
Security --> CookieParser["Cookie API key parser"]
UserRoute --> GH["GitHub REST API"]
BranchesRoute --> GH
StatsRoute --> GH
```

**Diagram sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)

## Core Components
- GitHub user endpoint: retrieves profile data and supports actions like listing repositories, fetching branches, searching repositories, and returning a token for Git operations.
- GitHub branches endpoint: fetches repository branches, marks the default branch, and returns sorted results.
- GitHub stats endpoint: aggregates user repositories, calculates totals (stars, forks), language distribution, and recent activity windows.
- Security wrapper: enforces CORS, allowed methods, IP rate limiting, and standardized error formatting.
- Cookie-based API key extraction: reads provider keys from cookies for server-side use.
- Types: strongly-typed models for GitHub responses, stats, and connection state.

Key responsibilities:
- Token resolution order: cookie API keys → Cloudflare env → process.env
- Error normalization: consistent JSON error envelopes
- Rate limiting: per-IP budget with prefix rules for GitHub endpoints

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [security.ts:183-227](file://app/lib/security.ts#L183-L227)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Architecture Overview
The GitHub integration follows a secure, server-mediated pattern:
- Clients call internal API routes rather than calling GitHub directly.
- Tokens are resolved server-side from cookies or environment variables.
- All requests pass through a security wrapper that applies CORS, method checks, and IP rate limiting.
- Responses are normalized and include security headers.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Router"
participant S as "withSecurity"
participant RL as "Rate Limiter"
participant CP as "Cookie Parser"
participant G as "GitHub API"
C->>R : GET /api/github-user
R->>S : Wrap loader
S->>RL : Check IP rate limit
RL-->>S : Allowed or blocked
S->>CP : Parse cookies for apiKeys
CP-->>S : {GITHUB_API_KEY, ...}
S->>G : Fetch /user with Bearer token
G-->>S : User profile
S-->>C : Normalized user response
```

**Diagram sources**
- [api.github-user.ts:1-65](file://app/routes/api.github-user.ts#L1-L65)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)

## Detailed Component Analysis

### GitHub User Endpoint
- Purpose: Retrieve authenticated user profile and perform repository-related actions.
- Methods:
  - GET: Returns current user profile fields.
  - POST: Supports actions:
    - get_repos: Lists user repositories with pagination parameters.
    - get_branches: Requires repo full name; returns branches with commit info and protection status.
    - search_repos: Searches repositories by query with sorting and page size.
    - get_token: Returns the configured GitHub token for Git operations.
- Authentication:
  - Token resolution order: cookie API keys → Cloudflare env → process.env.
  - If no token is found, returns 401 with an error message.
- Error handling:
  - 401 when token missing or invalid.
  - 400 for missing required parameters.
  - 500 for unexpected errors with sanitized messages.

Example usage paths:
- Fetch user data: GET /api/github-user
- List repositories: POST /api/github-user with action=get_repos
- Get branches: POST /api/github-user with action=get_branches and repo=owner/name
- Search repositories: POST /api/github-user with action=search_repos and query=...
- Get token: POST /api/github-user with action=get_token

```mermaid
flowchart TD
Start(["Request Received"]) --> Auth["Resolve GitHub Token<br/>from cookies/env"]
Auth --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401 'GitHub token not found'"]
HasToken --> |Yes| Action{"Action"}
Action --> |get_repos| Repos["Fetch /user/repos"]
Action --> |get_branches| Branches["Validate repo param<br/>Fetch /repos/{owner}/{repo}/branches"]
Action --> |search_repos| Search["Validate query<br/>Fetch /search/repositories"]
Action --> |get_token| Token["Return token"]
Repos --> Normalize["Normalize payload"]
Branches --> Normalize
Search --> Normalize
Normalize --> End(["Response"])
Err401 --> End
```

**Diagram sources**
- [api.github-user.ts:72-281](file://app/routes/api.github-user.ts#L72-L281)

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)

### GitHub Branches Endpoint
- Purpose: Fetch repository branches and mark the default branch.
- Methods:
  - GET: Accepts owner and repo as query params; resolves token from cookies/env.
  - POST: Accepts owner, repo, and token in request body.
- Behavior:
  - First fetches repository metadata to determine default branch.
  - Fetches branches with per_page=100.
  - Transforms and sorts branches so default appears first, then alphabetically.
- Error handling:
  - 400 if owner/repo missing.
  - 401 if token missing.
  - 404 if repository not found.
  - 503 for network connectivity issues.
  - 500 for other failures.

Example usage paths:
- GET /api/github-branches?owner=org&repo=name
- POST /api/github-branches with JSON body { owner, repo, token }

```mermaid
sequenceDiagram
participant C as "Client"
participant BR as "Branches Route"
participant GH as "GitHub API"
C->>BR : GET /api/github-branches?owner=&repo=
BR->>GH : GET /repos/{owner}/{repo}
GH-->>BR : Repository info (default_branch)
BR->>GH : GET /repos/{owner}/{repo}/branches?per_page=100
GH-->>BR : Branches list
BR->>BR : Mark default, sort, transform
BR-->>C : { branches, defaultBranch, total }
```

**Diagram sources**
- [api.github-branches.ts:20-166](file://app/routes/api.github-branches.ts#L20-L166)

**Section sources**
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)

### GitHub Stats Endpoint
- Purpose: Aggregate comprehensive GitHub statistics for the authenticated user.
- Methods:
  - GET: Fetches user profile and paginates repositories, computes totals, languages, and recent activity windows.
- Behavior:
  - Resolves token from cookies/env.
  - Fetches /user and /user/repos with pagination.
  - Optionally enriches repos with branch counts using Link header parsing.
  - Computes public/private repo counts, stars/forks totals, language distribution, and timestamps.
- Error handling:
  - 401 if token missing or invalid.
  - 500 for unexpected errors with sanitized messages.

Example usage path:
- GET /api/github-stats

```mermaid
flowchart TD
Start(["Request Received"]) --> Auth["Resolve GitHub Token"]
Auth --> HasToken{"Token present?"}
HasToken --> |No| Err401["Return 401"]
HasToken --> |Yes| User["Fetch /user"]
User --> Repos["Paginate /user/repos"]
Repos --> Enrich["Optionally enrich branch counts"]
Enrich --> Compute["Compute stats:<br/>public/private, stars, forks,<br/>languages, timestamps"]
Compute --> End(["Return GitHubStats"])
Err401 --> End
```

**Diagram sources**
- [api.github-stats.ts:5-199](file://app/routes/api.github-stats.ts#L5-L199)

**Section sources**
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)

### Security Wrapper and Token Validation
- Security wrapper:
  - Applies CORS policies and security headers.
  - Validates allowed HTTP methods.
  - Enforces IP-based rate limiting before route logic runs.
  - Normalizes errors into a consistent JSON envelope.
- Token validation:
  - Each route validates presence of a GitHub token.
  - Invalid or missing tokens return 401.
  - Errors are sanitized to avoid leaking sensitive details.

```mermaid
classDiagram
class WithSecurity {
+checkRateLimit(request, endpoint, context)
+createSecurityHeaders(request)
+validateApiKeyFormat(apiKey, provider)
+sanitizeErrorMessage(error, isDevelopment)
+withSecurity(handler, options)
}
class Cookies {
+parseCookies(cookieHeader)
+getApiKeysFromCookie(cookieHeader)
}
class RateLimit {
+checkIpRateLimit(request, endpoint, context)
}
WithSecurity --> Cookies : "uses"
WithSecurity --> RateLimit : "uses"
```

**Diagram sources**
- [security.ts:183-227](file://app/lib/security.ts#L183-L227)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)

**Section sources**
- [security.ts:183-227](file://app/lib/security.ts#L183-L227)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)

### OAuth Authentication Flow
- The application supports both classic and fine-grained GitHub tokens.
- Client-side hooks validate tokens by calling GitHub’s /user endpoint.
- Successful validation updates connection state and persists credentials securely.
- Environment and cookie storage provide server-side access to tokens.

```mermaid
sequenceDiagram
participant UI as "UI Hook"
participant GH as "GitHub API"
participant Store as "Connection Store"
UI->>GH : Test token via /user
GH-->>UI : User profile or error
alt Success
UI->>Store : Update connection state
Store->>Store : Persist token and username
Store-->>UI : Ready for API calls
else Failure
UI->>UI : Show error and prompt re-auth
end
```

**Diagram sources**
- [useGitHubConnection.ts:100-126](file://app/lib/hooks/useGitHubConnection.ts#L100-L126)
- [githubConnection.ts:91-121](file://app/lib/stores/githubConnection.ts#L91-L121)

**Section sources**
- [useGitHubConnection.ts:100-126](file://app/lib/hooks/useGitHubConnection.ts#L100-L126)
- [githubConnection.ts:91-121](file://app/lib/stores/githubConnection.ts#L91-L121)

### API Key Management from Cookies and Environment Variables
- Cookies:
  - API keys are stored under a JSON object named apiKeys within cookies.
  - Server parses cookies and extracts provider-specific keys.
- Environment:
  - Tokens can be provided via Cloudflare environment variables or Node process.env.
- Resolution order:
  - Cookie API keys take precedence, followed by Cloudflare env, then process.env.

```mermaid
flowchart TD
A["Request arrives"] --> B["Parse cookies"]
B --> C["Extract apiKeys JSON"]
C --> D{"GITHUB_API_KEY present?"}
D --> |Yes| E["Use cookie token"]
D --> |No| F["Check Cloudflare env"]
F --> G{"GITHUB_TOKEN present?"}
G --> |Yes| H["Use env token"]
G --> |No| I["Check process.env"]
I --> J{"VITE_GITHUB_ACCESS_TOKEN present?"}
J --> |Yes| K["Use process.env token"]
J --> |No| L["Return 401"]
```

**Diagram sources**
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [api.github-user.ts:10-21](file://app/routes/api.github-user.ts#L10-L21)
- [api.github-stats.ts:11-22](file://app/routes/api.github-stats.ts#L11-L22)

**Section sources**
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [api.github-user.ts:1-65](file://app/routes/api.github-user.ts#L1-L65)
- [api.github-stats.ts:1-22](file://app/routes/api.github-stats.ts#L1-L22)

### Rate Limiting Implementation
- IP-based rate limiting is applied by the security wrapper.
- Prefix rules apply stricter budgets to GitHub endpoints.
- When unavailable or blocked, the wrapper returns canonical error responses with appropriate headers.

Key behaviors:
- Per-IP windowed counters with reset times.
- Prefix rules for /api/github-* endpoints.
- Exposed headers include Retry-After and X-RateLimit-Reset.

**Section sources**
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)

### Error Handling Patterns
- Consistent JSON error envelopes with code, message, and optional action.
- Sanitized messages prevent leaking sensitive information in production.
- Specific status codes:
  - 400 for missing parameters.
  - 401 for missing or invalid tokens.
  - 404 for not found resources.
  - 500 for unexpected server errors.
  - 503 for connectivity issues.

Examples:
- Missing token: 401 with descriptive message.
- Invalid action: 400 with guidance.
- Network failure: 503 with user-friendly message.

**Section sources**
- [security.ts:205-227](file://app/lib/security.ts#L205-L227)
- [security.ts:338-398](file://app/lib/security.ts#L338-L398)
- [api.github-user.ts:270-281](file://app/routes/api.github-user.ts#L270-L281)
- [api.github-branches.ts:134-161](file://app/routes/api.github-branches.ts#L134-L161)
- [api.github-stats.ts:183-192](file://app/routes/api.github-stats.ts#L183-L192)

### Data Models and Types
- GitHubUserResponse: Profile fields returned by GitHub.
- GitHubRepoInfo: Repository metadata including visibility, topics, and metrics.
- GitHubBranch: Branch name and commit reference.
- GitHubStats: Aggregated statistics including repos, totals, languages, and timestamps.
- GitHubMetadata and GitHubConnectionState: Connection state and token type information.

These types ensure consistent payloads across endpoints and client components.

**Section sources**
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

### Service Layer and Advanced Operations
- githubApiService provides reusable methods for authenticated GitHub operations:
  - getAuthenticatedUser
  - getAllUserRepositories
  - getRepositoryBranches
  - generateComprehensiveStats
  - fetchUser and fetchStats
- It handles token configuration, error mapping, and parallel requests for efficiency.

```mermaid
classDiagram
class GitHubApiServiceClass {
+configure(config)
+_makeRequestInternal(endpoint, options)
+getAuthenticatedUser()
+getAllUserRepositories()
+getRepositoryBranches(owner, repo)
+generateComprehensiveStats(user)
+fetchUser(token, tokenType)
+fetchStats(token, tokenType)
}
```

**Diagram sources**
- [githubApiService.ts:51-73](file://app/lib/services/githubApiService.ts#L51-L73)
- [githubApiService.ts:78-99](file://app/lib/services/githubApiService.ts#L78-L99)
- [githubApiService.ts:104-133](file://app/lib/services/githubApiService.ts#L104-L133)
- [githubApiService.ts:263-343](file://app/lib/services/githubApiService.ts#L263-L343)
- [githubApiService.ts:412-435](file://app/lib/services/githubApiService.ts#L412-L435)

**Section sources**
- [githubApiService.ts:51-73](file://app/lib/services/githubApiService.ts#L51-L73)
- [githubApiService.ts:78-99](file://app/lib/services/githubApiService.ts#L78-L99)
- [githubApiService.ts:104-133](file://app/lib/services/githubApiService.ts#L104-L133)
- [githubApiService.ts:263-343](file://app/lib/services/githubApiService.ts#L263-L343)
- [githubApiService.ts:412-435](file://app/lib/services/githubApiService.ts#L412-L435)

## Dependency Analysis
- Routes depend on:
  - Cookie parser for API keys.
  - Security wrapper for CORS, method checks, and rate limiting.
  - Environment variables for fallback tokens.
- Service layer depends on:
  - Shared types for consistent payloads.
  - Parallel fetch utilities for performance.
- Rate limiter depends on:
  - In-memory store with pruning for memory efficiency.
  - Prefix rules for specific API families.

```mermaid
graph LR
Routes["API Routes"] --> Security["Security Wrapper"]
Routes --> Cookies["Cookie Parser"]
Routes --> Env["Environment Variables"]
Security --> RateLimit["Rate Limiter"]
Service["GitHubApiService"] --> Types["GitHub Types"]
Service --> Fetch["HTTP Fetch"]
```

**Diagram sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)
- [githubApiService.ts:51-73](file://app/lib/services/githubApiService.ts#L51-L73)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

**Section sources**
- [api.github-user.ts:1-287](file://app/routes/api.github-user.ts#L1-L287)
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [api.github-stats.ts:1-199](file://app/routes/api.github-stats.ts#L1-L199)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-143](file://app/lib/.server/api/rate-limit.ts#L98-L143)
- [githubApiService.ts:51-73](file://app/lib/services/githubApiService.ts#L51-L73)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Performance Considerations
- Pagination:
  - Repository listing uses per_page=100 and loops until fewer items are returned.
- Parallelism:
  - Branch counts and additional metrics are fetched concurrently where possible.
- Memory:
  - Rate limiter prunes expired entries to bound memory usage.
- Efficiency:
  - Default branch detection avoids unnecessary branch enumeration.
  - Language stats aggregation uses maps for O(n) complexity.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 401 Unauthorized:
  - Ensure a valid GitHub token is present in cookies or environment variables.
  - Verify token scope includes necessary permissions.
- 400 Bad Request:
  - Provide required parameters such as repo full name or search query.
- 404 Not Found:
  - Confirm repository exists and is accessible with the provided token.
- 500 Internal Server Error:
  - Check logs for detailed error messages; sanitize messages in production.
- 503 Service Unavailable:
  - Network connectivity issues to GitHub; retry after a short delay.
- Rate Limit Exceeded:
  - Respect Retry-After header; reduce request frequency or increase token tier.

**Section sources**
- [security.ts:205-227](file://app/lib/security.ts#L205-L227)
- [security.ts:338-398](file://app/lib/security.ts#L338-L398)
- [api.github-user.ts:270-281](file://app/routes/api.github-user.ts#L270-L281)
- [api.github-branches.ts:134-161](file://app/routes/api.github-branches.ts#L134-L161)
- [api.github-stats.ts:183-192](file://app/routes/api.github-stats.ts#L183-L192)

## Conclusion
The GitHub integration provides secure, server-mediated endpoints for retrieving user information, managing repositories, listing branches, and collecting statistics. Authentication is handled via cookies and environment variables, with robust error handling and IP-based rate limiting. The service layer offers reusable methods for advanced operations, ensuring consistency and performance across the application.

[No sources needed since this section summarizes without analyzing specific files]