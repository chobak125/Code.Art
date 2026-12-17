# Custom Provider Development

<cite>
**Referenced Files in This Document**
- [base-provider.ts](file://app/lib/modules/llm/base-provider.ts)
- [types.ts](file://app/lib/modules/llm/types.ts)
- [provider-metadata.ts](file://app/lib/modules/llm/provider-metadata.ts)
- [registry.ts](file://app/lib/modules/llm/registry.ts)
- [manager.ts](file://app/lib/modules/llm/manager.ts)
- [openai.ts](file://app/lib/modules/llm/providers/openai.ts)
- [anthropic.ts](file://app/lib/modules/llm/providers/anthropic.ts)
- [ollama.ts](file://app/lib/modules/llm/providers/ollama.ts)
- [api.llmcall.ts](file://app/routes/api.llmcall.ts)
- [errors.ts](file://app/lib/.server/api/errors.ts)
- [api.chat.ts](file://app/routes/api.chat.ts)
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
This document explains how to develop custom LLM providers for the application. It covers implementing the BaseProvider interface, registering providers with the system, configuring provider metadata and authentication, building API clients, handling streaming responses, supporting tool calling, and applying provider-specific optimizations. It also includes testing strategies, debugging techniques, deployment considerations, and best practices for error handling, retries, and resource management.

## Project Structure
The provider subsystem is organized under app/lib/modules/llm:
- base-provider.ts defines the abstract BaseProvider contract and shared utilities for environment resolution, Docker URL rewriting, timeouts, and dynamic model caching.
- types.ts defines core data structures such as ModelInfo, ProviderMetadata, ProviderConfig, and ProviderModelInstanceOptions.
- provider-metadata.ts declares provider configuration, static models, and default endpoints.
- registry.ts exports all provider classes so they can be discovered and registered.
- manager.ts implements LLMManager, which discovers, registers, caches, and exposes providers and their models.
- providers/ contains concrete provider implementations (OpenAI, Anthropic, Ollama, etc.).
- Routes and server utilities handle streaming, token-limit errors, and safe error messages.

```mermaid
graph TB
subgraph "LLM Module"
BP["BaseProvider<br/>base-provider.ts"]
T["Types<br/>types.ts"]
PM["Provider Metadata<br/>provider-metadata.ts"]
REG["Registry<br/>registry.ts"]
MGR["LLMManager<br/>manager.ts"]
OA["OpenAI Provider<br/>providers/openai.ts"]
AN["Anthropic Provider<br/>providers/anthropic.ts"]
OL["Ollama Provider<br/>providers/ollama.ts"]
end
subgraph "Routes & Server"
ALC["api.llmcall.ts"]
AC["api.chat.ts"]
ERR["errors.ts"]
end
PM --> BP
T --> BP
REG --> MGR
OA --> MGR
AN --> MGR
OL --> MGR
MGR --> ALC
ALC --> ERR
AC --> ERR
```

**Diagram sources**
- [base-provider.ts:10-179](file://app/lib/modules/llm/base-provider.ts#L10-L179)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [provider-metadata.ts:1-1121](file://app/lib/modules/llm/provider-metadata.ts#L1-L1121)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [openai.ts:1-137](file://app/lib/modules/llm/providers/openai.ts#L1-L137)
- [anthropic.ts:1-114](file://app/lib/modules/llm/providers/anthropic.ts#L1-L114)
- [ollama.ts:1-146](file://app/lib/modules/llm/providers/ollama.ts#L1-L146)
- [api.llmcall.ts:288-313](file://app/routes/api.llmcall.ts#L288-L313)
- [api.chat.ts:253-291](file://app/routes/api.chat.ts#L253-L291)
- [errors.ts:299-342](file://app/lib/.server/api/errors.ts#L299-L342)

**Section sources**
- [base-provider.ts:10-179](file://app/lib/modules/llm/base-provider.ts#L10-L179)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [provider-metadata.ts:1-1121](file://app/lib/modules/llm/provider-metadata.ts#L1-L1121)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)

## Core Components
- BaseProvider: Abstract class that every provider must extend. It provides:
  - name, staticModels, config, optional getApiKeyLink/labelForGetApiKey/icon
  - Environment resolution via getProviderBaseUrlAndKey
  - Docker URL rewriting via resolveDockerUrl
  - Timeout signals via createTimeoutSignal
  - Dynamic model caching helpers: getDynamicModelsCacheKey, storeDynamicModels, getModelsFromCache
  - Optional getDynamicModels and required getModelInstance
- Types:
  - ModelInfo: model name, label, provider, maxTokenAllowed, optional maxCompletionTokens, pricing
  - ProviderMetadata: provider name, staticModels, config, UI hints
  - ProviderConfig: baseUrlKey, baseUrl, apiTokenKey
  - ProviderModelInstanceOptions: unified options for getModelInstance
- Provider Metadata: Centralized configuration for each provider including base URLs, env keys, and static models.
- Registry: Exports all provider classes; used by LLMManager to discover and register them.
- LLMManager: Singleton that:
  - Discovers exported classes extending BaseProvider
  - Registers only enabled providers from PROVIDER_LIST
  - Aggregates static and dynamic models with caching
  - Provides getProvider, getAllProviders, getModelList, getDefaultProvider

**Section sources**
- [base-provider.ts:10-179](file://app/lib/modules/llm/base-provider.ts#L10-L179)
- [types.ts:1-67](file://app/lib/modules/llm/types.ts#L1-L67)
- [provider-metadata.ts:1-1121](file://app/lib/modules/llm/provider-metadata.ts#L1-L1121)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)

## Architecture Overview
The provider architecture follows a clear separation of concerns:
- Providers implement BaseProvider and declare metadata in provider-metadata.ts.
- LLMManager auto-discovers providers via registry.ts and registers them if enabled.
- Models are aggregated from static definitions and dynamic discovery APIs.
- Routes call into providers through LLMManager and stream responses safely.

```mermaid
classDiagram
class BaseProvider {
+string name
+ModelInfo[] staticModels
+ProviderConfig config
+getProviderBaseUrlAndKey(options)
+resolveDockerUrl(baseUrl, serverEnv) string
+createTimeoutSignal(ms) AbortSignal
+getDynamicModels(apiKeys, settings, serverEnv) Promise~ModelInfo[]~
+getModelInstance(options) LanguageModel
}
class OpenAIProvider
class AnthropicProvider
class OllamaProvider
class LLMManager {
+registerProvider(provider)
+getProvider(name) BaseProvider
+getAllProviders() BaseProvider[]
+getModelList() ModelInfo[]
+updateModelList(options) Promise~ModelInfo[]~
+getDefaultProvider() BaseProvider
}
BaseProvider <|-- OpenAIProvider
BaseProvider <|-- AnthropicProvider
BaseProvider <|-- OllamaProvider
LLMManager --> BaseProvider : "manages"
```

**Diagram sources**
- [base-provider.ts:10-179](file://app/lib/modules/llm/base-provider.ts#L10-L179)
- [openai.ts:16-137](file://app/lib/modules/llm/providers/openai.ts#L16-L137)
- [anthropic.ts:8-114](file://app/lib/modules/llm/providers/anthropic.ts#L8-L114)
- [ollama.ts:32-146](file://app/lib/modules/llm/providers/ollama.ts#L32-L146)
- [manager.ts:17-261](file://app/lib/modules/llm/manager.ts#L17-L261)

## Detailed Component Analysis

### Implementing BaseProvider
To add a new provider:
- Create a class extending BaseProvider and pass PROVIDER_METADATA entry in constructor.
- Implement getModelInstance to return a LanguageModel using the provider SDK or an OpenAI-compatible client.
- Optionally implement getDynamicModels to fetch live model lists from the provider’s API.
- Use getProviderBaseUrlAndKey to resolve baseUrl and apiKey from multiple sources (settings, serverEnv, process.env, manager env).
- Use resolveDockerUrl when running inside Docker to rewrite localhost/127.0.0.1 to host.docker.internal.
- Use createTimeoutSignal for network calls to avoid hanging requests.

```mermaid
flowchart TD
Start(["Implement Provider"]) --> Meta["Add Provider Metadata<br/>provider-metadata.ts"]
Meta --> Class["Create Provider Class<br/>extends BaseProvider"]
Class --> GetMI["Implement getModelInstance"]
Class --> GetDM{"Need dynamic models?"}
GetDM --> |Yes| DM["Implement getDynamicModels"]
GetDM --> |No| SkipDM["Skip"]
DM --> Reg["Register via registry.ts"]
SkipDM --> Reg
Reg --> Test["Test with LLMManager.updateModelList"]
Test --> Done(["Ready"])
```

**Section sources**
- [base-provider.ts:10-179](file://app/lib/modules/llm/base-provider.ts#L10-L179)
- [provider-metadata.ts:1-1121](file://app/lib/modules/llm/provider-metadata.ts#L1-L1121)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [manager.ts:44-76](file://app/lib/modules/llm/manager.ts#L44-L76)

### Provider Configuration Schemas
Each provider’s metadata includes:
- name: unique identifier
- staticModels: array of ModelInfo
- config:
  - baseUrlKey: environment variable key for base URL override
  - baseUrl: default base URL
  - apiTokenKey: environment variable key for API token
- Optional UI fields: getApiKeyLink, labelForGetApiKey, icon

Examples:
- OpenAI uses OPENAI_API_KEY and https://api.openai.com/v1
- Anthropic uses ANTHROPIC_API_KEY and https://api.anthropic.com/v1
- Ollama uses OLLAMA_API_BASE_URL and defaults to http://127.0.0.1:11434

**Section sources**
- [provider-metadata.ts:61-122](file://app/lib/modules/llm/provider-metadata.ts#L61-L122)
- [provider-metadata.ts:863-947](file://app/lib/modules/llm/provider-metadata.ts#L863-L947)
- [provider-metadata.ts:835-850](file://app/lib/modules/llm/provider-metadata.ts#L835-L850)

### Authentication Handling
Authentication is resolved consistently across providers:
- Priority order: per-call apiKeys[name], serverEnv[key], process.env[key], manager env[key]
- For providers without a base URL requirement, defaultBaseUrlKey can be empty
- For providers requiring a base URL, set baseUrlKey and/or baseUrl in metadata

```mermaid
sequenceDiagram
participant Caller as "Caller"
participant Prov as "Provider"
participant Env as "Environment Resolution"
participant API as "Provider API"
Caller->>Prov : getModelInstance({model, apiKeys, providerSettings, serverEnv})
Prov->>Env : getProviderBaseUrlAndKey({defaultBaseUrlKey, defaultApiTokenKey})
Env-->>Prov : {baseUrl, apiKey}
Prov->>API : chat(model) with headers/auth
API-->>Prov : LanguageModel
Prov-->>Caller : LanguageModel
```

**Diagram sources**
- [base-provider.ts:74-113](file://app/lib/modules/llm/base-provider.ts#L74-L113)
- [openai.ts:111-137](file://app/lib/modules/llm/providers/openai.ts#L111-L137)
- [anthropic.ts:96-114](file://app/lib/modules/llm/providers/anthropic.ts#L96-L114)

**Section sources**
- [base-provider.ts:74-113](file://app/lib/modules/llm/base-provider.ts#L74-L113)
- [openai.ts:21-36](file://app/lib/modules/llm/providers/openai.ts#L21-L36)
- [anthropic.ts:13-28](file://app/lib/modules/llm/providers/anthropic.ts#L13-L28)

### API Client Implementation Patterns
- OpenAI: Uses @ai-sdk/openai.createOpenAI; supports Responses API for codex-only models; filters dynamic models by id prefixes and maps context windows and completion limits.
- Anthropic: Uses @ai-sdk/anthropic.createAnthropic; sets anthropic-version header; maps max_tokens to context window and computes maxCompletionTokens per model family.
- Ollama: Uses ollama-ai-provider-v2.createOllama; wraps language model with middleware to inject num_ctx; resolves baseUrl with Docker rewriting and timeout signal for /api/tags.

```mermaid
sequenceDiagram
participant LM as "Language Model"
participant OA as "OpenAI Provider"
participant AN as "Anthropic Provider"
participant OL as "Ollama Provider"
LM->>OA : getModelInstance({model,...})
OA-->>LM : openai.chat(model) or openai.responses(model)
LM->>AN : getModelInstance({model,...})
AN-->>LM : anthropic(model)
LM->>OL : getModelInstance({model,...})
OL-->>LM : wrapLanguageModel(ollama.chat(model), middleware)
```

**Diagram sources**
- [openai.ts:111-137](file://app/lib/modules/llm/providers/openai.ts#L111-L137)
- [anthropic.ts:96-114](file://app/lib/modules/llm/providers/anthropic.ts#L96-L114)
- [ollama.ts:109-146](file://app/lib/modules/llm/providers/ollama.ts#L109-L146)

**Section sources**
- [openai.ts:21-137](file://app/lib/modules/llm/providers/openai.ts#L21-L137)
- [anthropic.ts:13-114](file://app/lib/modules/llm/providers/anthropic.ts#L13-L114)
- [ollama.ts:32-146](file://app/lib/modules/llm/providers/ollama.ts#L32-L146)

### Streaming Responses
Streaming is handled at the route layer:
- api.llmcall.ts returns JSON for non-streaming and handles token-limit failures with actionable 400 errors.
- api.chat.ts logs streaming provider errors safely (only type, not full diagnostic) and writes progress annotations.
- errors.ts provides safe message mapping and token-limit detection to prevent leaking credentials.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.chat.ts"
participant Prov as "Provider"
participant Err as "errors.ts"
Client->>Route : POST chat (stream)
Route->>Prov : getModelInstance(...).stream()
Prov-->>Route : chunks
Route->>Err : mapError(chunk.error)
Err-->>Route : safeMessage
Route-->>Client : text/event-stream with safe messages
```

**Diagram sources**
- [api.chat.ts:253-291](file://app/routes/api.chat.ts#L253-L291)
- [errors.ts:299-342](file://app/lib/.server/api/errors.ts#L299-L342)

**Section sources**
- [api.llmcall.ts:288-313](file://app/routes/api.llmcall.ts#L288-L313)
- [api.chat.ts:253-291](file://app/routes/api.chat.ts#L253-L291)
- [errors.ts:299-342](file://app/lib/.server/api/errors.ts#L299-L342)

### Tool Calling Support
Tool calling support depends on the underlying provider SDKs and the LanguageModel abstraction:
- OpenAI and Anthropic providers return LanguageModel instances created via their respective SDKs, which integrate with the AI SDK’s tool-calling pipeline.
- Ollama wraps its chat model with middleware to inject generation parameters; tool calling behavior is inherited from the wrapped model.

Best practice:
- Ensure your provider’s getModelInstance returns a fully configured LanguageModel instance.
- Avoid overriding tool-related behavior unless necessary; rely on SDK capabilities.

**Section sources**
- [openai.ts:111-137](file://app/lib/modules/llm/providers/openai.ts#L111-L137)
- [anthropic.ts:96-114](file://app/lib/modules/llm/providers/anthropic.ts#L96-L114)
- [ollama.ts:109-146](file://app/lib/modules/llm/providers/ollama.ts#L109-L146)

### Provider-Specific Optimizations
- OpenAI:
  - Filters dynamic models by id prefixes and maps accurate context windows and completion limits.
  - Detects Responses-API-only models and routes accordingly.
- Anthropic:
  - Sets anthropic-version header and beta flags for extended output tokens.
  - Maps max_tokens to context window and applies model-family-specific completion limits.
- Ollama:
  - Resolves baseUrl with Docker rewriting and timeout signals.
  - Injects num_ctx via middleware to control context size per request.

**Section sources**
- [openai.ts:21-137](file://app/lib/modules/llm/providers/openai.ts#L21-L137)
- [anthropic.ts:13-114](file://app/lib/modules/llm/providers/anthropic.ts#L13-L114)
- [ollama.ts:32-146](file://app/lib/modules/llm/providers/ollama.ts#L32-L146)

### Registering Providers with the System
- Add your provider class to registry.ts exports.
- Ensure PROVIDER_LIST includes your provider name to enable it in the model picker.
- LLMManager scans registry.ts, instantiates classes extending BaseProvider, and registers them if enabled.

```mermaid
flowchart TD
A["Export Provider Class<br/>registry.ts"] --> B["Add Name to PROVIDER_LIST<br/>provider-metadata.ts"]
B --> C["LLMManager._registerProvidersFromDirectory()"]
C --> D{"Enabled?"}
D --> |Yes| E["registerProvider(provider)"]
D --> |No| F["Skip"]
E --> G["Aggregates staticModels"]
```

**Diagram sources**
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1120-1121](file://app/lib/modules/llm/provider-metadata.ts#L1120-L1121)
- [manager.ts:44-76](file://app/lib/modules/llm/manager.ts#L44-L76)

**Section sources**
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [provider-metadata.ts:1120-1121](file://app/lib/modules/llm/provider-metadata.ts#L1120-L1121)
- [manager.ts:44-76](file://app/lib/modules/llm/manager.ts#L44-L76)

### Testing Strategies for Custom Providers
- Unit tests should verify:
  - Provider class extends BaseProvider
  - Unique names and defined config
  - Static models presence and uniqueness
  - Dynamic models retrieval and caching behavior
- Integration tests should validate:
  - LLMManager.registerProvider deduplicates providers
  - getModelList aggregates static and dynamic models
  - getDefaultProvider prefers OpenRouter when available

**Section sources**
- [registry.spec.ts:1-38](file://app/lib/modules/llm/registry.spec.ts#L1-L38)
- [manager.spec.ts:98-170](file://app/lib/modules/llm/manager.spec.ts#L98-L170)

### Debugging Techniques
- Use logger to capture provider registration and dynamic model counts.
- Leverage createTimeoutSignal to detect unresponsive providers.
- Inspect environment resolution via getProviderBaseUrlAndKey to confirm baseUrl and apiKey precedence.
- In Docker environments, verify resolveDockerUrl rewrites localhost/127.0.0.1 correctly.

**Section sources**
- [manager.ts:44-76](file://app/lib/modules/llm/manager.ts#L44-L76)
- [base-provider.ts:56-72](file://app/lib/modules/llm/base-provider.ts#L56-L72)
- [base-provider.ts:74-113](file://app/lib/modules/llm/base-provider.ts#L74-L113)

### Deployment Considerations
- Configure environment variables for baseUrlKey and apiTokenKey per provider.
- For local development, ensure OLLAMA_API_BASE_URL points to a reachable endpoint.
- In Docker deployments, RUNNING_IN_DOCKER triggers URL rewriting for localhost-based providers.
- Use server-side key storage where supported and invalidate caches after updates.

**Section sources**
- [provider-metadata.ts:835-850](file://app/lib/modules/llm/provider-metadata.ts#L835-L850)
- [base-provider.ts:56-72](file://app/lib/modules/llm/base-provider.ts#L56-L72)

## Dependency Analysis
Providers depend on:
- BaseProvider for shared utilities and contracts
- Provider metadata for configuration and static models
- Registry for export and discovery
- LLMManager for lifecycle and aggregation

```mermaid
graph LR
PM["provider-metadata.ts"] --> BP["base-provider.ts"]
REG["registry.ts"] --> MGR["manager.ts"]
OA["openai.ts"] --> MGR
AN["anthropic.ts"] --> MGR
OL["ollama.ts"] --> MGR
MGR --> ALC["api.llmcall.ts"]
ALC --> ERR["errors.ts"]
```

**Diagram sources**
- [provider-metadata.ts:1-1121](file://app/lib/modules/llm/provider-metadata.ts#L1-L1121)
- [base-provider.ts:10-179](file://app/lib/modules/llm/base-provider.ts#L10-L179)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [openai.ts:1-137](file://app/lib/modules/llm/providers/openai.ts#L1-L137)
- [anthropic.ts:1-114](file://app/lib/modules/llm/providers/anthropic.ts#L1-L114)
- [ollama.ts:1-146](file://app/lib/modules/llm/providers/ollama.ts#L1-L146)
- [api.llmcall.ts:288-313](file://app/routes/api.llmcall.ts#L288-L313)
- [errors.ts:299-342](file://app/lib/.server/api/errors.ts#L299-L342)

**Section sources**
- [manager.ts:1-261](file://app/lib/modules/llm/manager.ts#L1-L261)
- [registry.ts:1-48](file://app/lib/modules/llm/registry.ts#L1-L48)

## Performance Considerations
- Cache dynamic models per provider using getDynamicModelsCacheKey and storeDynamicModels to reduce repeated API calls.
- Use createTimeoutSignal to prevent long-hanging model listing requests.
- Filter dynamic models aggressively (e.g., by id prefixes) to minimize payload processing.
- Prefer static models for stable, frequently used models to avoid network overhead.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing API key:
  - Ensure apiTokenKey is set in metadata and environment.
  - Verify getProviderBaseUrlAndKey resolves apiKey from the correct source.
- Token limit exceeded:
  - Use toTokenLimitError to return actionable 400 responses.
  - Reduce prompt size or select a model with higher limits.
- Streaming provider errors:
  - Log only error type, not full diagnostics, to avoid leaking credentials.
  - Map errors via safe message utilities.
- Ollama unreachable:
  - Check baseUrl and RUNNING_IN_DOCKER settings.
  - Use createTimeoutSignal and handle TimeoutError gracefully.

**Section sources**
- [errors.ts:299-342](file://app/lib/.server/api/errors.ts#L299-L342)
- [api.llmcall.ts:288-313](file://app/routes/api.llmcall.ts#L288-L313)
- [ollama.ts:66-107](file://app/lib/modules/llm/providers/ollama.ts#L66-L107)

## Conclusion
Custom provider development in this codebase centers on implementing BaseProvider, declaring metadata, and registering providers through registry.ts and LLMManager. Authentication, environment resolution, and Docker URL rewriting are standardized. Streaming and tool calling leverage the AI SDK abstractions. Robust error handling, caching, and timeouts ensure reliability. Follow the patterns shown in OpenAI, Anthropic, and Ollama implementations to build high-quality, maintainable providers.

[No sources needed since this section summarizes without analyzing specific files]