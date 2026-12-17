# GitHub & GitLab Integration

<cite>
**Referenced Files in This Document**
- [ci.yaml](file://.github/workflows/ci.yaml)
- [docker.yaml](file://.github/workflows/docker.yaml)
- [preview.yaml](file://.github/workflows/preview.yaml)
- [GitHubTab.tsx](file://app/components/@settings/tabs/github/GitHubTab.tsx)
- [useGitHubConnection.ts](file://app/lib/hooks/useGitHubConnection.ts)
- [githubConnection.ts](file://app/lib/stores/githubConnection.ts)
- [GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [gitlabConnection.ts](file://app/lib/stores/gitlabConnection.ts)
- [gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [repository-push.ts](file://app/lib/services/repository-push.ts)
- [GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [GitLabDeploymentDialog.tsx](file://app/components/deploy/GitLabDeploymentDialog.tsx)
- [DEPLOY.md](file://DEPLOY.md)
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
This document explains how the application integrates with GitHub and GitLab for repository connection, authentication, branch management, and deployment triggers. It covers continuous integration and deployment configuration using GitHub Actions, environment variables and secrets management, and provides guidance on monitoring pipeline status and resolving common issues. The goal is to help you set up secure, reliable workflows for both platforms while leveraging the built-in UI connectors and client-side deployment flows.

## Project Structure
The integration spans three layers:
- GitHub Actions workflows that run CI, Docker publishing, and preview deployments.
- Client-side connectors for GitHub and GitLab (authentication, stats, repository browsing).
- Deployment utilities that build and push artifacts to repositories or trigger platform-specific deployments.

```mermaid
graph TB
subgraph "GitHub Actions"
A["CI/CD (.github/workflows/ci.yaml)"]
B["Docker Publish (.github/workflows/docker.yaml)"]
C["Preview Deployment (.github/workflows/preview.yaml)"]
end
subgraph "Client Connectors"
D["GitHub Tab (UI)"]
E["GitLab Tab (UI)"]
F["GitHub Connection Store"]
G["GitLab Connection Store"]
H["GitLab API Service"]
end
subgraph "Deployment Utilities"
I["GitHub Deploy (client)"]
J["GitLab Deploy (client)"]
K["Repository Push (GitLab)"]
end
A --> |runs tests/lint/build| D
B --> |builds/pushes images| D
C --> |deploys previews| D
D --> F
E --> G
G --> H
I --> F
J --> G
J --> K
```

**Diagram sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)
- [githubConnection.ts:1-228](file://app/lib/stores/githubConnection.ts#L1-L228)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:438-508](file://app/lib/services/gitlabApiService.ts#L438-L508)
- [repository-push.ts:235-249](file://app/lib/services/repository-push.ts#L235-L249)
- [GitHubDeploy.client.tsx:47-87](file://app/components/deploy/GitHubDeploy.client.tsx#L47-L87)
- [GitLabDeploy.client.tsx:47-87](file://app/components/deploy/GitLabDeploy.client.tsx#L47-L87)

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)

## Core Components
- GitHub connector UI and store:
  - Provides connection testing, token handling (classic and fine-grained), user profile display, repository listing, and stats caching.
  - Stores tokens and usernames in secure cookies and persists connection state in localStorage.
- GitLab connector UI and store:
  - Supports personal access tokens, custom GitLab URL, user profile, project listing, and stats.
  - Persists connection details and supports auto-connect via environment variable.
- Repository push utilities:
  - Create or update projects and commit files to GitLab’s main branch with retry logic and conflict resolution.
- Deployment clients:
  - Build artifacts in a web container and prepare them for deployment to GitHub or GitLab repositories.

Key responsibilities:
- Authentication: Validate tokens against provider APIs, handle errors, and persist credentials securely.
- Branch management: Default to main branch when committing; UI exposes branch selection where applicable.
- Deployment triggers: GitHub Actions workflows triggered by push/PR events; client-side builds can be initiated from UI.

**Section sources**
- [githubConnection.ts:1-228](file://app/lib/stores/githubConnection.ts#L1-L228)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:438-508](file://app/lib/services/gitlabApiService.ts#L438-L508)
- [repository-push.ts:235-249](file://app/lib/services/repository-push.ts#L235-L249)
- [GitHubDeploy.client.tsx:47-87](file://app/components/deploy/GitHubDeploy.client.tsx#L47-L87)
- [GitLabDeploy.client.tsx:47-87](file://app/components/deploy/GitLabDeploy.client.tsx#L47-L87)

## Architecture Overview
The system combines serverless CI pipelines with client-side connectors and deployment utilities.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant GH as "GitHub Actions"
participant App as "App UI"
participant GHS as "GitHub API"
participant GLS as "GitLab API"
Dev->>GH : Push/PR triggers workflow
GH->>GH : Run CI jobs (lint/test/build)
GH-->>Dev : Status checks on PR
Dev->>App : Open GitHub/GitLab settings tab
App->>GHS : Test token / fetch user
App->>GLS : Test token / fetch user
App-->>Dev : Show connection status and stats
Dev->>App : Trigger deploy
App->>App : Build artifact (webcontainer)
App->>GLS : Commit files to main branch
App-->>Dev : Success/failure feedback
```

**Diagram sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [githubConnection.ts:1-228](file://app/lib/stores/githubConnection.ts#L1-L228)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:438-508](file://app/lib/services/gitlabApiService.ts#L438-L508)
- [repository-push.ts:235-249](file://app/lib/services/repository-push.ts#L235-L249)
- [GitHubDeploy.client.tsx:47-87](file://app/components/deploy/GitHubDeploy.client.tsx#L47-L87)
- [GitLabDeploy.client.tsx:47-87](file://app/components/deploy/GitLabDeploy.client.tsx#L47-L87)

## Detailed Component Analysis

### GitHub Integration
- Connection setup:
  - Accepts classic or fine-grained tokens, validates via GitHub API, sets secure cookies, and persists connection in localStorage.
  - Supports auto-connect via environment variable and updates token type dynamically.
- Branch management:
  - UI exposes repository browsing and stats; default branch usage is handled by services when committing.
- Deployment triggers:
  - CI runs on push to main and pull requests; includes linting, type checking, tests, and Docker validation.
  - Preview workflow deploys previews on PR events and comments URLs back to PRs.
  - Docker publish workflow builds multi-arch images and pushes to GitHub Container Registry with tags based on branches/tags.

```mermaid
flowchart TD
Start(["Connect to GitHub"]) --> ValidateToken["Validate token via GitHub API"]
ValidateToken --> TokenValid{"Token valid?"}
TokenValid --> |No| ErrorState["Show error and log failure"]
TokenValid --> |Yes| SetCookies["Set secure cookies and localStorage"]
SetCookies --> FetchStats["Fetch user stats"]
FetchStats --> Done(["Connected"])
```

**Diagram sources**
- [useGitHubConnection.ts:100-167](file://app/lib/hooks/useGitHubConnection.ts#L100-L167)
- [githubConnection.ts:72-121](file://app/lib/stores/githubConnection.ts#L72-L121)

**Section sources**
- [githubConnection.ts:1-228](file://app/lib/stores/githubConnection.ts#L1-L228)
- [useGitHubConnection.ts:83-171](file://app/lib/hooks/useGitHubConnection.ts#L83-L171)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)

### GitLab Integration
- Connection setup:
  - Accepts personal access tokens and optional custom GitLab URL; validates via GitLab API; sets secure cookies and persists connection.
  - Auto-connect supported via environment variable.
- Branch management:
  - When pushing files, commits are made to the main branch; conflicts are retried with update actions.
- Deployment triggers:
  - Client-side deployment builds artifacts and commits files to GitLab repositories.

```mermaid
flowchart TD
Start(["Connect to GitLab"]) --> ValidateToken["Validate token via GitLab API"]
ValidateToken --> TokenValid{"Token valid?"}
TokenValid --> |No| ErrorState["Show error and log failure"]
TokenValid --> |Yes| SetCookies["Set secure cookies and localStorage"]
SetCookies --> FetchStats["Fetch user and projects"]
FetchStats --> Done(["Connected"])
```

**Diagram sources**
- [gitlabConnection.ts:64-115](file://app/lib/stores/gitlabConnection.ts#L64-L115)
- [gitlabApiService.ts:132-161](file://app/lib/services/gitlabApiService.ts#L132-L161)

**Section sources**
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:132-161](file://app/lib/services/gitlabApiService.ts#L132-L161)
- [gitlabApiService.ts:438-508](file://app/lib/services/gitlabApiService.ts#L438-L508)
- [repository-push.ts:235-249](file://app/lib/services/repository-push.ts#L235-L249)
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)

### Continuous Deployment Configuration
- GitHub Actions:
  - CI job runs on push to main and pull requests; includes typecheck, lint, tests, and Docker validation.
  - Preview workflow deploys previews on PR lifecycle events and posts comments with URLs.
  - Docker publish workflow builds multi-arch images and pushes to ghcr.io with tags derived from branches and tags.
- Environment variables and secrets:
  - Preview deployment uses Cloudflare secrets; if not configured, the workflow passes and logs instructions.
  - Docker publish uses GITHUB_TOKEN for registry login and metadata tagging.

```mermaid
sequenceDiagram
participant PR as "Pull Request"
participant GH as "GitHub Actions"
participant CF as "Cloudflare Workers"
participant Comment as "PR Comments"
PR->>GH : opened/synchronize/reopened/closed
GH->>GH : Check secrets configured
alt Secrets configured
GH->>CF : Deploy preview
CF-->>GH : Deployment URL
GH->>Comment : Post/update comment with URL
else Secrets not configured
GH->>Comment : Post notice about missing secrets
end
```

**Diagram sources**
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)

### Webhook Setup and Triggers
- GitHub:
  - Workflows are triggered by push and pull_request events; concurrency groups cancel in-progress runs per branch/PR.
- GitLab:
  - Client-side deployment commits to main branch; no explicit webhook configuration is required in this codebase.

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)

### Environment Variables and Secrets Management
- GitHub:
  - Preview workflow reads Cloudflare secrets; if absent, it skips deployment and informs maintainers.
  - Docker publish uses GITHUB_TOKEN for registry authentication.
- GitLab:
  - Auto-connect via environment variable; stores token in secure cookies and localStorage.

Best practices:
- Use minimal scopes for tokens (e.g., read_repository for GitLab; appropriate scopes for GitHub).
- Avoid committing secrets; rely on repository secrets and environment variables.
- Rotate tokens regularly and monitor for expiration.

**Section sources**
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)

### Monitoring Pipeline Status
- GitHub Actions:
  - CI and preview workflows provide status checks and comments on PRs.
  - Docker publish workflow validates manifests after pushing images.
- GitLab:
  - Client-side deployment logs success/failure and persists repository info for follow-up.

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [GitLabDeploymentDialog.tsx:183-217](file://app/components/deploy/GitLabDeploymentDialog.tsx#L183-L217)

## Dependency Analysis
- GitHub connector depends on:
  - Secure cookie utilities for credential storage.
  - GitHub API service for user and stats retrieval.
  - Logging store for audit trails.
- GitLab connector depends on:
  - GitLab API service for user, projects, events, groups, snippets.
  - Stats calculation utilities.
  - Logging store for audit trails.
- Deployment utilities depend on:
  - Web container for building artifacts.
  - GitLab API service for committing files and handling conflicts.

```mermaid
classDiagram
class GitHubConnectionStore {
+connect(token, tokenType)
+disconnect()
+fetchStats()
+updateTokenType(tokenType)
+clearCache()
}
class GitLabConnectionStore {
+connect(token, gitlabUrl)
+disconnect()
+fetchStats(forceRefresh)
+autoConnect()
+setGitLabUrl(url)
+setToken(token)
}
class GitLabApiService {
+getUser()
+getProjects()
+commitFiles(projectId, request)
+updateProjectWithFiles(projectId, files)
}
class RepositoryPush {
+pushToGitLab(files, target, branchName)
}
GitHubConnectionStore --> GitLabApiService : "not used directly"
GitLabConnectionStore --> GitLabApiService : "uses"
RepositoryPush --> GitLabApiService : "uses"
```

**Diagram sources**
- [githubConnection.ts:1-228](file://app/lib/stores/githubConnection.ts#L1-L228)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:438-508](file://app/lib/services/gitlabApiService.ts#L438-L508)
- [repository-push.ts:235-249](file://app/lib/services/repository-push.ts#L235-L249)

**Section sources**
- [githubConnection.ts:1-228](file://app/lib/stores/githubConnection.ts#L1-L228)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:438-508](file://app/lib/services/gitlabApiService.ts#L438-L508)
- [repository-push.ts:235-249](file://app/lib/services/repository-push.ts#L235-L249)

## Performance Considerations
- Concurrency control in GitHub Actions prevents overlapping runs on the same branch/PR.
- Caching for TypeScript compilation and ESLint reduces CI time.
- Stats fetching is backgrounded and cached; rate limit headers are displayed in UI.
- Retry logic in repository push handles transient failures and conflicts.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Authentication failures:
  - GitHub: Invalid/expired tokens result in 401; the store disconnects automatically and prompts reconnection.
  - GitLab: 401/403/404/429 responses include detailed messages indicating invalid tokens, insufficient permissions, wrong URL, or rate limits.
- Permission problems:
  - Ensure tokens have required scopes (e.g., api, read_repository for GitLab; appropriate scopes for GitHub).
- Deployment failures:
  - Build failures return exit codes; UI shows formatted output and logs errors.
  - For GitLab, conflicts are retried with update actions; if persistent, verify file paths and permissions.

Operational tips:
- Verify environment variables and secrets are correctly set in GitHub repository settings.
- Monitor workflow logs and PR comments for deployment status.
- Use local development scripts to validate Docker and production stack before deploying.

**Section sources**
- [githubConnection.ts:182-197](file://app/lib/stores/githubConnection.ts#L182-L197)
- [gitlabApiService.ts:132-161](file://app/lib/services/gitlabApiService.ts#L132-L161)
- [GitLabDeploymentDialog.tsx:183-217](file://app/components/deploy/GitLabDeploymentDialog.tsx#L183-L217)
- [DEPLOY.md:68-107](file://DEPLOY.md#L68-L107)

## Conclusion
The application provides robust integrations for GitHub and GitLab, covering authentication, repository management, and deployment workflows. GitHub Actions enable automated CI, preview deployments, and Docker publishing, while client-side connectors streamline user interactions and secure credential handling. By following best practices for secrets management, permission scoping, and monitoring, teams can achieve reliable and secure continuous delivery across both platforms.

[No sources needed since this section summarizes without analyzing specific files]