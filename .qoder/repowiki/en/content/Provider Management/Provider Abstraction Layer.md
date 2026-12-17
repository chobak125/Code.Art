# Provider Abstraction Layer

<cite>
**Referenced Files in This Document**
- [base-provider.ts](file://app/lib/modules/llm/base-provider.ts)
- [manager.ts](file://app/lib/modules/llm/manager.ts)
- [types.ts](file://app/lib/modules/llm/types.ts)
- [registry.ts](file://app/lib/modules/llm/registry.ts)
- [provider-metadata.ts](file://app/lib/modules/llm/provider-metadata.ts)
- [env.ts](file://app/lib/modules/llm/env.ts)
- [open-router.ts](file://app/lib/modules/llm/providers/open-router.ts)
- [ollama.ts](file://app/lib/modules/llm/providers/ollama.ts)
- [model.ts](file://app/types/model.ts)
- [manager.spec.ts](file://app/lib/modules/llm/manager.spec.ts)
- [registry.spec.ts](file://app/lib/modules/llm/registry.spec.ts)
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
This document explains the Provider Abstraction Layer that unifies multiple LLM providers behind a consistent interface. It covers:
- BaseProvider architecture and shared utilities
- Provider interface contracts and configuration schema
- Registry pattern for discovering and exporting provider classes
- LLMManager singleton for discovery, registration, lifecycle, and model list management
- Static and dynamic model discovery patterns
- Examples of implementing custom providers and extending BaseProvider behavior
- Metadata management and default provider selection

## Project Structure
The Provider Abstraction Layer lives under app/lib/modules/llm with clear separation of concerns:
- base-provider.ts: Abstract base class providing common functionality (URL resolution, environment handling, caching, OpenAI-like helper)
- manager.ts: LLMManager singleton orchestrating provider discovery, registration, and model aggregation
- types.ts: Shared type definitions for models, provider metadata, and instance options
- registry.ts: Centralized exports of all provider classes
- provider-metadata.ts: Declarative metadata including static models and per-provider config
- env.ts: Simple module-scoped environment store used by providers
- providers/*: Concrete provider implementations (e.g., OpenRouter, Ollama)
- app/types/model.ts: UI-facing provider settings and info types

```mermaid
graph TB
subgraph "LLM Module"
BP["BaseProvider<br/>(base-provider.ts)"]
LM["LLMManager<br/>(manager.ts)"]
T["Types<br/>(types.ts)"]
R["Registry<br/>(registry.ts)"]
PM["Provider Metadata<br/>(provider-metadata.ts)"]
E["Env Store<br/>(env.ts)"]
end
subgraph "Providers"
ORP["OpenRouterProvider<br/>(providers/open-router.ts)"]
OLP["OllamaProvider<br/>(providers/ollama.ts)"]
end
UI["UI Types<br/>(app/types/model.ts)"]
R --> ORP
R --> OLP
LM --> R
LM --> BP
LM --> PM
LM --> E
ORP --> BP
OLP --> BP
BP --> T
BP --> E
UI --> LM
```

**Diagram sources**
- [base-provider.ts:10-191](file://app/lib/modules/llm/base-provider.ts#L10-L191)
- [manager.ts:17-261](file://app/lib/modules/llm/manager.ts#L17-L261)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)
- [env.ts:1-10](file://app/lib/modules/llm/env.ts#L1-L10)
- [open-router.ts:1-97](file://app/lib/modules/llm/providers/open-router.ts#L1-L97)
- [ollama.ts:1-146](file://app/lib/modules/llm/providers/ollama.ts#L1-L146)
- [model.ts:1-26](file://app/types/model.ts#L1-L26)

**Section sources**
- [base-provider.ts:10-191](file://app/lib/modules/llm/base-provider.ts#L10-L191)
- [manager.ts:17-261](file://app/lib/modules/llm/manager.ts#L17-L261)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)
- [env.ts:1-10](file://app/lib/modules/llm/env.ts#L1-L10)
- [open-router.ts:1-97](file://app/lib/modules/llm/providers/open-router.ts#L1-L97)
- [ollama.ts:1-146](file://app/lib/modules/llm/providers/ollama.ts#L1-L146)
- [model.ts:1-26](file://app/types/model.ts#L1-L26)

## Core Components
- BaseProvider: Abstract base class defining the provider contract and shared behaviors such as URL resolution, environment conversion, timeout signals, API key/base URL resolution, and dynamic model caching.
- LLMManager: Singleton that discovers providers from the registry, filters them via an enabled set, registers them, aggregates static and dynamic models, and exposes getters for providers and models.
- Types: ModelInfo, ProviderMetadata, ProviderConfig, ProviderModelInstanceOptions, and ProviderInfo define the data shapes and optional capabilities like getDynamicModels.
- Registry: Central export of all provider classes; LLMManager introspects these exports to instantiate and register providers.
- Provider Metadata: Declarative map of provider names to metadata including static models and configuration keys.
- Env Store: Module-scoped record of environment variables injected at runtime (useful for Cloudflare Workers).

Key responsibilities:
- Discovery: LLMManager scans registry exports and instantiates classes extending BaseProvider.
- Registration: Providers are registered once; duplicates are ignored.
- Lifecycle: Environment is set on construction; providers can cache dynamic models keyed by relevant environment and settings.
- Model Aggregation: Combines static and dynamic models, deduplicates by name+provider, sorts, and caches the combined list.

**Section sources**
- [base-provider.ts:10-191](file://app/lib/modules/llm/base-provider.ts#L10-L191)
- [manager.ts:17-261](file://app/lib/modules/llm/manager.ts#L17-L261)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)
- [env.ts:1-10](file://app/lib/modules/llm/env.ts#L1-L10)

## Architecture Overview
The layer follows a registry + singleton pattern:
- Registry exports provider classes.
- LLMManager.getInstance(env) creates or reuses a singleton, sets environment, and auto-registers enabled providers discovered from the registry.
- Each provider implements getModelInstance and optionally getDynamicModels.
- LLMManager.updateModelList merges static and dynamic models, applies filtering based on enabled providers and settings, and caches results.

```mermaid
sequenceDiagram
participant App as "App Code"
participant LM as "LLMManager"
participant Reg as "Registry"
participant Prov as "BaseProvider Subclass"
participant Meta as "Provider Metadata"
participant Env as "Env Store"
App->>LM : getInstance(env)
LM->>LM : _registerProvidersFromDirectory()
LM->>Reg : import * as providers
loop For each exported class
LM->>Prov : new ProviderClass()
LM->>Meta : read PROVIDER_LIST / metadata
alt Provider is enabled
LM->>LM : registerProvider(provider)
else Not enabled
LM-->>LM : skip
end
end
LM->>Env : setEnv(env)
App->>LM : updateModelList(options)
LM->>Prov : getModelsFromCache(options)
alt Cache hit
LM-->>App : cached models
else Cache miss
LM->>Prov : getDynamicModels(apiKeys, settings, serverEnv)
Prov-->>LM : dynamic models
LM->>Prov : storeDynamicModels(options, models)
LM-->>App : merged static + dynamic models
end
```

**Diagram sources**
- [manager.ts:23-65](file://app/lib/modules/llm/manager.ts#L23-L65)
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)
- [base-provider.ts:114-178](file://app/lib/modules/llm/base-provider.ts#L114-L178)
- [env.ts:1-10](file://app/lib/modules/llm/env.ts#L1-L10)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)

## Detailed Component Analysis

### BaseProvider Class
BaseProvider defines the core contract and shared logic:
- Constructor accepts ProviderMetadata (name, staticModels, config, optional links/icon).
- Utility methods:
  - convertEnvToRecord: normalizes Cloudflare Env bindings to plain records.
  - resolveDockerUrl: rewrites localhost/127.0.0.1 to host.docker.internal when running in Docker.
  - createTimeoutSignal: returns AbortSignal with a default timeout for model listing calls.
  - getProviderBaseUrlAndKey: resolves baseUrl and apiKey from providerSettings, serverEnv, process.env, manager env, and config defaults.
- Dynamic model caching:
  - getModelsFromCache: returns cached models if cacheId matches generated key.
  - getDynamicModelsCacheKey: builds a deterministic key from apiKeys, providerSettings, and relevant serverEnv keys.
  - storeDynamicModels: persists models with a computed cacheId.
- Optional getDynamicModels method signature for providers that support dynamic discovery.
- Abstract getModelInstance(options): must be implemented by subclasses.
- getOpenAILikeModel(baseURL, apiKey, model): factory helper using OpenAI-compatible SDK.

```mermaid
classDiagram
class BaseProvider {
+string name
+ModelInfo[] staticModels
+ProviderConfig config
+getApiKeyLink? string
+labelForGetApiKey? string
+icon? string
+cachedDynamicModels? object
+convertEnvToRecord(env) Record~string,string~
+resolveDockerUrl(baseUrl, serverEnv) string
+createTimeoutSignal(ms) AbortSignal
+getProviderBaseUrlAndKey(options) object
+getModelsFromCache(options) ModelInfo[]|null
+getDynamicModelsCacheKey(options) string
+storeDynamicModels(options, models) void
+getDynamicModels?(apiKeys, settings, serverEnv) Promise~ModelInfo[]~
+getModelInstance(options) LanguageModel
}
class OpenRouterProvider {
+constructor()
+getDynamicModels(apiKeys, settings, serverEnv) Promise~ModelInfo[]~
+getModelInstance(options) LanguageModel
}
class OllamaProvider {
+constructor()
+getDefaultNumCtx(serverEnv) number
+_resolveBaseUrl(apiKeys, settings, serverEnv) string
+getDynamicModels(apiKeys, settings, serverEnv) Promise~ModelInfo[]~
+getModelInstance(options) LanguageModel
}
BaseProvider <|-- OpenRouterProvider
BaseProvider <|-- OllamaProvider
```

**Diagram sources**
- [base-provider.ts:10-191](file://app/lib/modules/llm/base-provider.ts#L10-L191)
- [open-router.ts:23-97](file://app/lib/modules/llm/providers/open-router.ts#L23-L97)
- [ollama.ts:32-146](file://app/lib/modules/llm/providers/ollama.ts#L32-L146)

**Section sources**
- [base-provider.ts:10-191](file://app/lib/modules/llm/base-provider.ts#L10-L191)

### LLMManager Singleton and Registry Pattern
- Discovery: Scans registry exports, instantiates classes extending BaseProvider, and filters by ENABLED_PROVIDERS derived from PROVIDER_LIST.
- Registration: Adds provider to internal Map and accumulates static models into a combined list. Duplicate names are skipped.
- Environment: Stores env and propagates it to the module-scoped env store so providers can access it via getEnv().
- Model Management:
  - updateModelList: computes enabled providers (by explicit names or settings.enabled), fetches dynamic models with caching, merges with static models, deduplicates by name+provider, sorts, and updates the internal model list.
  - getModelListFromProvider: per-provider variant returning static + dynamic models with caching.
  - getStaticModelList/getStaticModelListFromProvider: return only static models.
- Default Provider: Prefers DEFAULT_PROVIDER_NAME (OpenRouter); falls back to first registered provider.

```mermaid
flowchart TD
Start(["updateModelList(options)"]) --> Enabled["Compute enabled providers<br/>from names or settings.enabled"]
Enabled --> Loop{"For each provider"}
Loop --> |Has getDynamicModels| CacheCheck["Check cache via getModelsFromCache(options)"]
CacheCheck --> |Hit| ReturnCached["Return cached models"]
CacheCheck --> |Miss| Fetch["Call getDynamicModels(apiKeys, settings, serverEnv)"]
Fetch --> Store["Store via storeDynamicModels(options, models)"]
Store --> Collect["Collect dynamic models"]
Loop --> |No getDynamicModels| Skip["Skip dynamic fetch"]
Collect --> Merge["Merge static + dynamic models"]
Skip --> Merge
Merge --> Dedup["Deduplicate by name+provider"]
Dedup --> Sort["Sort by name"]
Sort --> Update["_modelList = result"]
Update --> End(["Return model list"])
```

**Diagram sources**
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)
- [base-provider.ts:114-178](file://app/lib/modules/llm/base-provider.ts#L114-L178)

**Section sources**
- [manager.ts:17-261](file://app/lib/modules/llm/manager.ts#L17-L261)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)

### Provider Interface Contracts and Configuration Schema
- ProviderInfo extends ProviderMetadata and adds:
  - getDynamicModels?: async function returning ModelInfo[].
  - getModelInstance(options): returns a LanguageModel instance.
- ProviderModelInstanceOptions standardizes inputs across providers:
  - model: string
  - serverEnv?: Record<string, string>
  - apiKeys?: Record<string, string>
  - providerSettings?: Record<string, IProviderSetting>
- ProviderConfig supports:
  - baseUrlKey?: string
  - baseUrl?: string
  - apiTokenKey?: string
- UI-facing types (app/types/model.ts) include:
  - ProviderInfo (staticModels, name, optional getDynamicModels, links/icon)
  - IProviderSetting (enabled, baseUrl, OPENAI_LIKE_API_MODELS)
  - IProviderConfig (ProviderInfo + settings)

These contracts ensure consistent behavior for:
- Resolving base URLs and API tokens from multiple sources (settings, server env, process env, manager env, config defaults).
- Caching dynamic models keyed by relevant environment and settings.
- Creating provider-specific model instances through a unified options shape.

**Section sources**
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [model.ts:1-26](file://app/types/model.ts#L1-L26)
- [base-provider.ts:74-113](file://app/lib/modules/llm/base-provider.ts#L74-L113)

### Provider Metadata Management and Static Models
- provider-metadata.ts centralizes:
  - DEFAULT_PROVIDER_NAME constant.
  - PROVIDER_METADATA map containing per-provider:
    - name
    - getApiKeyLink
    - labelForGetApiKey
    - icon
    - config (baseUrlKey, baseUrl, apiTokenKey)
    - staticModels array of ModelInfo entries
- LLMManager uses PROVIDER_LIST (derived from this metadata) to determine which providers are enabled and to build the initial static model list.

This design allows:
- UI components to render provider links/icons without importing provider SDKs.
- Server-side code to enumerate supported providers and their env var names.

**Section sources**
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)
- [manager.ts:1-15](file://app/lib/modules/llm/manager.ts#L1-L15)

### Implementing Custom Providers and Extending BaseProvider
Patterns demonstrated by existing providers:
- OpenRouterProvider:
  - Implements getDynamicModels by calling provider’s /models endpoint, mapping response to ModelInfo, and applying context window caps.
  - Implements getModelInstance using OpenRouter SDK with resolved apiKey.
- OllamaProvider:
  - Implements getDynamicModels by querying local Ollama /api/tags with timeout and error handling.
  - Implements getModelInstance wrapping the Ollama chat model and injecting num_ctx via middleware.
  - Uses resolveDockerUrl and getDefaultNumCtx to adapt to Docker environments and configurable context size.

Steps to implement a custom provider:
1. Create a class extending BaseProvider and call super(PROVIDER_METADATA.YourProvider).
2. Provide staticModels in metadata (optional).
3. Implement getDynamicModels if your provider supports dynamic discovery; use createTimeoutSignal and handle errors gracefully.
4. Implement getModelInstance(options) to construct the provider’s LanguageModel using resolved baseUrl/apiKey from getProviderBaseUrlAndKey.
5. Export the class from registry.ts so LLMManager can discover it.

Examples of extension points:
- Override resolveDockerUrl behavior via inherited utility.
- Use convertEnvToRecord to normalize serverEnv.
- Leverage getProviderBaseUrlAndKey to unify configuration precedence.
- Use getModelsFromCache/storeDynamicModels for efficient dynamic model caching.

**Section sources**
- [open-router.ts:23-97](file://app/lib/modules/llm/providers/open-router.ts#L23-L97)
- [ollama.ts:32-146](file://app/lib/modules/llm/providers/ollama.ts#L32-L146)
- [base-provider.ts:52-113](file://app/lib/modules/llm/base-provider.ts#L52-L113)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)

### Provider Lifecycle and Initialization Process
- Construction:
  - LLMManager.getInstance(env) constructs the singleton, sets environment via setEnv, and triggers provider discovery.
- Discovery:
  - Iterates over registry exports, instantiates each BaseProvider subclass, checks against ENABLED_PROVIDERS, and registers.
- Registration:
  - Adds provider to internal Map and appends staticModels to the combined model list.
- Runtime:
  - Providers may cache dynamic models keyed by relevant environment/settings.
  - LLMManager.updateModelList refreshes dynamic models respecting cache and filters by enabled providers.

```mermaid
stateDiagram-v2
[*] --> Constructed
Constructed --> Discover : "getInstance(env)"
Discover --> RegisterEnabled : "scan registry"
RegisterEnabled --> Ready : "providers registered"
Ready --> RefreshModels : "updateModelList()"
RefreshModels --> Ready : "models updated"
```

**Diagram sources**
- [manager.ts:23-65](file://app/lib/modules/llm/manager.ts#L23-L65)
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)

**Section sources**
- [manager.ts:23-65](file://app/lib/modules/llm/manager.ts#L23-L65)
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)

### Dynamic Model Discovery Patterns
- Providers implement getDynamicModels to fetch live model lists from remote endpoints or local services.
- LLMManager:
  - Filters providers by enabled state.
  - Checks cache before fetching.
  - Caches results via storeDynamicModels keyed by relevant environment and settings.
  - Merges dynamic and static models, deduplicating by name+provider.
- Error handling:
  - Missing API keys are logged at debug level and skipped.
  - Other errors are logged and result in empty dynamic lists for that provider.

**Section sources**
- [manager.ts:90-161](file://app/lib/modules/llm/manager.ts#L90-L161)
- [base-provider.ts:114-178](file://app/lib/modules/llm/base-provider.ts#L114-L178)
- [open-router.ts:28-71](file://app/lib/modules/llm/providers/open-router.ts#L28-L71)
- [ollama.ts:66-107](file://app/lib/modules/llm/providers/ollama.ts#L66-L107)

## Dependency Analysis
- LLMManager depends on:
  - BaseProvider (for type and shared utilities)
  - Registry (to discover provider classes)
  - Provider Metadata (to determine enabled providers and defaults)
  - Env Store (to propagate environment)
- Providers depend on:
  - BaseProvider (inheritance)
  - Provider Metadata (constructor arguments)
  - External SDKs (e.g., @openrouter/ai-sdk-provider, ollama-ai-provider-v2)
- UI types depend on:
  - ModelInfo and ProviderInfo shapes for settings and display

```mermaid
graph LR
LM["LLMManager"] --> BP["BaseProvider"]
LM --> REG["Registry"]
LM --> META["Provider Metadata"]
LM --> ENV["Env Store"]
ORP["OpenRouterProvider"] --> BP
OLP["OllamaProvider"] --> BP
REG --> ORP
REG --> OLP
UI["UI Types"] --> LM
```

**Diagram sources**
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [base-provider.ts:10-191](file://app/lib/modules/llm/base-provider.ts#L10-L191)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)
- [env.ts:1-10](file://app/lib/modules/llm/env.ts#L1-L10)
- [open-router.ts:1-97](file://app/lib/modules/llm/providers/open-router.ts#L1-L97)
- [ollama.ts:1-146](file://app/lib/modules/llm/providers/ollama.ts#L1-L146)
- [model.ts:1-26](file://app/types/model.ts#L1-L26)

**Section sources**
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1-800](file://app/lib/modules/llm/provider-metadata.ts#L1-L800)
- [base-provider.ts:10-191](file://app/lib/modules/llm/base-provider.ts#L10-L191)
- [env.ts:1-10](file://app/lib/modules/llm/env.ts#L1-L10)
- [open-router.ts:1-97](file://app/lib/modules/llm/providers/open-router.ts#L1-L97)
- [ollama.ts:1-146](file://app/lib/modules/llm/providers/ollama.ts#L1-L146)
- [model.ts:1-26](file://app/types/model.ts#L1-L26)

## Performance Considerations
- Dynamic model caching reduces repeated network calls; cache keys incorporate only relevant environment keys and provider settings.
- Timeout signals prevent hanging requests during model listing.
- Parallel fetching: LLMManager.updateModelList uses Promise.all to fetch dynamic models concurrently across providers.
- Deduplication and sorting ensure stable, predictable model lists.
- Avoid unnecessary re-registration; duplicate provider names are skipped.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing API key:
  - Behavior: Dynamic models are skipped; logs appear at debug level.
  - Resolution: Ensure apiKeys or server environment contains the correct token key for the provider.
- Network timeouts or unreachable endpoints:
  - Behavior: Errors are caught and logged; empty dynamic model lists returned.
  - Resolution: Verify baseUrl, connectivity, and Docker URL rewriting when applicable.
- Provider not registered:
  - Behavior: getProvider returns undefined; default provider fallback applies.
  - Resolution: Confirm provider is included in ENABLED_PROVIDERS and exported from registry.
- Duplicate registration:
  - Behavior: Second registration is skipped with a warning.
  - Resolution: Ensure unique provider names; avoid manual re-registration.

Validation hints from tests:
- All exported classes extend BaseProvider.
- Every provider has a unique name and defined config.
- Default provider is OpenRouter regardless of registration order.
- Manager refreshes cached provider models when credentials change.

**Section sources**
- [manager.ts:67-76](file://app/lib/modules/llm/manager.ts#L67-L76)
- [manager.ts:240-259](file://app/lib/modules/llm/manager.ts#L240-L259)
- [manager.spec.ts:19-170](file://app/lib/modules/llm/manager.spec.ts#L19-L170)
- [registry.spec.ts:5-38](file://app/lib/modules/llm/registry.spec.ts#L5-L38)

## Conclusion
The Provider Abstraction Layer provides a robust, extensible foundation for integrating diverse LLM providers. BaseProvider encapsulates shared logic, LLMManager orchestrates discovery and lifecycle, and the registry pattern simplifies adding new providers. Static and dynamic model discovery, along with metadata-driven configuration, enable flexible and performant model selection across environments. Following the documented patterns ensures consistent behavior, reliable caching, and clear error handling.

[No sources needed since this section summarizes without analyzing specific files]