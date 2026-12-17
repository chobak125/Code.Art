# Model Discovery & Selection

<cite>
**Referenced Files in This Document**
- [ModelSelector.tsx](file://app/components/chat/ModelSelector.tsx)
- [useSelectorMenu.ts](file://app/components/chat/useSelectorMenu.ts)
- [model-router.ts](file://app/lib/modules/llm/model-router.ts)
- [manager.ts](file://app/lib/modules/llm/manager.ts)
- [base-provider.ts](file://app/lib/modules/llm/base-provider.ts)
- [types.ts](file://app/lib/modules/llm/types.ts)
- [registry.ts](file://app/lib/modules/llm/registry.ts)
- [api.models.ts](file://app/routes/api.models.ts)
- [model.ts](file://app/types/model.ts)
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
This document explains the Model Discovery and Selection system used to list, discover, filter, and select AI models across multiple providers. It covers static vs dynamic model discovery, provider scoping, caching, filtering (including free-only), fuzzy search, pricing display, capability indicators, fallback behavior, error handling, and performance optimizations. The UI component ModelSelector orchestrates user interactions, while server routes and the LLM manager coordinate discovery and caching.

## Project Structure
The system spans UI components, routing endpoints, and backend managers:
- UI layer: ModelSelector and its menu helper provide selection, search, and filtering.
- Routing layer: API route returns provider metadata and model lists with scoped caching.
- Backend layer: LLMManager aggregates static and dynamic models per provider; BaseProvider implements caching and credential resolution.

```mermaid
graph TB
subgraph "UI"
MS["ModelSelector.tsx"]
SM["useSelectorMenu.ts"]
end
subgraph "Routing"
AM["api.models.ts"]
end
subgraph "Backend"
LM["LLMManager (manager.ts)"]
BP["BaseProvider (base-provider.ts)"]
REG["Registry (registry.ts)"]
T["Types (types.ts)"]
end
MS --> SM
MS --> AM
AM --> LM
LM --> BP
LM --> REG
BP --> T
```

**Diagram sources**
- [ModelSelector.tsx:1-805](file://app/components/chat/ModelSelector.tsx#L1-L805)
- [useSelectorMenu.ts:1-123](file://app/components/chat/useSelectorMenu.ts#L1-L123)
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [base-provider.ts:1-191](file://app/lib/modules/llm/base-provider.ts#L1-L191)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)

**Section sources**
- [ModelSelector.tsx:1-805](file://app/components/chat/ModelSelector.tsx#L1-L805)
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [base-provider.ts:1-191](file://app/lib/modules/llm/base-provider.ts#L1-L191)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)

## Core Components
- ModelSelector: UI for selecting provider and model, supports fuzzy search, free-only filter, context size display, pricing hints, and auto-routing controls.
- useSelectorMenu: Shared hook for combobox behavior, keyboard navigation, debounced search, and focus management.
- LLMManager: Aggregates static and dynamic models, filters by enabled providers, caches results, and merges lists without duplicates.
- BaseProvider: Implements credential resolution, Docker URL rewriting, timeout signals, and per-provider dynamic model caching.
- API route: Provides owner/provider-scoped cache, rate limiting, and returns model lists plus provider metadata.
- Types: Defines ModelInfo, ProviderInfo, and related structures.

**Section sources**
- [ModelSelector.tsx:1-805](file://app/components/chat/ModelSelector.tsx#L1-L805)
- [useSelectorMenu.ts:1-123](file://app/components/chat/useSelectorMenu.ts#L1-L123)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [base-provider.ts:1-191](file://app/lib/modules/llm/base-provider.ts#L1-L191)
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)

## Architecture Overview
The flow starts at the UI, which calls the models API to fetch provider metadata and model lists. The server uses LLMManager to combine static and dynamic models, applying provider enablement and caching. The UI then renders a searchable, filterable list with pricing and capability indicators. Auto-routing allows choosing between light and strong models based on task heuristics.

```mermaid
sequenceDiagram
participant UI as "ModelSelector.tsx"
participant API as "api.models.ts"
participant MGR as "LLMManager (manager.ts)"
participant PROV as "BaseProvider (base-provider.ts)"
participant REG as "Registry (registry.ts)"
UI->>API : GET /api/models?providers=...
API->>MGR : updateModelList({ apiKeys, providerSettings, serverEnv })
MGR->>REG : getAllProviders()
loop For each enabled provider
MGR->>PROV : getModelsFromCache(options)
alt Cache hit
PROV-->>MGR : cached models
else Cache miss
MGR->>PROV : getDynamicModels(apiKeys, settings, serverEnv)
PROV-->>MGR : dynamic models
MGR->>PROV : storeDynamicModels(options, models)
end
end
MGR-->>API : { modelList, providers, defaultProvider }
API-->>UI : JSON response
UI->>UI : Filter, sort, render with pricing and indicators
```

**Diagram sources**
- [api.models.ts:128-207](file://app/routes/api.models.ts#L128-L207)
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)
- [base-provider.ts:114-169](file://app/lib/modules/llm/base-provider.ts#L114-L169)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)

## Detailed Component Analysis

### ModelSelector Component
Responsibilities:
- Combines provider and model selection into a single UI.
- Supports fuzzy search across label, name, and context size.
- Filters free-only models (provider-specific logic).
- Displays pricing hints via resolved USD pricing when available.
- Shows capability indicators such as free badge and selected checkmark.
- Integrates auto-routing controls to pick light and strong models.

Key behaviors:
- Debounced search via shared hook.
- Local provider connectivity indicator derived from presence of models.
- Fallback messages when no models are available or provider is local but not running.
- Auto option computed from router utilities when at least two models exist.

```mermaid
flowchart TD
Start(["Render ModelSelector"]) --> LoadData["Receive modelList, providerList"]
LoadData --> ComputeAuto{"At least 2 models for provider?"}
ComputeAuto --> |Yes| AddAuto["Add AUTO_MODEL_ID entry<br/>with light/strong labels"]
ComputeAuto --> |No| SkipAuto["Skip AUTO_MODEL_ID"]
AddAuto --> FilterFree["Apply free-only filter if toggled"]
SkipAuto --> FilterFree
FilterFree --> Search["Fuzzy match against label/name/contextSize"]
Search --> Sort["Sort by score or label"]
Sort --> Render["Render items with pricing and badges"]
Render --> End(["User selects model/provider"])
```

**Diagram sources**
- [ModelSelector.tsx:172-243](file://app/components/chat/ModelSelector.tsx#L172-L243)
- [ModelSelector.tsx:245-261](file://app/components/chat/ModelSelector.tsx#L245-L261)
- [ModelSelector.tsx:673-751](file://app/components/chat/ModelSelector.tsx#L673-L751)

**Section sources**
- [ModelSelector.tsx:1-805](file://app/components/chat/ModelSelector.tsx#L1-L805)

### Model Router and Auto Selection
Responsibilities:
- Score model strength using naming patterns and version hints.
- Select light and strong models from available set, honoring overrides.
- Route tasks to appropriate tier (light vs strong) based on task kind.
- Persist overrides per provider in localStorage.

Key behaviors:
- Heuristic scoring for light/strong classification.
- Task inference from prompt content and chat mode.
- Auto-routing decision includes reason and tier.

```mermaid
classDiagram
class ModelRouter {
+AUTO_MODEL_ID : string
+scoreModelStrength(modelName) number
+selectLightAndStrongModels(models, overrides) { light, strong }
+inferTaskKindFromPrompt(input) ModelTaskKind
+routeTaskToModel(input) RoutedModelDecision
+getStoredModelRouterOverrides(providerName) ModelRouterOverrides
+setStoredModelRouterOverrides(providerName, overrides) void
}
```

**Diagram sources**
- [model-router.ts:1-232](file://app/lib/modules/llm/model-router.ts#L1-L232)

**Section sources**
- [model-router.ts:1-232](file://app/lib/modules/llm/model-router.ts#L1-L232)

### LLMManager and Provider Caching
Responsibilities:
- Register enabled providers from registry.
- Aggregate static models during registration.
- Fetch dynamic models per provider with caching and error handling.
- Merge dynamic and static models, removing duplicates.
- Provide per-provider model list retrieval.

Caching strategy:
- Per-provider cache keyed by apiKeys, providerSettings, and relevant env keys.
- Invalidation occurs when credentials or settings change.
- Timeout and error handling prevent hanging requests.

```mermaid
flowchart TD
A["updateModelList(options)"] --> B["Compute enabled providers"]
B --> C["For each provider: try cache"]
C --> |Hit| D["Use cached models"]
C --> |Miss| E["Call getDynamicModels(...)"]
E --> F["storeDynamicModels(options, models)"]
D --> G["Collect static models"]
F --> G
G --> H["Merge dynamic + filtered static"]
H --> I["Sort and persist _modelList"]
```

**Diagram sources**
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)
- [base-provider.ts:114-169](file://app/lib/modules/llm/base-provider.ts#L114-L169)

**Section sources**
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [base-provider.ts:1-191](file://app/lib/modules/llm/base-provider.ts#L1-L191)

### API Models Endpoint and Scoped Caching
Responsibilities:
- Resolve effective API keys and provider settings per request.
- Build cache key from owner and credential fingerprint (hash of keys/settings).
- Return provider metadata and model lists.
- Rate limit and error responses for unavailable providers.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.models.ts"
participant Manager as "LLMManager"
participant Cache as "Provider Cache"
Client->>Route : GET /api/models?providers=...
Route->>Route : resolveEffectiveApiKeysForRequest()
Route->>Route : buildProviderCacheKey(owner, apiKeys, settings)
Route->>Cache : get(cacheKey)
alt Cache hit
Cache-->>Route : { providers, defaultProvider }
else Cache miss
Route->>Manager : getAllProviders(), getDefaultProvider()
Manager-->>Route : providers, defaultProvider
Route->>Cache : set(cacheKey, entry)
end
Route->>Manager : getModelListFromProvider(...) or updateModelList(...)
Manager-->>Route : modelList
Route-->>Client : { modelList, providers, defaultProvider }
```

**Diagram sources**
- [api.models.ts:48-126](file://app/routes/api.models.ts#L48-L126)
- [api.models.ts:128-207](file://app/routes/api.models.ts#L128-L207)

**Section sources**
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)

### Data Models and Metadata
- ModelInfo: name, label, provider, optional isFree, maxTokenAllowed, optional maxCompletionTokens, optional pricing.
- ProviderInfo: name, staticModels, optional getDynamicModels, optional links/icons.
- IProviderSetting: enabled flag, baseUrl override, OPENAI_LIKE_API_MODELS hint.

These types drive UI rendering, filtering, and pricing display.

**Section sources**
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [model.ts:1-26](file://app/types/model.ts#L1-L26)

## Dependency Analysis
High-level dependencies:
- ModelSelector depends on selector menu hook, router utilities, and billing formatting helpers.
- API route depends on LLMManager and request guard utilities.
- LLMManager depends on registry and base provider implementations.
- BaseProvider provides common utilities for URL resolution, timeouts, and caching.

```mermaid
graph LR
MS["ModelSelector.tsx"] --> MR["model-router.ts"]
MS --> UM["useSelectorMenu.ts"]
MS --> AM["api.models.ts"]
AM --> LM["manager.ts"]
LM --> BP["base-provider.ts"]
LM --> REG["registry.ts"]
BP --> T["types.ts"]
```

**Diagram sources**
- [ModelSelector.tsx:1-805](file://app/components/chat/ModelSelector.tsx#L1-L805)
- [model-router.ts:1-232](file://app/lib/modules/llm/model-router.ts#L1-L232)
- [useSelectorMenu.ts:1-123](file://app/components/chat/useSelectorMenu.ts#L1-L123)
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [base-provider.ts:1-191](file://app/lib/modules/llm/base-provider.ts#L1-L191)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)

**Section sources**
- [ModelSelector.tsx:1-805](file://app/components/chat/ModelSelector.tsx#L1-L805)
- [api.models.ts:1-207](file://app/routes/api.models.ts#L1-L207)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [base-provider.ts:1-191](file://app/lib/modules/llm/base-provider.ts#L1-L191)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)

## Performance Considerations
- Debounced search: Reduces re-renders and fuzzy matching cost during typing.
- Memoization: Computed lists for provider models, active router pair, and filtered results avoid unnecessary recalculations.
- Provider-side caching: Dynamic models cached per provider with keying on credentials and settings; avoids repeated network calls.
- Timeout signals: Prevents long-hanging model listing requests.
- Parallel fetching: Dynamic models fetched concurrently across providers.
- Sorting and deduplication: Efficient merge of static and dynamic sets prevents duplicate entries.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- No providers available: Server returns a provider_unavailable error; ensure at least one provider is configured and enabled.
- Missing API key: Dynamic models skipped gracefully; log indicates missing key; configure provider credentials.
- Local provider disconnected: UI shows status dot; ensure local service is running and has loaded models.
- Empty model list after enabling provider: Check provider settings and that getDynamicModels returns models; verify cache invalidation when credentials change.
- Stale model list after credential change: Invalidate provider model cache to force recomputation.

Operational tips:
- Use invalidateProviderModelCache when credentials or settings change.
- Inspect logs for dynamic model errors and missing key messages.
- Validate provider enablement flags and baseUrl overrides.

**Section sources**
- [api.models.ts:115-126](file://app/routes/api.models.ts#L115-L126)
- [api.models.ts:167-173](file://app/routes/api.models.ts#L167-L173)
- [manager.ts:123-141](file://app/lib/modules/llm/manager.ts#L123-L141)
- [manager.ts:203-221](file://app/lib/modules/llm/manager.ts#L203-L221)
- [base-provider.ts:70-72](file://app/lib/modules/llm/base-provider.ts#L70-L72)

## Conclusion
The Model Discovery and Selection system combines robust server-side aggregation with a responsive, accessible UI. Static models are always available, while dynamic models are fetched per provider with secure, scoped caching. Filtering, fuzzy search, and auto-routing enhance usability, and clear error handling ensures resilience. With provider-specific features and pricing display, users can make informed selections while maintaining performance and reliability.

[No sources needed since this section summarizes without analyzing specific files]