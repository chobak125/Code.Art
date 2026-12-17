# Connection Setup & Authentication

<cite>
**Referenced Files in This Document**
- [GitLabTab.tsx](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx)
- [GitLabConnection.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx)
- [GitLabAuthDialog.tsx](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx)
- [useGitLabConnection.ts](file://app/lib/hooks/useGitLabConnection.ts)
- [gitlabConnection.ts](file://app/lib/stores/gitlabConnection.ts)
- [gitlabApiService.ts](file://app/lib/services/gitlabApiService.ts)
- [GitLab.ts](file://app/types/GitLab.ts)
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
This document explains how to set up and authenticate a GitLab connection in the application, covering both GitLab.com and self-hosted instances. It details personal access token creation, the authentication dialog interface, connection testing, error handling, permission scopes, token management, and security best practices for storing credentials. The implementation uses a Personal Access Token (PAT) flow; OAuth is not implemented in this codebase.

## Project Structure
The GitLab integration spans UI components, hooks, stores, and an API service layer:
- UI components render the connection form, auth dialog, and tab layout
- Hooks manage state and orchestrate connect/disconnect flows
- Stores persist connection state and coordinate with secure cookies and localStorage
- API service handles HTTP requests, retries, caching, and error mapping

```mermaid
graph TB
subgraph "UI"
A["GitLabTab.tsx"]
B["GitLabConnection.tsx"]
C["GitLabAuthDialog.tsx"]
end
subgraph "Hooks & State"
D["useGitLabConnection.ts"]
E["gitlabConnection.ts"]
end
subgraph "API Layer"
F["gitlabApiService.ts"]
end
subgraph "Types"
G["GitLab.ts"]
end
A --> B
A --> D
C --> D
D --> E
E --> F
F --> G
```

**Diagram sources**
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)
- [GitLabConnection.tsx:1-266](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L1-L266)
- [GitLabAuthDialog.tsx:1-191](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L1-L191)
- [useGitLabConnection.ts:1-265](file://app/lib/hooks/useGitLabConnection.ts#L1-L265)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)

**Section sources**
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)
- [GitLabConnection.tsx:1-266](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L1-L266)
- [GitLabAuthDialog.tsx:1-191](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L1-L191)
- [useGitLabConnection.ts:1-265](file://app/lib/hooks/useGitLabConnection.ts#L1-L265)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)

## Core Components
- GitLabTab: Orchestrates the settings page, shows connection status, stats, repositories, and exposes test connection actions.
- GitLabConnection: Renders the connection form, supports entering GitLab URL and PAT, and triggers connect/disconnect flows.
- GitLabAuthDialog: Modal form for connecting with GitLab URL and PAT, including links to create tokens and required scopes.
- useGitLabConnection: React hook that loads saved connections, connects/disconnects, tests connectivity, and refreshes stats.
- gitlabConnection store: Manages persisted connection state, secure cookies, and auto-connect via environment variables.
- gitlabApiService: Encapsulates GitLab REST calls, retry logic, caching, and detailed error messages.

Key responsibilities:
- UI collects user inputs (URL, PAT), displays errors, and provides feedback.
- Hook coordinates store methods and updates UI state.
- Store persists credentials securely where possible and validates by calling the API.
- Service performs authenticated requests to /api/v4 endpoints and maps errors.

**Section sources**
- [GitLabTab.tsx:29-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L29-L348)
- [GitLabConnection.tsx:20-266](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L20-L266)
- [GitLabAuthDialog.tsx:13-191](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L13-L191)
- [useGitLabConnection.ts:27-265](file://app/lib/hooks/useGitLabConnection.ts#L27-L265)
- [gitlabConnection.ts:63-308](file://app/lib/stores/gitlabConnection.ts#L63-L308)
- [gitlabApiService.ts:96-509](file://app/lib/services/gitlabApiService.ts#L96-L509)

## Architecture Overview
The authentication flow uses a Personal Access Token (PAT). There is no OAuth client-side flow in this codebase.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "GitLabConnection.tsx"
participant Hook as "useGitLabConnection.ts"
participant Store as "gitlabConnection.ts"
participant API as "gitlabApiService.ts"
participant GL as "GitLab API"
User->>UI : Enter GitLab URL + PAT
UI->>Hook : connect(token, gitlabUrl)
Hook->>Store : connect(token, gitlabUrl)
Store->>API : getUser()
API->>GL : GET /api/v4/user (PRIVATE-TOKEN)
GL-->>API : User + rate limit headers
API-->>Store : User object
Store->>Store : Set cookies + localStorage
Store-->>Hook : { success }
Hook->>Store : fetchStats() (optional)
Store->>API : getProjects/getEvents/getGroups/getSnippets
API-->>Store : Stats data
Store-->>Hook : { success, stats }
Hook-->>UI : Update UI, show success
```

**Diagram sources**
- [GitLabConnection.tsx:32-56](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L32-L56)
- [useGitLabConnection.ts:123-176](file://app/lib/hooks/useGitLabConnection.ts#L123-L176)
- [gitlabConnection.ts:64-115](file://app/lib/stores/gitlabConnection.ts#L64-L115)
- [gitlabApiService.ts:129-177](file://app/lib/services/gitlabApiService.ts#L129-L177)

## Detailed Component Analysis

### GitLab Tab
- Displays loading, error, and connected states
- Provides “Test Connection” button and shows results
- Shows user profile, stats, and repository list when connected
- Integrates permissions UI for read_projects action

```mermaid
flowchart TD
Start(["Open GitLab Tab"]) --> Load["Load saved connection"]
Load --> Connected{"Connected?"}
Connected -- No --> ShowForm["Show GitLabConnection form"]
Connected -- Yes --> ShowDashboard["Show profile, stats, repos"]
ShowForm --> Test["User clicks Test Connection"]
Test --> CallTest["Call testConnection()"]
CallTest --> Result{"Response OK?"}
Result -- Yes --> Success["Show success message"]
Result -- No --> Error["Show error message"]
```

**Diagram sources**
- [GitLabTab.tsx:36-78](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L36-L78)
- [GitLabTab.tsx:113-141](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L113-L141)
- [GitLabTab.tsx:188-230](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L188-L230)

**Section sources**
- [GitLabTab.tsx:29-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L29-L348)

### GitLab Connection Form
- Accepts GitLab instance URL and PAT
- Links to create PAT on the selected GitLab instance
- Connects via hook/store, clears token on success
- Offers disconnect and open dashboard actions

```mermaid
flowchart TD
Input["Enter URL + PAT"] --> Validate{"Token present?"}
Validate -- No --> Warn["Warn/return"]
Validate -- Yes --> Submit["Submit"]
Submit --> Connect["Hook.connect(token, url)"]
Connect --> StoreConnect["Store.connect() -> API.getUser()"]
StoreConnect --> Persist["Set cookies + localStorage"]
Persist --> Success["Clear input, show success"]
```

**Diagram sources**
- [GitLabConnection.tsx:32-56](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L32-L56)
- [useGitLabConnection.ts:123-176](file://app/lib/hooks/useGitLabConnection.ts#L123-L176)
- [gitlabConnection.ts:64-115](file://app/lib/stores/gitlabConnection.ts#L64-L115)

**Section sources**
- [GitLabConnection.tsx:20-266](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L20-L266)

### GitLab Auth Dialog
- Modal form with fields for GitLab URL and PAT
- Includes link to create PAT and lists required scopes
- Calls connect and shows toast feedback

```mermaid
sequenceDiagram
participant User as "User"
participant Dialog as "GitLabAuthDialog.tsx"
participant Hook as "useGitLabConnection.ts"
participant Store as "gitlabConnection.ts"
participant API as "gitlabApiService.ts"
User->>Dialog : Open dialog, enter URL + PAT
Dialog->>Hook : connect(token, gitlabUrl)
Hook->>Store : connect(token, gitlabUrl)
Store->>API : getUser()
API-->>Store : User
Store-->>Hook : success
Hook-->>Dialog : success toast, close dialog
```

**Diagram sources**
- [GitLabAuthDialog.tsx:18-35](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L18-L35)
- [useGitLabConnection.ts:123-176](file://app/lib/hooks/useGitLabConnection.ts#L123-L176)
- [gitlabConnection.ts:64-115](file://app/lib/stores/gitlabConnection.ts#L64-L115)
- [gitlabApiService.ts:129-177](file://app/lib/services/gitlabApiService.ts#L129-L177)

**Section sources**
- [GitLabAuthDialog.tsx:13-191](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L13-L191)

### Hook: useGitLabConnection
- Loads saved connection from localStorage on mount
- Validates and refreshes connection data
- Connects via store, optionally fetches stats
- Disconnects by clearing storage and cookies
- Tests connection by calling /api/v4/user

```mermaid
flowchart TD
Mount["Mount hook"] --> LoadSaved["Load saved connection"]
LoadSaved --> Valid{"Has token?"}
Valid -- No --> Idle["Idle"]
Valid -- Yes --> Refresh["Refresh connection data"]
Refresh --> Ready["Ready"]
Ready --> Connect["User calls connect()"]
Connect --> Store["Store.connect()"]
Store --> OptionalStats["Optional fetchStats()"]
OptionalStats --> Done["Done"]
```

**Diagram sources**
- [useGitLabConnection.ts:42-83](file://app/lib/hooks/useGitLabConnection.ts#L42-L83)
- [useGitLabConnection.ts:123-176](file://app/lib/hooks/useGitLabConnection.ts#L123-L176)
- [useGitLabConnection.ts:213-233](file://app/lib/hooks/useGitLabConnection.ts#L213-L233)

**Section sources**
- [useGitLabConnection.ts:1-265](file://app/lib/hooks/useGitLabConnection.ts#L1-L265)

### Store: gitlabConnection
- Initializes from localStorage and environment variable VITE_GITLAB_ACCESS_TOKEN
- connect() validates token via API, sets secure cookies and localStorage
- fetchStats() aggregates projects, events, groups, snippets
- disconnect() removes cookies and local storage
- autoConnect() attempts silent connect using env token

```mermaid
classDiagram
class GitLabConnectionStore {
+connect(token, gitlabUrl)
+fetchStats(forceRefresh)
+disconnect()
+loadSavedConnection()
+setGitLabUrl(url)
+setToken(token)
+autoConnect()
}
class GitLabApiService {
+getUser()
+getProjects()
+getEvents()
+getGroups()
+getSnippets()
}
GitLabConnectionStore --> GitLabApiService : "uses"
```

**Diagram sources**
- [gitlabConnection.ts:63-308](file://app/lib/stores/gitlabConnection.ts#L63-L308)
- [gitlabApiService.ts:96-509](file://app/lib/services/gitlabApiService.ts#L96-L509)

**Section sources**
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)

### API Service: gitlabApiService
- Base URL configurable per instance; defaults to https://gitlab.com
- Adds PRIVATE-TOKEN header for PAT authentication
- Implements retry with exponential backoff for 5xx and 429
- Caches project listings for performance
- Maps HTTP status codes to user-friendly error messages

```mermaid
flowchart TD
Request["_request(endpoint)") --> BuildURL["Build URL + headers"]
BuildURL --> Fetch["fetchWithRetry()"]
Fetch --> Status{"Status"}
Status -- 2xx --> Parse["Parse JSON"]
Status -- 4xx/5xx/429 --> Retry{"Retry allowed?"}
Retry -- Yes --> Backoff["Backoff delay"] --> Fetch
Retry -- No --> Throw["Throw error with mapped message"]
Parse --> Return["Return response"]
```

**Diagram sources**
- [gitlabApiService.ts:57-94](file://app/lib/services/gitlabApiService.ts#L57-L94)
- [gitlabApiService.ts:118-127](file://app/lib/services/gitlabApiService.ts#L118-L127)
- [gitlabApiService.ts:129-177](file://app/lib/services/gitlabApiService.ts#L129-L177)

**Section sources**
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)

## Dependency Analysis
- UI depends on the hook for state and actions
- Hook depends on the store for persistence and API orchestration
- Store depends on the API service for network operations
- Types define contracts for responses and connection state

```mermaid
graph LR
UI["GitLabConnection.tsx / GitLabAuthDialog.tsx / GitLabTab.tsx"] --> Hook["useGitLabConnection.ts"]
Hook --> Store["gitlabConnection.ts"]
Store --> API["gitlabApiService.ts"]
API --> Types["GitLab.ts"]
```

**Diagram sources**
- [GitLabConnection.tsx:1-266](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L1-L266)
- [GitLabAuthDialog.tsx:1-191](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L1-L191)
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)
- [useGitLabConnection.ts:1-265](file://app/lib/hooks/useGitLabConnection.ts#L1-L265)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)

**Section sources**
- [GitLabTab.tsx:1-348](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L1-L348)
- [useGitLabConnection.ts:1-265](file://app/lib/hooks/useGitLabConnection.ts#L1-L265)
- [gitlabConnection.ts:1-308](file://app/lib/stores/gitlabConnection.ts#L1-L308)
- [gitlabApiService.ts:1-509](file://app/lib/services/gitlabApiService.ts#L1-L509)
- [GitLab.ts:1-104](file://app/types/GitLab.ts#L1-L104)

## Performance Considerations
- Project listing is cached for 5 minutes to reduce API calls
- Retry with exponential backoff mitigates transient failures and rate limits
- Stats aggregation batches multiple API calls; consider debouncing refresh if needed
- Avoid logging sensitive token content; only log token length/type metadata

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Scenarios and Fixes
- Invalid or expired token
  - Symptom: 401 Unauthorized
  - Action: Re-create PAT with required scopes and re-enter it
  - Source: [gitlabApiService.ts:136-145](file://app/lib/services/gitlabApiService.ts#L136-L145)

- Insufficient permissions
  - Symptom: 403 Forbidden
  - Action: Ensure PAT includes api and read_repository scopes
  - Source: [gitlabApiService.ts:139-141](file://app/lib/services/gitlabApiService.ts#L139-L141)

- Wrong GitLab URL
  - Symptom: 404 Not Found
  - Action: Verify base URL points to your instance’s API root
  - Source: [gitlabApiService.ts:141-143](file://app/lib/services/gitlabApiService.ts#L141-L143)

- Rate limiting
  - Symptom: 429 Too Many Requests
  - Action: Wait and retry; service implements backoff
  - Source: [gitlabApiService.ts:143-145](file://app/lib/services/gitlabApiService.ts#L143-L145)

- Network connectivity issues
  - Symptom: Connection test fails
  - Action: Check DNS, firewall, TLS/SSL configuration for self-hosted instance
  - Source: [useGitLabConnection.ts:213-233](file://app/lib/hooks/useGitLabConnection.ts#L213-L233)

### Step-by-step Guides

#### GitLab.com
1. Create a Personal Access Token
   - Go to your GitLab account settings → Personal Access Tokens
   - Create a token with scopes: api, read_repository
2. Connect in the app
   - Open Settings → GitLab
   - Leave GitLab URL as https://gitlab.com
   - Paste the token and click Connect
3. Test connection
   - Click “Test Connection” to verify
4. Manage permissions
   - Use the permissions panel to enable read_projects

**Section sources**
- [GitLabAuthDialog.tsx:124-139](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L124-L139)
- [GitLabConnection.tsx:145-159](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L145-L159)
- [GitLabTab.tsx:177-186](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L177-L186)

#### Self-hosted GitLab Instance
1. Create a Personal Access Token
   - On your instance, go to User Settings → Personal Access Tokens
   - Create a token with scopes: api, read_repository
2. Configure the app
   - In the connection form, set GitLab URL to your instance (e.g., https://your-gitlab-instance.com)
   - Paste the token and click Connect
3. SSL/TLS considerations
   - Ensure your instance serves valid HTTPS certificates
   - If using internal CA, ensure the client trusts the CA chain
   - For development, avoid disabling certificate validation; instead install proper certs
4. Environment-based auto-connect (optional)
   - Set VITE_GITLAB_ACCESS_TOKEN at build time for automatic connection
   - Optionally set VITE_GITLAB_URL to point to your instance
   - Note: Auto-connect currently targets https://gitlab.com unless explicitly configured elsewhere
   - Sources: [GitLabConnection.tsx:85-103](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L85-L103), [gitlabConnection.ts:8-15](file://app/lib/stores/gitlabConnection.ts#L8-L15), [gitlabConnection.ts:225-286](file://app/lib/stores/gitlabConnection.ts#L225-L286)

**Section sources**
- [GitLabConnection.tsx:85-103](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L85-L103)
- [gitlabConnection.ts:8-15](file://app/lib/stores/gitlabConnection.ts#L8-L15)
- [gitlabConnection.ts:225-286](file://app/lib/stores/gitlabConnection.ts#L225-L286)

### Permission Scopes
- Required scopes for this integration: api, read_repository
- These are indicated in the UI next to the token creation link
- If you need write capabilities later, adjust token scopes accordingly

**Section sources**
- [GitLabAuthDialog.tsx:135-139](file://app/components/@settings/tabs/gitlab/components/GitLabAuthDialog.tsx#L135-L139)
- [GitLabConnection.tsx:155-159](file://app/components/@settings/tabs/gitlab/components/GitLabConnection.tsx#L155-L159)

### Token Management and Security Best Practices
- Prefer least-privilege tokens (only required scopes)
- Rotate tokens periodically
- Do not commit tokens to source control
- Use environment variables for build-time tokens (VITE_GITLAB_ACCESS_TOKEN)
- Credentials are stored in:
  - Secure cookies for client-side access
  - LocalStorage for persistence across sessions
- Disconnection removes cookies and clears local storage

**Section sources**
- [gitlabConnection.ts:79-94](file://app/lib/stores/gitlabConnection.ts#L79-L94)
- [gitlabConnection.ts:165-186](file://app/lib/stores/gitlabConnection.ts#L165-L186)
- [gitlabApiService.ts:105-116](file://app/lib/services/gitlabApiService.ts#L105-L116)

### Connection Testing Functionality
- The “Test Connection” button calls /api/v4/user with the current token and URL
- Results are shown in the tab with success/error states
- Errors surface through the hook and store into UI messages

**Section sources**
- [GitLabTab.tsx:40-78](file://app/components/@settings/tabs/gitlab/GitLabTab.tsx#L40-L78)
- [useGitLabConnection.ts:213-233](file://app/lib/hooks/useGitLabConnection.ts#L213-L233)

## Conclusion
This integration authenticates to GitLab using Personal Access Tokens, supporting both GitLab.com and self-hosted instances. The UI guides users through token creation, connection, and testing. The store persists credentials securely where possible, and the API service provides robust error handling and retry logic. Follow the steps above to configure your instance, set appropriate scopes, and troubleshoot common issues.

[No sources needed since this section summarizes without analyzing specific files]