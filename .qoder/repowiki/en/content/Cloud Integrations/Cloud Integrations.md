# Cloud Integrations

<cite>
**Referenced Files in This Document**
- [ConnectorsTab.tsx](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx)
- [GitHubTab.tsx](file://app/components/@settings/tabs/github/GitHubTab.tsx)
- [GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [SupabaseTab.tsx](file://app/components/@settings/tabs/supabase/SupabaseTab.tsx)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [NetlifyTab.tsx](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx)
- [GitHubAuthDialog.tsx](file://app/components/@settings/tabs/github/components/GitHubAuthDialog.tsx)
- [useGitLabConnection.ts](file://app/lib/hooks/useGitLabConnection.ts)
- [gitlabConnection.ts](file://app/lib/stores/gitlabConnection.ts)
- [githubConnection.ts](file://app/lib/stores/githubConnection.ts)
- [supabase.ts](file://app/lib/stores/supabase.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.netlify-deploy.ts](file://app/routes/api.netlify-deploy.ts)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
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
This document explains the cloud integrations for GitHub, GitLab, Supabase, Vercel, and Netlify. It covers connector activation, credential storage, repository management, database connections, deployment flows, service-specific configurations, rate limiting visibility, error handling, setup guides, troubleshooting, and best practices for secure credential management.

## Project Structure
The integrations are organized as per-service tabs under settings, with shared connector activation logic and dedicated stores/hooks for each provider. Deployment routes live under app/routes and client-side deploy hooks live under app/components/deploy.

```mermaid
graph TB
subgraph "Settings UI"
CT["ConnectorsTab.tsx"]
GH["GitHubTab.tsx"]
GL["GitLabTab.tsx"]
SB["SupabaseTab.tsx"]
VC["VercelTab.tsx"]
NL["NetlifyTab.tsx"]
end
subgraph "Stores & Hooks"
GHS["githubConnection.ts"]
GLS["gitlabConnection.ts"]
SBC["supabase.ts"]
UGL["useGitLabConnection.ts"]
end
subgraph "Server Routes"
AVD["api.vercel-deploy.ts"]
AND["api.netlify-deploy.ts"]
end
subgraph "Client Deploy"
VDC["VercelDeploy.client.tsx"]
NLC["NetlifyDeploy.client.tsx"]
end
CT --> GH
CT --> GL
CT --> SB
CT --> VC
CT --> NL
GH --> GHS
GL --> GLS
GL --> UGL
SB --> SBC
VC --> AVD
NL --> AND
VDC --> AVD
NLC --> AND
```

**Diagram sources**
- [ConnectorsTab.tsx:1-443](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx#L1-L443)
- [GitHubTab.tsx:1-323](file://app/components/@settings/tabs/github/GitHubTab.tsx#L1-L323)
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)
- [SupabaseTab.tsx:1-800](file://app/components/@settings/tabs/supabase/SupabaseTab.tsx#L1-L800)
- [VercelTab.tsx:1-800](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L1-L800)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [githubConnection.ts:91-133](file://app/lib/stores/githubConnection.ts#L91-L133)
- [gitlabConnection.ts:85-307](file://app/lib/stores/gitlabConnection.ts#L85-L307)
- [supabase.ts:1-144](file://app/lib/stores/supabase.ts#L1-L144)
- [api.vercel-deploy.ts:215-499](file://app/routes/api.vercel-deploy.ts#L215-L499)
- [api.netlify-deploy.ts:1-174](file://app/routes/api.netlify-deploy.ts#L1-L174)
- [VercelDeploy.client.tsx:1-239](file://app/components/deploy/VercelDeploy.client.tsx#L1-L239)
- [NetlifyDeploy.client.tsx:126-251](file://app/components/deploy/NetlifyDeploy.client.tsx#L126-L251)

**Section sources**
- [ConnectorsTab.tsx:1-443](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx#L1-L443)

## Core Components
- Connector Activation System: Centralized toggle to enable/disable connectors and prompt for API keys when required.
- Per-Service Tabs: Dedicated UIs for GitHub, GitLab, Supabase, Vercel, and Netlify with connection testing, stats, and actions.
- Stores and Hooks: Provider-specific state management and connection helpers.
- Server Routes: Backend endpoints for deployments (Vercel, Netlify).
- Client Deploy Hooks: Orchestrate build artifact collection and call server routes.

Key responsibilities:
- ConnectorsTab orchestrates activation and category filtering.
- GitHub/GitLab tabs manage tokens, test connections, show stats, and list repositories/projects.
- Supabase tab manages access tokens, project selection, and dashboard links.
- Vercel/Netlify tabs manage tokens, projects/sites, and provide deploy actions via server routes.

**Section sources**
- [ConnectorsTab.tsx:135-227](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx#L135-L227)
- [GitHubTab.tsx:37-161](file://app/components/@settings/tabs/github/GitHubTab.tsx#L37-L161)
- [GitLabTab.tsx:29-141](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L29-L141)
- [SupabaseTab.tsx:59-237](file://app/components/@settings/tabs/supabase/SupabaseTab.tsx#L59-L237)
- [VercelTab.tsx:44-224](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L44-L224)
- [NetlifyTab.tsx:43-519](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L43-L519)

## Architecture Overview
The integration architecture follows a layered approach:
- UI Layer: Settings tabs and dialogs for user interactions.
- State Layer: Nanostores for connection state and persistence.
- API Layer: Server routes for sensitive operations (deployments).
- External Services: GitHub, GitLab, Supabase, Vercel, Netlify APIs.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "Settings Tab"
participant Store as "Provider Store/Hook"
participant Route as "Server Route"
participant Service as "External API"
User->>UI : Toggle connector / Enter token
UI->>Store : Update connection state
Store->>Service : Validate token / Fetch stats
Service-->>Store : Response (user/stats/rate limits)
Store-->>UI : Persisted state + errors
UI->>Route : Deploy request (files, chatId, token)
Route->>Service : Create deployment / Poll status
Service-->>Route : Deployment result
Route-->>UI : Success or error payload
```

**Diagram sources**
- [ConnectorsTab.tsx:159-209](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx#L159-L209)
- [gitlabConnection.ts:85-115](file://app/lib/stores/gitlabConnection.ts#L85-L115)
- [api.vercel-deploy.ts:248-499](file://app/routes/api.vercel-deploy.ts#L248-L499)
- [api.netlify-deploy.ts:29-174](file://app/routes/api.netlify-deploy.ts#L29-L174)

## Detailed Component Analysis

### Connector Activation System
- Activation flow: Toggling a connector triggers activation; if credentials are required, a dialog prompts for an API key. On success, the connector is enabled and configured.
- Credential storage: Tokens are stored securely per provider (cookies/localStorage) and persisted across sessions.
- Platform gating: Some connectors can be disabled by platform configuration.

```mermaid
flowchart TD
Start(["Toggle Connector"]) --> CheckEnabled{"Connector Enabled?"}
CheckEnabled --> |No| PromptKey["Prompt for API Key"]
CheckEnabled --> |Yes| Activate["Call activateConnector()"]
PromptKey --> SubmitKey["Submit Key"]
SubmitKey --> Validate{"Validation OK?"}
Validate --> |Yes| Enable["Set connector enabled"]
Validate --> |No| ShowError["Show error message"]
Activate --> Enable
Enable --> End(["Ready to configure"])
ShowError --> End
```

**Diagram sources**
- [ConnectorsTab.tsx:159-209](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx#L159-L209)

**Section sources**
- [ConnectorsTab.tsx:135-227](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx#L135-L227)

### GitHub Integration
- Authentication: Supports classic and fine-grained tokens via a dialog; connects using a hook that persists credentials and sets cookies for git operations.
- Repository Management: Lists repositories, shows stats, and exposes permissions for reading account and repositories.
- Rate Limiting: Displays remaining API quota from connection metadata.
- Error Handling: Connection tests and stats loading errors are surfaced with retry options.

```mermaid
classDiagram
class GitHubTab {
+connection
+isConnected
+testConnection()
+stats
}
class GitHubConnectionStore {
+connect(token, type)
+disconnect()
+setSecureCookies()
}
GitHubTab --> GitHubConnectionStore : "uses"
```

**Diagram sources**
- [GitHubTab.tsx:37-161](file://app/components/@settings/tabs/github/GitHubTab.tsx#L37-L161)
- [githubConnection.ts:91-133](file://app/lib/stores/githubConnection.ts#L91-L133)

Setup guide:
- Open GitHub tab, enter token type and value, connect, then test connection.
- Use repository listing and stats once connected.

Best practices:
- Prefer fine-grained tokens with minimal scopes.
- Keep tokens out of logs; use secure cookies where applicable.

Limitations:
- API rate limits apply; monitor remaining quota.

Webhooks and real-time sync:
- Not implemented in this UI; rely on polling and stats refresh.

**Section sources**
- [GitHubTab.tsx:37-161](file://app/components/@settings/tabs/github/GitHubTab.tsx#L37-L161)
- [GitHubAuthDialog.tsx:1-38](file://app/components/@settings/tabs/github/components/GitHubAuthDialog.tsx#L1-L38)
- [githubConnection.ts:91-133](file://app/lib/stores/githubConnection.ts#L91-L133)

### GitLab Integration
- Authentication: Personal access token with optional self-hosted URL; connection persisted to localStorage and tested on load.
- Repository Management: Lists projects, shows stats, and supports refreshing data.
- Error Handling: Connection tests and stats refresh errors are handled with user feedback.

```mermaid
sequenceDiagram
participant UI as "GitLabTab"
participant Hook as "useGitLabConnection"
participant Store as "gitlabConnectionStore"
participant API as "GitLab API"
UI->>Hook : connect(token, url)
Hook->>Store : persist token/url
Store->>API : getUser()
API-->>Store : user info
Store-->>Hook : connection updated
Hook-->>UI : isConnected = true
```

**Diagram sources**
- [GitLabTab.tsx:29-141](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L29-L141)
- [useGitLabConnection.ts:27-83](file://app/lib/hooks/useGitLabConnection.ts#L27-L83)
- [gitlabConnection.ts:85-115](file://app/lib/stores/gitlabConnection.ts#L85-L115)

Setup guide:
- Enter token and optional GitLab URL, connect, then test connection.
- View projects and stats; refresh as needed.

Best practices:
- Use scoped personal access tokens.
- Validate URL for self-hosted instances.

Limitations:
- API quotas may restrict frequent requests.

Webhooks and real-time sync:
- Not implemented; use manual refresh.

**Section sources**
- [GitLabTab.tsx:29-141](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L29-L141)
- [useGitLabConnection.ts:27-83](file://app/lib/hooks/useGitLabConnection.ts#L27-L83)
- [gitlabConnection.ts:85-115](file://app/lib/stores/gitlabConnection.ts#L85-L115)

### Supabase Integration
- Authentication: Access token input; environment variable auto-connect supported.
- Database Connections: Project selection, API keys retrieval, and dashboard links for DB, Auth, Storage, Functions, Logs, Realtime, Edge Functions.
- Error Handling: Connection tests and API key fetches surface errors and toast notifications.

```mermaid
flowchart TD
A["Enter Token"] --> B["Fetch Stats"]
B --> C{"Stats OK?"}
C --> |Yes| D["Select Project"]
D --> E["Fetch API Keys"]
E --> F["Open Dashboard Links"]
C --> |No| G["Show Error"]
```

**Diagram sources**
- [SupabaseTab.tsx:59-237](file://app/components/@settings/tabs/supabase/SupabaseTab.tsx#L59-L237)
- [supabase.ts:1-144](file://app/lib/stores/supabase.ts#L1-L144)

Setup guide:
- Provide access token or set environment variable.
- Test connection, select project, fetch API keys, and open relevant dashboards.

Best practices:
- Use least-privilege tokens.
- Avoid logging tokens; use masked inputs.

Limitations:
- Free accounts may have restricted features.

Webhooks and real-time sync:
- Not implemented; use dashboard realtime settings.

**Section sources**
- [SupabaseTab.tsx:59-237](file://app/components/@settings/tabs/supabase/SupabaseTab.tsx#L59-L237)
- [supabase.ts:1-144](file://app/lib/stores/supabase.ts#L1-L144)

### Vercel Integration
- Authentication: Personal access token; validates against user endpoint and sets secure cookie for server-side access.
- Deployment: Client collects build artifacts and calls server route to create deployment and poll status.
- Error Handling: Invalid tokens and deployment failures are reported with user-friendly messages.

```mermaid
sequenceDiagram
participant UI as "VercelTab"
participant Client as "VercelDeploy.client"
participant Route as "api.vercel-deploy"
participant Vercel as "Vercel API"
UI->>Client : Trigger deploy
Client->>Route : POST files/chatId/token
Route->>Vercel : Create deployment
Vercel-->>Route : Deployment ID
Route->>Vercel : Poll status
Vercel-->>Route : READY/ERROR
Route-->>Client : Result
Client-->>UI : Success/Error
```

**Diagram sources**
- [VercelTab.tsx:226-284](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L226-L284)
- [VercelDeploy.client.tsx:17-239](file://app/components/deploy/VercelDeploy.client.tsx#L17-L239)
- [api.vercel-deploy.ts:248-499](file://app/routes/api.vercel-deploy.ts#L248-L499)

Setup guide:
- Enter token, validate, and optionally set environment variable for auto-connect.
- Use deploy button to publish artifacts; monitor status.

Best practices:
- Restrict token scopes to deployments.
- Handle timeouts and retries gracefully.

Limitations:
- Deployment timeouts and API rate limits apply.

Webhooks and real-time sync:
- Not implemented; polling used for status.

**Section sources**
- [VercelTab.tsx:226-284](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L226-L284)
- [VercelDeploy.client.tsx:17-239](file://app/components/deploy/VercelDeploy.client.tsx#L17-L239)
- [api.vercel-deploy.ts:248-499](file://app/routes/api.vercel-deploy.ts#L248-L499)

### Netlify Integration
- Authentication: Personal access token; validates against user endpoint.
- Site Management: Lists sites, deploys, builds; provides actions like cache clear, env management, trigger build, functions view, analytics, delete site.
- Deployment: Client collects build files and calls server route to create deployment and poll status.

```mermaid
sequenceDiagram
participant UI as "NetlifyTab"
participant Client as "NetlifyDeploy.client"
participant Route as "api.netlify-deploy"
participant Netlify as "Netlify API"
UI->>Client : Trigger deploy
Client->>Route : POST files/chatId/siteId/token
Route->>Netlify : Create site/deploy
Netlify-->>Route : Deploy ID
Route->>Netlify : Poll status
Netlify-->>Route : ready/uploaded
Route-->>Client : Result
Client-->>UI : Success/Error
```

**Diagram sources**
- [NetlifyTab.tsx:468-519](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L468-L519)
- [NetlifyDeploy.client.tsx:126-251](file://app/components/deploy/NetlifyDeploy.client.tsx#L126-L251)
- [api.netlify-deploy.ts:29-174](file://app/routes/api.netlify-deploy.ts#L29-L174)

Setup guide:
- Enter token, validate, and manage sites.
- Use deploy action to publish; monitor status.

Best practices:
- Use scoped tokens and handle free account limitations.
- Batch API calls to avoid rate limits.

Limitations:
- Free accounts may lack certain endpoints (cache purge, analytics).

Webhooks and real-time sync:
- Not implemented; polling used for status.

**Section sources**
- [NetlifyTab.tsx:468-519](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L468-L519)
- [NetlifyDeploy.client.tsx:126-251](file://app/components/deploy/NetlifyDeploy.client.tsx#L126-L251)
- [api.netlify-deploy.ts:29-174](file://app/routes/api.netlify-deploy.ts#L29-L174)

## Dependency Analysis
- UI components depend on stores/hooks for state and actions.
- Server routes depend on external APIs and enforce connector enablement checks.
- Client deploy hooks orchestrate file collection and call server routes.

```mermaid
graph LR
GHU["GitHubTab"] --> GHS["githubConnection"]
GLU["GitLabTab"] --> GLH["useGitLabConnection"]
GLU --> GLS["gitlabConnection"]
SBU["SupabaseTab"] --> SBC["supabase store"]
VCU["VercelTab"] --> AVR["api.vercel-deploy"]
NLU["NetlifyTab"] --> ANR["api.netlify-deploy"]
VCD["VercelDeploy.client"] --> AVR
NLD["NetlifyDeploy.client"] --> ANR
```

**Diagram sources**
- [GitHubTab.tsx:37-161](file://app/components/@settings/tabs/github/GitHubTab.tsx#L37-L161)
- [GitLabTab.tsx:29-141](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L29-L141)
- [useGitLabConnection.ts:27-83](file://app/lib/hooks/useGitLabConnection.ts#L27-L83)
- [gitlabConnection.ts:85-115](file://app/lib/stores/gitlabConnection.ts#L85-L115)
- [SupabaseTab.tsx:59-237](file://app/components/@settings/tabs/supabase/SupabaseTab.tsx#L59-L237)
- [VercelTab.tsx:226-284](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L226-L284)
- [NetlifyTab.tsx:468-519](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L468-L519)
- [api.vercel-deploy.ts:248-499](file://app/routes/api.vercel-deploy.ts#L248-L499)
- [api.netlify-deploy.ts:29-174](file://app/routes/api.netlify-deploy.ts#L29-L174)
- [VercelDeploy.client.tsx:17-239](file://app/components/deploy/VercelDeploy.client.tsx#L17-L239)
- [NetlifyDeploy.client.tsx:126-251](file://app/components/deploy/NetlifyDeploy.client.tsx#L126-L251)

**Section sources**
- [ConnectorsTab.tsx:135-227](file://app/components/@settings/tabs/connectors/ConnectorsTab.tsx#L135-L227)

## Performance Considerations
- Use batching and pagination for large lists (e.g., Netlify sites/deploys).
- Cache stats where possible (e.g., GitHub stats cache timeout).
- Implement retry/backoff for transient network errors.
- Monitor API rate limits and throttle requests accordingly.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid token: Ensure correct token type and scopes; re-enter token and test connection.
- API rate limits: Reduce request frequency; check remaining quota indicators.
- Deployment timeouts: Increase retry limits or optimize build artifacts; verify framework configuration.
- Free account limitations: Some endpoints may be unavailable; fallback to alternative actions or upgrade plan.

**Section sources**
- [api.vercel-deploy.ts:427-499](file://app/routes/api.vercel-deploy.ts#L427-L499)
- [api.netlify-deploy.ts:133-174](file://app/routes/api.netlify-deploy.ts#L133-L174)
- [GitHubTab.tsx:180-191](file://app/components/@settings/tabs/github/GitHubTab.tsx#L180-L191)

## Conclusion
The cloud integrations provide a cohesive experience for connecting, managing, and deploying across GitHub, GitLab, Supabase, Vercel, and Netlify. The connector activation system centralizes control, while per-service tabs offer tailored workflows. Secure credential handling, robust error handling, and performance-aware patterns ensure reliable operation. Follow the setup guides and best practices to maintain security and efficiency.

[No sources needed since this section summarizes without analyzing specific files]