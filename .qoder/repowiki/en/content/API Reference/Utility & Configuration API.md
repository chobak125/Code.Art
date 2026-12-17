# Utility & Configuration API

<cite>
**Referenced Files in This Document**
- [api.models.ts](file://app/routes/api.models.ts)
- [api.configured-providers.ts](file://app/routes/api.configured-providers.ts)
- [api.suggestions.ts](file://app/routes/api.suggestions.ts)
- [api.rules-skills.ts](file://app/routes/api.rules-skills.ts)
- [api.web-search.ts](file://app/routes/api.web-search.ts)
- [api.bug-report.ts](file://app/routes/api.bug-report.ts)
- [manager.ts](file://app/lib/modules/llm/manager.ts)
- [settings.ts](file://app/lib/stores/settings.ts)
- [store.ts](file://app/lib/.server/rules-skills/store.ts)
- [unified-web-research.ts](file://app/lib/.server/llm/unified-web-research.ts)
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

This document describes the utility and configuration endpoints that support model discovery, provider configuration detection, AI-powered next-step suggestions, rules and skills management, web search, and bug reporting. It explains request schemas, validation rules, error responses, caching behavior, extension points, and dynamic configuration patterns such as feature toggles and environment-driven provider enablement.

These endpoints are implemented as React Router server loaders and actions. They integrate with an LLM manager, workspace ownership resolution, rate limiting, billing guards, and optional database or file-based persistence.

## Project Structure

The relevant routes live under `app/routes`. Each endpoint is a loader or action module:

| Endpoint | Route File | Purpose |
|---|---|---|
| Model discovery | `app/routes/api.models.ts` | Returns providers, default provider, and effective model list scoped to credentials and settings |
| Provider configuration detection | `app/routes/api.configured-providers.ts` | Detects locally configured providers from environment variables |
| AI suggestions | `app/routes/api.suggestions.ts` | Generates next-step suggestions using CodexCLI, LLM routing, or context synthesis |
| Rules and skills | `app/routes/api.rules-skills.ts` | Lists, creates, updates, and deletes rules and skills |
| Web search | `app/routes/api.web-search.ts` | Performs web search or fetches public URLs with strict input validation and rate limits |
| Bug report | `app/routes/api.bug-report.ts` | Submits validated bug reports to GitHub issues |

```mermaid
graph TB
Client["Client"]
Models["/api/models<br/>Model Discovery"]
Providers["/api/configured-providers<br/>Provider Detection"]
Suggestions["/api/suggestions<br/>AI Suggestions"]
RulesSkills["/api/rules-skills<br/>Rules & Skills"]
WebSearch["/api/web-search<br/>Web Search"]
BugReport["/api/bug-report<br/>Bug Report"]
Client --> Models
Client --> Providers
Client --> Suggestions
Client --> RulesSkills
Client --> WebSearch
Client --> BugReport
```

**Diagram sources**
- [api.models.ts:128-206](file://app/routes/api.models.ts#L128-L206)
- [api.configured-providers.ts:16-102](file://app/routes/api.configured-providers.ts#L16-L102)
- [api.suggestions.ts:152-344](file://app/routes/api.suggestions.ts#L152-L344)
- [api.rules-skills.ts:21-81](file://app/routes/api.rules-skills.ts#L21-L81)
- [api.web-search.ts:127-181](file://app/routes/api.web-search.ts#L127-L181)
- [api.bug-report.ts:136-257](file://app/routes/api.bug-report.ts#L136-L257)

**Section sources**
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [api.configured-providers.ts:1-103](file://app/routes/api.configured-providers.ts#L1-L103)
- [api.suggestions.ts:1-345](file://app/routes/api.suggestions.ts#L1-L345)
- [api.rules-skills.ts:1-82](file://app/routes/api.rules-skills.ts#L1-L82)
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)
- [api.bug-report.ts:1-258](file://app/routes/api.bug-report.ts#L1-L258)

## Core Components

### Model Discovery

`/api/models` returns:

- `modelList`: effective models for the current owner and credentials
- `providers`: static provider metadata
- `defaultProvider`: resolved default provider

It resolves effective API keys, workspace owner, scoped rate limits, and optionally filters providers by query parameter. When no provider is specified, it updates all models; when a provider is specified, it updates only that provider’s model list.

Caching strategy:

- A process-level map caches provider metadata per cache key
- Cache key includes owner key and credential fingerprint
- Fingerprint hashes API keys and provider settings without storing secrets
- Cache can be invalidated explicitly by owner key

Validation and errors:

- No Zod schema is used here; validation is implicit through LLM manager and provider resolution
- Missing providers return a canonical error with status 503
- Rate limiting returns standard rate limit response

Extension points:

- `invalidateProviderModelCache(ownerKey)` allows explicit cache invalidation
- `LLMManager.updateModelList` supports filtering by enabled provider names
- Provider implementations expose static models and optional dynamic model retrieval

**Section sources**
- [api.models.ts:10-126](file://app/routes/api.models.ts#L10-L126)
- [api.models.ts:128-206](file://app/routes/api.models.ts#L128-L206)
- [manager.ts:17-259](file://app/lib/modules/llm/manager.ts#L17-L259)

### Provider Configuration Detection

`/api/configured-providers` inspects local providers and determines whether they are configured via environment variables.

Response fields:

- `name`: provider name
- `isConfigured`: boolean indicating valid configuration
- `configMethod`: either `environment` or `none`

Validation rules:

- Base URL must be a non-empty string starting with `http`
- Placeholder values containing `your_` or `_here` are rejected
- API token must be a non-empty string longer than 10 characters and not a placeholder

Error handling:

- Errors during detection return a safe default array marking all providers as unconfigured

Dynamic configuration:

- The client uses this endpoint to auto-enable local providers when environment configuration is detected
- Auto-enable logic respects previously saved user preferences

**Section sources**
- [api.configured-providers.ts:6-102](file://app/routes/api.configured-providers.ts#L6-L102)
- [settings.ts:26-28](file://app/lib/stores/settings.ts#L26-L28)
- [settings.ts:67-187](file://app/lib/stores/settings.ts#L67-L187)

### AI Suggestions

`POST /api/suggestions` accepts recent conversation context and workspace files, then returns suggested next steps.

Request schema:

| Field | Type | Validation |
|---|---|---|
| `recentMessages` | Array | Max 12 items; each has `role` (max 32 chars) and `text` (max 4,000 chars) |
| `filePaths` | Array | Max 150 strings, each max 300 chars; defaults to empty array |
| `internalDbActive` | Boolean | Optional; defaults to false |
| `model` | String | Optional; max 120 chars |
| `provider` | String | Optional; max 120 chars |

Response fields:

| Field | Type | Description |
|---|---|---|
| `suggestions` | Array | Suggested next steps |
| `source` | String | Indicates generation source |
| `modelUsed` | String | Model selected for LLM routing |

Generation flow:

1. Validate request body
2. Apply scoped rate limit
3. Build fallback context-aware suggestions
4. If provider is `CodexCLI`, attempt fast read-only completion
5. Otherwise, route to provider-specific model and call LLM streaming
6. Parse JSON output and deduplicate suggestions
7. Fall back to context synthesizer if parsing fails

Rate limiting:

- Scoped by endpoint and optional model
- Uses shared rate-limit utilities

Security:

- Wrapped with security middleware allowing only POST
- Request body limited to 128 KB
- Prompt text is truncated before sending to LLM

**Section sources**
- [api.suggestions.ts:16-36](file://app/routes/api.suggestions.ts#L16-L36)
- [api.suggestions.ts:38-106](file://app/routes/api.suggestions.ts#L38-L106)
- [api.suggestions.ts:108-150](file://app/routes/api.suggestions.ts#L108-L150)
- [api.suggestions.ts:152-344](file://app/routes/api.suggestions.ts#L152-L344)

### Rules and Skills Management

`GET /api/rules-skills` lists rules and skills.

Query parameters:

| Parameter | Type | Description |
|---|---|---|
| `projectId` | String | Optional project filter |

Response:

- `items`: array of rule or skill objects

`POST` and `PUT /api/rules-skills` create or update items.

Request schema:

| Field | Type | Default | Validation |
|---|---|---|---|
| `id` | String | None | Optional; max 64 chars |
| `kind` | Enum | None | Must be `rule` or `skill` |
| `scope` | Enum | `project` | Must be `account` or `project` |
| `projectId` | String | Nullable | Optional; max 120 chars |
| `name` | String | None | Trimmed; min 1 char; max 120 chars |
| `slug` | String | None | Optional; max 120 chars |
| `description` | String | `''` | Optional; max 400 chars |
| `content` | String | None | Trimmed; min 1 char; max 20,000 chars |
| `enabled` | Boolean | `true` | Optional |
| `alwaysApply` | Boolean | None | Optional |

`DELETE /api/rules-skills?id=...` deletes an item by ID.

Persistence:

- Without database configuration, data is stored per owner in a local JSON file
- With database configuration, data is stored in `user_rules_skills`
- Slug normalization and project scope normalization are applied on upsert

Validation and errors:

- Invalid method returns HTTP 405
- Invalid body returns HTTP 400 with first validation message
- Storage errors return HTTP 500

**Section sources**
- [api.rules-skills.ts:8-19](file://app/routes/api.rules-skills.ts#L8-L19)
- [api.rules-skills.ts:21-81](file://app/routes/api.rules-skills.ts#L21-L81)
- [store.ts:8-33](file://app/lib/.server/rules-skills/store.ts#L8-L33)
- [store.ts:68-108](file://app/lib/.server/rules-skills/store.ts#L68-L108)
- [store.ts:123-225](file://app/lib/.server/rules-skills/store.ts#L123-L225)
- [store.ts:227-245](file://app/lib/.server/rules-skills/store.ts#L227-L245)

### Web Search

`POST /api/web-search` supports two operations:

| Operation | Required Fields | Behavior |
|---|---|---|
| `search` | `query`, optional `limit` | Performs enhanced web search |
| `fetch` | `url` | Fetches a public HTTP URL |

Input validation:

- Content-Type must be `application/json`
- Body size is enforced at 4 KB
- Search query must be trimmed, between 1 and 500 characters
- Search limit must be an integer between 1 and 10
- URL must pass public HTTP URL validation

Rate limiting:

- Per-operation limits use in-memory store keyed by trusted client IP
- Search limit: 20 requests per minute
- Fetch limit: 30 requests per minute
- Exceeded requests receive HTTP 429 with `Retry-After` header

Enhanced search behavior:

- Tries Tavily first
- Falls back to Serper
- Finally falls back to keyless search

Error mapping:

- Timeout errors return HTTP 504
- Other failures return HTTP 502
- Method not allowed returns HTTP 405

**Section sources**
- [api.web-search.ts:7-24](file://app/routes/api.web-search.ts#L7-L24)
- [api.web-search.ts:26-85](file://app/routes/api.web-search.ts#L26-L85)
- [api.web-search.ts:87-125](file://app/routes/api.web-search.ts#L87-L125)
- [api.web-search.ts:127-181](file://app/routes/api.web-search.ts#L127-L181)
- [unified-web-research.ts:61-94](file://app/lib/.server/llm/unified-web-research.ts#L61-L94)

### Bug Report

`POST /api/bug-report` submits a bug report to GitHub issues.

Form fields:

| Field | Type | Validation |
|---|---|---|
| `title` | String | Required; min 1; max 100 |
| `description` | String | Required; min 10; max 2000 |
| `stepsToReproduce` | String | Optional; max 1000 |
| `expectedBehavior` | String | Optional; max 1000 |
| `contactEmail` | Email or empty | Optional |
| `includeEnvironmentInfo` | Boolean | Defaults to false |
| `environmentInfo` | Object | Optional; contains browser, os, screenResolution, boltVersion, aiProviders, projectType, currentModel |

Security and abuse prevention:

- Trusted client IP is required; otherwise HTTP 503
- Rate limit: 5 reports per hour per IP
- Spam detection rejects known spam patterns
- Input is sanitized to prevent XSS

Configuration:

- Requires `GITHUB_BUG_REPORT_TOKEN`
- Requires `BUG_REPORT_REPO` in repository format `owner/repo`

Errors:

- Authentication failure: HTTP 500
- GitHub rate limit: HTTP 503
- Repository not found: HTTP 500
- Validation errors: HTTP 400

**Section sources**
- [api.bug-report.ts:9-31](file://app/routes/api.bug-report.ts#L9-L31)
- [api.bug-report.ts:33-77](file://app/routes/api.bug-report.ts#L33-L77)
- [api.bug-report.ts:79-134](file://app/routes/api.bug-report.ts#L79-L134)
- [api.bug-report.ts:136-257](file://app/routes/api.bug-report.ts#L136-L257)

## Architecture Overview

The utility endpoints share common concerns:

- Workspace ownership resolution
- Request validation
- Rate limiting
- Environment-based configuration
- Optional LLM integration
- Persistence abstraction over file or database

```mermaid
graph TB
Client["Client"]
Router["React Router Routes"]
Ownership["Workspace Owner Resolution"]
RateLimit["Scoped Rate Limiting"]
LLMManager["LLM Manager"]
Settings["Provider Settings Store"]
RulesStore["Rules & Skills Store"]
WebResearch["Unified Web Research"]
GitHub["GitHub Issues API"]
Client --> Router
Router --> Ownership
Router --> RateLimit
Router --> LLMManager
Router --> Settings
Router --> RulesStore
Router --> WebResearch
Router --> GitHub
```

**Diagram sources**
- [api.models.ts:128-206](file://app/routes/api.models.ts#L128-L206)
- [api.suggestions.ts:152-344](file://app/routes/api.suggestions.ts#L152-L344)
- [api.rules-skills.ts:21-81](file://app/routes/api.rules-skills.ts#L21-L81)
- [api.web-search.ts:127-181](file://app/routes/api.web-search.ts#L127-L181)
- [api.bug-report.ts:136-257](file://app/routes/api.bug-report.ts#L136-L257)

## Detailed Component Analysis

### Model Discovery Flow

```mermaid
sequenceDiagram
participant Client as "Client"
participant Models as "/api/models"
participant Guard as "Ownership & Billing Guard"
participant Manager as "LLM Manager"
participant Cache as "Provider Cache"
Client->>Models : GET /api/models?providers=...
Models->>Guard : resolveEffectiveApiKeysForRequest()
Models->>Guard : resolveWorkspaceOwner()
Models->>Models : checkScopedRateLimit()
Models->>Manager : getAllProviders()
Models->>Cache : getProviderInfo(cacheKey)
alt Cache Hit
Cache-->>Models : providers + defaultProvider
else Cache Miss
Manager-->>Models : providers + defaultProvider
Models->>Cache : set(cacheKey, entry)
end
Models->>Manager : updateModelList() or getModelListFromProvider()
Manager-->>Models : modelList
Models-->>Client : { modelList, providers, defaultProvider }
```

**Diagram sources**
- [api.models.ts:94-126](file://app/routes/api.models.ts#L94-L126)
- [api.models.ts:128-206](file://app/routes/api.models.ts#L128-L206)
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)

### AI Suggestions Flow

```mermaid
flowchart TD
Start(["POST /api/suggestions"]) --> Validate["Validate Request Body"]
Validate --> Valid{"Valid?"}
Valid --> |No| Invalid["Return Invalid Request Error"]
Valid --> |Yes| RateLimit["Check Scoped Rate Limit"]
RateLimit --> Allowed{"Allowed?"}
Allowed --> |No| Throttled["Return Rate Limit Response"]
Allowed --> |Yes| EmptyFiles{"No File Paths?"}
EmptyFiles --> |Yes| Empty["Return Empty Suggestions"]
EmptyFiles --> |No| Codex{"Provider Is CodexCLI?"}
Codex --> |Yes| CodexFlow["Attempt Fast Read-Only Completion"]
CodexFlow --> CodexSuccess{"Parsed Suggestions?"}
CodexSuccess --> |Yes| ReturnCodex["Return Codex Suggestions"]
CodexSuccess --> |No| ReturnFallback["Return Context Synthesizer"]
Codex --> |No| HasProvider{"Provider Provided?"}
HasProvider --> |No| ReturnFallback
HasProvider --> |Yes| RouteModel["Resolve Provider Models & Route Task"]
RouteModel --> CallLLM["Stream Text From Provider"]
CallLLM --> Parse["Parse JSON Suggestions"]
Parse --> Parsed{"Parsed?"}
Parsed --> |Yes| ReturnLLM["Return LLM Suggestions"]
Parsed --> |No| ReturnFallback
```

**Diagram sources**
- [api.suggestions.ts:152-344](file://app/routes/api.suggestions.ts#L152-L344)

### Rules and Skills Persistence Decision

```mermaid
flowchart TD
Upsert["Upsert Rule or Skill"] --> CheckDB{"Database Configured?"}
CheckDB --> |No| LocalFile["Read or Write Local JSON File"]
CheckDB --> |Yes| DBQuery["Query Database"]
LocalFile --> Normalize["Normalize Scope, Slug, Name, Content"]
DBQuery --> Exists{"Record Exists?"}
Exists --> |Yes| Update["Update Existing Record"]
Exists --> |No| Insert["Insert New Record"]
Normalize --> ReturnItem["Return Normalized Item"]
Update --> ReturnItem
Insert --> ReturnItem
```

**Diagram sources**
- [store.ts:123-225](file://app/lib/.server/rules-skills/store.ts#L123-L225)

### Web Search Decision Flow

```mermaid
flowchart TD
Request["POST /api/web-search"] --> Method{"Method Is POST?"}
Method --> |No| MethodNotAllowed["Return 405"]
Method --> |Yes| ReadBody["Read JSON Body"]
ReadBody --> Operation{"Operation?"}
Operation --> |search| ValidateSearch["Validate Search Schema"]
Operation --> |fetch| ValidateFetch["Validate URL Schema"]
ValidateSearch --> RateSearch["Apply Search Rate Limit"]
ValidateFetch --> RateFetch["Apply Fetch Rate Limit"]
RateSearch --> SearchOK{"Allowed?"}
RateFetch --> FetchOK{"Allowed?"}
SearchOK --> |No| SearchThrottled["Return 429"]
FetchOK --> |No| FetchThrottled["Return 429"]
SearchOK --> |Yes| EnhancedSearch["Run Enhanced Web Search"]
FetchOK --> |Yes| PublicFetch["Validate Public HTTP URL"]
PublicFetch --> FetchResult["Return Fetched Data"]
EnhancedSearch --> SearchResult["Return Search Results"]
```

**Diagram sources**
- [api.web-search.ts:127-181](file://app/routes/api.web-search.ts#L127-L181)

## Dependency Analysis

```mermaid
graph LR
Models["api.models.ts"]
Providers["api.configured-providers.ts"]
Suggestions["api.suggestions.ts"]
Rules["api.rules-skills.ts"]
WebSearch["api.web-search.ts"]
BugReport["api.bug-report.ts"]
Manager["lib/modules/llm/manager.ts"]
Settings["lib/stores/settings.ts"]
RulesStore["lib/.server/rules-skills/store.ts"]
WebResearch["lib/.server/llm/unified-web-research.ts"]
Models --> Manager
Providers --> Manager
Providers --> Settings
Suggestions --> Manager
Suggestions --> WebResearch
Rules --> RulesStore
WebSearch --> WebResearch
BugReport --> WebResearch
```

**Diagram sources**
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [api.configured-providers.ts:1-103](file://app/routes/api.configured-providers.ts#L1-L103)
- [api.suggestions.ts:1-345](file://app/routes/api.suggestions.ts#L1-L345)
- [api.rules-skills.ts:1-82](file://app/routes/api.rules-skills.ts#L1-L82)
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)
- [api.bug-report.ts:1-258](file://app/routes/api.bug-report.ts#L1-L258)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)
- [store.ts:1-246](file://app/lib/.server/rules-skills/store.ts#L1-L246)
- [unified-web-research.ts:1-199](file://app/lib/.server/llm/unified-web-research.ts#L1-L199)

**Section sources**
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [api.configured-providers.ts:1-103](file://app/routes/api.configured-providers.ts#L1-L103)
- [api.suggestions.ts:1-345](file://app/routes/api.suggestions.ts#L1-L345)
- [api.rules-skills.ts:1-82](file://app/routes/api.rules-skills.ts#L1-L82)
- [api.web-search.ts:1-182](file://app/routes/api.web-search.ts#L1-L182)
- [api.bug-report.ts:1-258](file://app/routes/api.bug-report.ts#L1-L258)

## Performance Considerations

- Model discovery caches provider metadata per owner and credential fingerprint to avoid repeated computation
- Dynamic model retrieval uses provider-level caching where available
- Suggestions endpoint truncates transcript snippets and enforces small prompt sizes to reduce LLM cost and latency
- Web search applies per-IP rate limits and short timeouts for external search APIs
- Rules and skills persistence avoids unnecessary writes by normalizing inputs and reusing existing IDs
- Bug report endpoint sanitizes input and performs lightweight spam checks before network calls

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Model Discovery

- If no providers are active, the endpoint returns a 503 provider unavailable error
- Credential changes should invalidate cached entries; use `invalidateProviderModelCache(ownerKey)` when provider settings change
- If dynamic models fail due to missing API keys, they are skipped silently while static models remain available

**Section sources**
- [api.models.ts:167-173](file://app/routes/api.models.ts#L167-L173)
- [api.models.ts:115-126](file://app/routes/api.models.ts#L115-L126)
- [manager.ts:108-145](file://app/lib/modules/llm/manager.ts#L108-L145)

### Provider Configuration Detection

- If environment variables contain placeholder values, providers are marked as not configured
- Errors during detection return a safe default instead of failing the entire request
- Auto-enable logic only enables providers when environment configuration is detected and user preference allows it

**Section sources**
- [api.configured-providers.ts:44-77](file://app/routes/api.configured-providers.ts#L44-L77)
- [api.configured-providers.ts:90-101](file://app/routes/api.configured-providers.ts#L90-L101)
- [settings.ts:124-187](file://app/lib/stores/settings.ts#L124-L187)

### AI Suggestions

- Invalid request bodies return `invalid_request`
- Provider authentication failures return canonical errors with provider-specific codes
- Parsing failures fall back to context synthesizer
- Rate limiting returns standard throttled response

**Section sources**
- [api.suggestions.ts:159-176](file://app/routes/api.suggestions.ts#L159-L176)
- [api.suggestions.ts:276-288](file://app/routes/api.suggestions.ts#L276-L288)
- [api.suggestions.ts:330-343](file://app/routes/api.suggestions.ts#L330-L343)

### Rules and Skills

- Invalid methods return HTTP 405
- Validation errors return HTTP 400 with the first issue message
- Storage errors return HTTP 500
- Delete requires a valid ID parameter

**Section sources**
- [api.rules-skills.ts:44-59](file://app/routes/api.rules-skills.ts#L44-L59)
- [api.rules-skills.ts:61-80](file://app/routes/api.rules-skills.ts#L61-L80)

### Web Search

- Non-JSON content type returns HTTP 415
- Oversized body returns HTTP 413
- Invalid operation returns HTTP 400
- Rate limit exceeded returns HTTP 429 with `Retry-After`
- Timeout errors return HTTP 504; other failures return HTTP 502

**Section sources**
- [api.web-search.ts:26-85](file://app/routes/api.web-search.ts#L26-L85)
- [api.web-search.ts:87-125](file://app/routes/api.web-search.ts#L87-L125)
- [api.web-search.ts:127-181](file://app/routes/api.web-search.ts#L127-L181)

### Bug Report

- Missing trusted client IP returns HTTP 503
- Rate limit exceeded returns HTTP 429
- Spam detection returns HTTP 400
- Missing GitHub configuration returns HTTP 503
- GitHub authentication or permission errors return appropriate HTTP codes

**Section sources**
- [api.bug-report.ts:142-158](file://app/routes/api.bug-report.ts#L142-L158)
- [api.bug-report.ts:187-204](file://app/routes/api.bug-report.ts#L187-L204)
- [api.bug-report.ts:237-255](file://app/routes/api.bug-report.ts#L237-L255)

## Conclusion

The utility and configuration endpoints provide a consistent pattern for validation, ownership resolution, rate limiting, and error handling. Model discovery uses owner-scoped caching with explicit invalidation. Provider detection enables dynamic configuration based on environment variables. Suggestions combine fast local fallbacks with LLM routing. Rules and skills support both file and database persistence. Web search enforces strict input validation and per-operation rate limits. Bug reporting integrates spam detection, sanitization, and GitHub issue creation.

These endpoints are designed to scale with environment-driven configuration, provider extensibility, and clear extension points for caching, routing, and persistence.

[No sources needed since this section summarizes without analyzing specific files]