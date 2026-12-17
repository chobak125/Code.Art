# Branch Management

<cite>
**Referenced Files in This Document**
- [api.github-branches.ts](file://app/routes/api.github-branches.ts)
- [BranchSelector.tsx](file://app/components/ui/BranchSelector.tsx)
- [GitHubRepositorySelector.tsx](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx)
- [githubApiService.ts](file://app/lib/services/githubApiService.ts)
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
This document provides detailed API documentation for GitHub branch management operations, focusing on the get_branches action used to fetch repository branches with commit information and protection status. It explains request parameters, response structure, error handling, and integration points with repository selection workflows and branch switching functionality.

## Project Structure
The branch management feature spans a small set of focused files:
- A server-side route that implements the get_branches action and returns normalized branch data.
- A UI component that calls the route and renders a selectable list of branches.
- A higher-level repository selector that opens the branch selector and wires up cloning.
- A service layer that also exposes a method to fetch branches from GitHub directly.
- Shared TypeScript types describing branch and repository shapes.

```mermaid
graph TB
subgraph "UI Layer"
BRS["BranchSelector.tsx"]
GRS["GitHubRepositorySelector.tsx"]
end
subgraph "API Layer"
RGT["api.github-branches.ts"]
end
subgraph "Service Layer"
GAS["githubApiService.ts"]
end
subgraph "Types"
TGH["GitHub.ts"]
end
GRS --> BRS
BRS --> RGT
RGT --> |"HTTP"| GH["GitHub REST API"]
GAS --> |"Direct HTTP"| GH
BRS -.-> TGH
RGT -.-> TGH
```

**Diagram sources**
- [BranchSelector.tsx:50-102](file://app/components/ui/BranchSelector.tsx#L50-L102)
- [GitHubRepositorySelector.tsx:116-133](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx#L116-L133)
- [api.github-branches.ts:20-165](file://app/routes/api.github-branches.ts#L20-L165)
- [githubApiService.ts:128-133](file://app/lib/services/githubApiService.ts#L128-L133)
- [GitHub.ts:72-78](file://app/types/GitHub.ts#L72-L78)

**Section sources**
- [api.github-branches.ts:1-166](file://app/routes/api.github-branches.ts#L1-L166)
- [BranchSelector.tsx:1-271](file://app/components/ui/BranchSelector.tsx#L1-L271)
- [GitHubRepositorySelector.tsx:1-316](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx#L1-L316)
- [githubApiService.ts:1-454](file://app/lib/services/githubApiService.ts#L1-L454)
- [GitHub.ts:1-190](file://app/types/GitHub.ts#L1-L190)

## Core Components
- Server route (get_branches): Validates inputs, authenticates against GitHub, retrieves default branch info, lists branches, normalizes data, sorts results, and returns a consistent JSON payload.
- BranchSelector UI: Calls the route via POST, handles loading/error states, displays branches with commit SHAs and protection indicators, and triggers branch selection callbacks.
- Repository Selector: Opens the BranchSelector when a repo is chosen, passes owner/repo/token, and forwards selected branch to clone workflow.
- Service layer: Provides an alternative direct call to GitHub’s /branches endpoint for internal use.
- Types: Define shared structures for branches and repositories.

Key responsibilities:
- Input validation and token resolution.
- Normalization of GitHub branch payloads into a stable shape.
- Sorting with default branch first.
- Error mapping to user-friendly messages and appropriate HTTP statuses.

**Section sources**
- [api.github-branches.ts:20-165](file://app/routes/api.github-branches.ts#L20-L165)
- [BranchSelector.tsx:50-117](file://app/components/ui/BranchSelector.tsx#L50-L117)
- [GitHubRepositorySelector.tsx:116-133](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx#L116-L133)
- [githubApiService.ts:128-133](file://app/lib/services/githubApiService.ts#L128-L133)
- [GitHub.ts:72-78](file://app/types/GitHub.ts#L72-L78)

## Architecture Overview
The get_branches flow integrates UI, server route, and GitHub REST API. The UI sends a POST with owner, repo, and token; the server validates, resolves authentication, queries GitHub, transforms data, and returns a normalized response.

```mermaid
sequenceDiagram
participant UI as "BranchSelector.tsx"
participant Route as "api.github-branches.ts"
participant GH as "GitHub REST API"
UI->>Route : POST /api/github-branches {owner, repo, token}
Route->>Route : Validate inputs and token
Route->>GH : GET /repos/{owner}/{repo} (default branch)
GH-->>Route : Repo info
Route->>GH : GET /repos/{owner}/{repo}/branches?per_page=100
GH-->>Route : Branches array
Route->>Route : Normalize + sort (default first)
Route-->>UI : { branches[], defaultBranch, total }
```

**Diagram sources**
- [BranchSelector.tsx:50-102](file://app/components/ui/BranchSelector.tsx#L50-L102)
- [api.github-branches.ts:26-133](file://app/routes/api.github-branches.ts#L26-L133)

## Detailed Component Analysis

### API: get_branches Action
- Endpoint: POST /api/github-branches
- Purpose: Fetch repository branches with commit SHA, URL, and protected flag; include default branch metadata.
- Request body fields:
  - owner: string (required)
  - repo: string (required)
  - token: string (required)
- Response fields:
  - branches: array of objects with name, sha, protected, isDefault
  - defaultBranch: string
  - total: number
- Error responses:
  - 400: Missing owner or repo, or missing token
  - 401: Invalid or missing GitHub token
  - 404: Repository not found
  - 500/503: Network or GitHub API errors

```mermaid
flowchart TD
Start(["Start"]) --> Parse["Parse request body<br/>Extract owner, repo, token"]
Parse --> Validate{"owner and repo present?"}
Validate --> |No| Err400a["Return 400: Owner and repo required"]
Validate --> |Yes| TokenCheck{"token present?"}
TokenCheck --> |No| Err400b["Return 400: Token required"]
TokenCheck --> |Yes| GetRepo["GET /repos/{owner}/{repo}"]
GetRepo --> RepoOk{"Response ok?"}
RepoOk --> |No| HandleRepoErr["Map 404/401 and return error"]
RepoOk --> |Yes| GetBranches["GET /repos/{owner}/{repo}/branches?per_page=100"]
GetBranches --> BranchesOk{"Response ok?"}
BranchesOk --> |No| ThrowFetch["Throw error"]
BranchesOk --> |Yes| Transform["Normalize to {name, sha, protected, isDefault}"]
Transform --> Sort["Sort: default first, then alphabetical"]
Sort --> Return["Return {branches, defaultBranch, total}"]
ThrowFetch --> Catch["Catch network/API errors"]
Catch --> MapErr["Map to 503 or 500 with message"]
```

**Diagram sources**
- [api.github-branches.ts:26-161](file://app/routes/api.github-branches.ts#L26-L161)

**Section sources**
- [api.github-branches.ts:20-165](file://app/routes/api.github-branches.ts#L20-L165)

### UI: BranchSelector Integration
- Calls POST /api/github-branches with provider-specific logic.
- Displays loading, error, and empty states.
- Shows branch name, short commit SHA, default star, and protected shield.
- On confirm, invokes onBranchSelect(selectedBranch).

```mermaid
sequenceDiagram
participant RS as "GitHubRepositorySelector.tsx"
participant BS as "BranchSelector.tsx"
participant API as "api.github-branches.ts"
RS->>BS : Open modal with {provider='github', owner, repo, token}
BS->>API : POST /api/github-branches {owner, repo, token}
API-->>BS : {branches, defaultBranch, total}
BS->>BS : Render list, select default
BS->>RS : onBranchSelect(branchName)
RS->>RS : Build cloneUrl and proceed
```

**Diagram sources**
- [BranchSelector.tsx:50-117](file://app/components/ui/BranchSelector.tsx#L50-L117)
- [GitHubRepositorySelector.tsx:116-133](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx#L116-L133)

**Section sources**
- [BranchSelector.tsx:50-117](file://app/components/ui/BranchSelector.tsx#L50-L117)
- [GitHubRepositorySelector.tsx:116-133](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx#L116-L133)

### Service Layer: Direct Branch Fetch
- Method: getRepositoryBranches(owner, repo)
- Uses internal request helper to call GitHub’s /branches endpoint.
- Returns raw branch array; can be used by other services.

```mermaid
classDiagram
class GitHubApiServiceClass {
+configure(config)
+getRepositoryBranches(owner, repo) Promise~GitHubBranch[]~
+getDetailedRepositoryInfo(owner, repo) Promise~DetailedRepoInfo~
}
class GitHubBranch {
+string name
+object commit
}
GitHubApiServiceClass --> GitHubBranch : "returns"
```

**Diagram sources**
- [githubApiService.ts:128-133](file://app/lib/services/githubApiService.ts#L128-L133)
- [GitHub.ts:72-78](file://app/types/GitHub.ts#L72-L78)

**Section sources**
- [githubApiService.ts:128-133](file://app/lib/services/githubApiService.ts#L128-L133)
- [GitHub.ts:72-78](file://app/types/GitHub.ts#L72-L78)

## Dependency Analysis
- BranchSelector depends on the server route for branch data and uses shared types for consistency.
- GitHubRepositorySelector composes BranchSelector and orchestrates clone workflow with selected branch.
- api.github-branches.ts depends on GitHub REST API and security wrapper for request handling.
- githubApiService.ts provides an alternative path to GitHub’s branches endpoint.

```mermaid
graph LR
GRS["GitHubRepositorySelector.tsx"] --> BRS["BranchSelector.tsx"]
BRS --> RGT["api.github-branches.ts"]
RGT --> GH["GitHub REST API"]
GAS["githubApiService.ts"] --> GH
BRS -.-> TGH["GitHub.ts"]
RGT -.-> TGH
```

**Diagram sources**
- [GitHubRepositorySelector.tsx:116-133](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx#L116-L133)
- [BranchSelector.tsx:50-117](file://app/components/ui/BranchSelector.tsx#L50-L117)
- [api.github-branches.ts:20-165](file://app/routes/api.github-branches.ts#L20-L165)
- [githubApiService.ts:128-133](file://app/lib/services/githubApiService.ts#L128-L133)
- [GitHub.ts:72-78](file://app/types/GitHub.ts#L72-L78)

**Section sources**
- [GitHubRepositorySelector.tsx:116-133](file://app/components/@settings/tabs/github/components/GitHubRepositorySelector.tsx#L116-L133)
- [BranchSelector.tsx:50-117](file://app/components/ui/BranchSelector.tsx#L50-L117)
- [api.github-branches.ts:20-165](file://app/routes/api.github-branches.ts#L20-L165)
- [githubApiService.ts:128-133](file://app/lib/services/githubApiService.ts#L128-L133)
- [GitHub.ts:72-78](file://app/types/GitHub.ts#L72-L78)

## Performance Considerations
- Pagination: The route requests per_page=100 for branches; ensure this aligns with expected repository sizes.
- Default branch lookup: An extra call to /repos/{owner}/{repo} is made to determine default branch; consider caching if frequently accessed.
- Sorting: In-memory sort with default-first strategy is efficient for typical branch counts.
- Network resilience: Errors are mapped to 503 for connectivity issues and 500 for other failures; clients should handle retries gracefully.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing owner or repo: Ensure both fields are provided in the request body.
- Missing token: Provide a valid GitHub token; otherwise, expect 400 or 401.
- Repository not found: Verify owner/repo spelling and access permissions; expect 404.
- Invalid token: Use a token with read access to the repository; expect 401.
- Network or GitHub API errors: Check connectivity and rate limits; expect 503 or 500 with descriptive messages.

Client-side tips:
- Show retry option on error state in BranchSelector.
- Display default branch and protected indicators clearly.
- Validate inputs before calling the API to avoid unnecessary requests.

**Section sources**
- [api.github-branches.ts:33-67](file://app/routes/api.github-branches.ts#L33-L67)
- [api.github-branches.ts:78-104](file://app/routes/api.github-branches.ts#L78-L104)
- [api.github-branches.ts:134-161](file://app/routes/api.github-branches.ts#L134-L161)
- [BranchSelector.tsx:84-101](file://app/components/ui/BranchSelector.tsx#L84-L101)

## Conclusion
The get_branches action provides a robust, normalized interface for fetching GitHub repository branches with commit SHAs, URLs, and protection flags. It integrates seamlessly with the BranchSelector UI and repository selection workflows, offering clear error handling and consistent data shapes. For advanced usage, the service layer offers direct access to GitHub’s branches endpoint.

[No sources needed since this section summarizes without analyzing specific files]