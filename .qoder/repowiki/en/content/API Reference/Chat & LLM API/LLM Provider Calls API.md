# LLM Provider Calls API

<cite>
**Referenced Files in This Document**
- [api.llmcall.ts](file://app/routes/api.llmcall.ts)
- [schemas.ts](file://app/lib/.server/api/schemas.ts)
- [errors.ts](file://app/lib/.server/api/errors.ts)
- [types.ts](file://app/lib/modules/llm/types.ts)
- [provider-metadata.ts](file://app/lib/modules/llm/provider-metadata.ts)
- [stream-text.ts](file://app/lib/.server/llm/stream-text.ts)
- [llmcall-response.ts](file://app\lib\.server\llm\llmcall-response.ts)
- [pricing.ts](file://app/lib/.server/billing/pricing.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [security.ts](file://app/lib/security.ts)
- [google.ts](file://app/lib/modules/llm/providers/google.ts)
- [anthropic.ts](file://app/lib/modules/llm/providers/anthropic.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Endpoint Overview](#endpoint-overview)
3. [Request Schema](#request-schema)
4. [Supported Providers and Models](#supported-providers-and-models)
5. [Authentication and API Key Management](#authentication-and-api-key-management)
6. [Rate Limiting and Security](#rate-limiting-and-security)
7. [Streaming vs Non-Streaming Responses](#streaming-vs-non-streaming-responses)
8. [Token Usage Tracking and Cost Estimation](#token-usage-tracking-and-cost-estimation)
9. [Error Handling and Response Codes](#error-handling-and-response-codes)
10. [Provider-Specific Parameters](#provider-specific-parameters)
11. [Examples](#examples)
12. [Troubleshooting Guide](#troubleshooting-guide)

## Introduction

The `/api/llmcall` endpoint provides a unified interface for making direct calls to Large Language Model (LLM) providers. This API allows developers to send raw text prompts to various AI providers including OpenAI, Anthropic, Google, and others, with support for both streaming and non-streaming responses. The endpoint handles authentication, rate limiting, token validation, and cost tracking automatically.

This documentation covers the complete API specification, supported providers, authentication methods, error handling, and best practices for integrating with different LLM providers.

## Endpoint Overview

The `/api/llmcall` endpoint accepts POST requests with JSON payloads containing provider configuration, model selection, and message content. It supports both immediate responses and real-time streaming for long-running operations.

```mermaid
sequenceDiagram
participant Client as "Client Application"
participant API as "/api/llmcall"
participant Guard as "Security Guard"
participant Manager as "LLMManager"
participant Provider as "LLM Provider"
Client->>API : POST /api/llmcall
API->>Guard : Validate request & authenticate
Guard-->>API : Authenticated request
API->>Manager : Resolve provider & model
Manager-->>API : Provider instance
API->>Provider : Send LLM request
Provider-->>API : Response or stream
API-->>Client : JSON response or SSE stream
Note over API,Provider : Token usage tracked for billing
```

**Diagram sources**
- [api.llmcall.ts:81-313](file://app/routes/api.llmcall.ts#L81-L313)
- [stream-text.ts:79-508](file://app/lib/.server/llm/stream-text.ts#L79-L508)

## Request Schema

The endpoint accepts a JSON body with the following validated schema:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `system` | string | Optional | System prompt that sets context and behavior instructions |
| `message` | string | Yes | User message/prompt to process (max 1,000,000 chars) |
| `model` | string | Yes | Model identifier (max 256 chars) |
| `provider` | object | Yes | Provider configuration object |
| `streamOutput` | boolean | Optional | Enable streaming response (default: false) |

### Provider Object Structure

The `provider` field must contain at least the `name` property:

```json
{
  "provider": {
    "name": "OpenAI"
  }
}
```

### Request Limits

- Maximum body size: 1 MB (`MAX_LLMCALL_BODY_BYTES`)
- Maximum message length: 1,000,000 characters
- Maximum model name length: 256 characters
- Maximum provider name length: 128 characters

**Section sources**
- [schemas.ts:232-241](file://app/lib/.server/api/schemas.ts#L232-L241)
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)

## Supported Providers and Models

The system supports multiple LLM providers through a unified interface. Each provider has specific models, capabilities, and configuration requirements.

### Available Providers

| Provider | Default Models | API Key Environment Variable | Base URL |
|----------|---------------|------------------------------|----------|
| **OpenAI** | gpt-4o, gpt-4-turbo, o1-preview | `OPENAI_API_KEY` | https://api.openai.com/v1 |
| **Anthropic** | claude-3-opus-20240229, claude-3-sonnet-20240229 | `ANTHROPIC_API_KEY` | https://api.anthropic.com/v1 |
| **Google** | gemini-1.5-pro-latest, gemini-1.5-flash-latest | `GOOGLE_GENERATIVE_AI_API_KEY` | https://generativelanguage.googleapis.com |
| **Groq** | llama-3.1-8b-instant, mixtral-8x7b-32768 | `GROQ_API_KEY` | https://api.groq.com/openai/v1 |
| **Cerebras** | qwen3-coder-480b, llama3.1-8b | `CEREBRAS_API_KEY` | https://api.cerebras.ai/v1 |
| **Deepseek** | deepseek-v4-pro, deepseek-chat | `DEEPSEEK_API_KEY` | https://api.deepseek.com |
| **Fireworks** | accounts/fireworks/models/* | `FIREWORKS_API_KEY` | https://api.fireworks.ai/v1 |
| **GitHub** | openai/gpt-4o, deepseek/deepseek-r1 | `GITHUB_API_KEY` | https://models.github.ai/inference |
| **HuggingFace** | Qwen/Qwen2.5-Coder-32B-Instruct | `HuggingFace_API_KEY` | https://api-inference.huggingface.co/v1 |
| **Hyperbolic** | Qwen/Qwen2.5-Coder-32B-Instruct | `HYPERBOLIC_API_KEY` | https://api.hyperbolic.xyz/v1 |
| **LMStudio** | Local models | `LMSTUDIO_API_BASE_URL` | http://localhost:1234/ |
| **Mistral** | mistral-large-latest, codestral-latest | `MISTRAL_API_KEY` | https://api.mistral.ai/v1 |
| **Moonshot** | moonshot-v1-8k, moonshot-v1-32k | `MOONSHOT_API_KEY` | https://api.moonshot.cn/v1 |

### Model Selection Strategy

The system supports automatic model routing when using the special `AUTO_MODEL_ID` value. When this is specified, the system automatically selects the most appropriate model based on task complexity and available resources.

```mermaid
flowchart TD
Start([Model Selection]) --> CheckAuto{"model === AUTO_MODEL_ID?"}
CheckAuto --> |Yes| GetModels["Get available models"]
CheckAuto --> |No| UseSpecified["Use specified model"]
GetModels --> RouteTask["Route task to model"]
RouteTask --> SelectBest["Select best model for task"]
SelectBest --> ValidateModel{"Model valid?"}
UseSpecified --> ValidateModel
ValidateModel --> |Yes| Proceed["Proceed with request"]
ValidateModel --> |No| Error["Return error"]
Proceed --> End([Complete])
Error --> End
```

**Diagram sources**
- [api.llmcall.ts:103-121](file://app/routes/api.llmcall.ts#L103-L121)

**Section sources**
- [provider-metadata.ts:6-800](file://app/lib/modules/llm/provider-metadata.ts#L6-L800)
- [types.ts:4-21](file://app/lib/modules/llm/types.ts#L4-L21)

## Authentication and API Key Management

Authentication is handled through environment variables and secure key management. The system validates API keys and provides appropriate error messages without exposing sensitive information.

### API Key Configuration

Each provider requires an API key configured through environment variables:

```bash
# Example environment configuration
export OPENAI_API_KEY="sk-..."
export ANTHROPIC_API_KEY="sk-ant-..."
export GOOGLE_GENERATIVE_AI_API_KEY="AIza..."
```

### Key Validation

The system performs basic validation on API keys to ensure they meet minimum requirements:

| Provider | Minimum Length | Format Validation |
|----------|---------------|-------------------|
| Anthropic | 50 characters | Must not contain 'your_' or 'here' |
| OpenAI | 50 characters | Must not contain 'your_' or 'here' |
| Groq | 50 characters | Must not contain 'your_' or 'here' |
| Google | 30 characters | Must not contain 'your_' or 'here' |
| GitHub | 30 characters | Must not contain 'your_' or 'here' |
| Netlify | 30 characters | Must not contain 'your_' or 'here' |

### Security Features

- **Key Sanitization**: API keys are never logged or exposed in error messages
- **Format Validation**: Basic format checking prevents obvious misconfigurations
- **Secure Storage**: Keys are stored in environment variables, not in code or logs
- **Provider Isolation**: Each provider's keys are isolated from others

**Section sources**
- [security.ts:185-203](file://app/lib/security.ts#L185-L203)
- [google.ts:18-28](file://app/lib/modules/llm/providers/google.ts#L18-L28)
- [anthropic.ts:18-28](file://app/lib/modules/llm/providers/anthropic.ts#L18-L28)

## Rate Limiting and Security

The API implements comprehensive rate limiting and security measures to protect against abuse and ensure fair usage.

### Rate Limit Rules

| Dimension | Window | Max Requests | Notes |
|-----------|--------|--------------|-------|
| IP-based | 15 minutes | 100 | Per IP address |
| Owner-based | Custom | Configurable | Per user account |
| Model-based | Custom | Configurable | Per model type |
| Endpoint-specific | Custom | Configurable | Per API endpoint |

### Security Headers

All responses include security headers:

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Cache-Control: no-cache` (for streaming responses)

### Request Validation

The system validates all incoming requests before processing:

1. **Body Size**: Maximum 1 MB for llmcall requests
2. **Schema Validation**: All fields must match expected types and formats
3. **Provider Validation**: Only supported providers are accepted
4. **Model Validation**: Models must exist for the specified provider

```mermaid
flowchart TD
Request[Incoming Request] --> ValidateSize{Body size < 1MB?}
ValidateSize --> |No| Reject413[413 Payload Too Large]
ValidateSize --> |Yes| ValidateSchema{Schema valid?}
ValidateSchema --> |No| Reject400[400 Invalid Request]
ValidateSchema --> |Yes| ValidateProvider{Provider supported?}
ValidateProvider --> |No| Reject400
ValidateProvider --> |Yes| ValidateModel{Model exists?}
ValidateModel --> |No| Reject400
ValidateModel --> |Yes| Process[Process Request]
Process --> Success[200 OK]
```

**Diagram sources**
- [schemas.ts:17-45](file://app/lib/.server/api/schemas.ts#L17-L45)
- [api.llmcall.ts:91-97](file://app/routes/api.llmcall.ts#L91-L97)

**Section sources**
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)
- [rate-limit.ts:315-332](file://app/lib/.server/api/rate-limit.ts#L315-L332)

## Streaming vs Non-Streaming Responses

The API supports both immediate and streaming responses depending on the `streamOutput` parameter.

### Non-Streaming Mode (Default)

When `streamOutput` is `false` or omitted, the API returns a complete JSON response after processing:

```json
{
  "text": "Complete response text...",
  "reasoning": null,
  "finishReason": "stop",
  "usage": {
    "inputTokens": 15,
    "outputTokens": 45,
    "totalTokens": 60
  }
}
```

### Streaming Mode

When `streamOutput` is `true`, the API returns a text stream using Server-Sent Events (SSE):

```javascript
// Client-side streaming example
const response = await fetch('/api/llmcall', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    message: "Your prompt here",
    provider: { name: "OpenAI" },
    model: "gpt-4o",
    streamOutput: true
  })
});

const reader = response.body.getReader();
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  console.log(new TextDecoder().decode(value));
}
```

### Streaming Benefits

- **Real-time feedback**: Users see responses as they're generated
- **Better UX**: Immediate visual feedback during long operations
- **Progress indication**: Can show progress indicators while waiting
- **Memory efficiency**: Processes chunks instead of loading entire response

### Streaming Considerations

- Requires client-side streaming support
- Network interruptions may require reconnection logic
- Error handling differs from non-streaming mode
- Token usage tracking occurs after completion

**Section sources**
- [api.llmcall.ts:138-184](file://app/routes/api.llmcall.ts#L138-L184)
- [stream-text.ts:79-508](file://app/lib/.server/llm/stream-text.ts#L79-L508)

## Token Usage Tracking and Cost Estimation

The system tracks token usage for billing and cost estimation purposes. Token counts are automatically calculated and included in responses.

### Token Usage Structure

Every response includes detailed token usage information:

| Field | Description | Example |
|-------|-------------|---------|
| `promptTokens` | Tokens used in the input prompt | 15 |
| `completionTokens` | Tokens generated in the response | 45 |
| `totalTokens` | Sum of prompt and completion tokens | 60 |

### Cost Calculation

Cost estimation uses a weighted scoring system based on model tiers:

```mermaid
flowchart TD
Usage[Token Usage] --> CalculateWeighted["Calculate weighted tokens"]
CalculateWeighted --> ApplyMultiplier["Apply model multiplier"]
ApplyMultiplier --> EstimateCost["Estimate cost"]
EstimateCost --> ReturnResult[Return cost estimate]
subgraph "Model Multipliers"
Opus["Opus: 4.0x"]
Sonnet["Sonnet/GPT-4o: 2.5x"]
Flash["Flash/Mistral: 1.5x"]
Mini["Mini/Local: 0.7x"]
end
```

**Diagram sources**
- [pricing.ts:9-27](file://app/lib/.server/billing/pricing.ts#L9-L27)

### Pricing Tiers

| Tier | Examples | Multiplier |
|------|----------|------------|
| Premium | Claude Opus, GPT-4 | 4.0x |
| High-end | Claude Sonnet, GPT-4o | 2.5x |
| Mid-range | Gemini Pro, Mistral Large | 1.5x |
| Budget | Haiku, Flash, Local models | 0.7x |

### Usage Tracking Flow

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "LLM Call API"
participant Provider as "LLM Provider"
participant Billing as "Billing System"
Client->>API : Request with streamOutput=true
API->>Provider : Stream request
Provider-->>API : Stream chunks + usage
API->>Billing : Track token usage
Billing-->>API : Confirm tracking
API-->>Client : Stream response
Note over API,Billing : Final usage settled after completion
```

**Diagram sources**
- [api.llmcall.ts:143-149](file://app/routes/api.llmcall.ts#L143-L149)
- [api.llmcall.ts:282-286](file://app/routes/api.llmcall.ts#L282-L286)

**Section sources**
- [pricing.ts:1-40](file://app/lib/.server/billing/pricing.ts#L1-L40)
- [llmcall-response.ts:1-36](file://app/lib/.server/llm/llmcall-response.ts#L1-L36)

## Error Handling and Response Codes

The API provides comprehensive error handling with specific status codes and descriptive messages.

### HTTP Status Codes

| Code | Meaning | Common Causes |
|------|---------|---------------|
| 200 | Success | Request processed successfully |
| 400 | Bad Request | Invalid parameters, unknown model/provider |
| 401 | Unauthorized | Missing or invalid API key |
| 408 | Request Timeout | Request body timed out |
| 413 | Payload Too Large | Request exceeds size limits |
| 429 | Rate Limited | Too many requests |
| 499 | Client Closed | Request cancelled by client |
| 500 | Internal Server Error | Unexpected server error |

### Error Response Structure

All errors follow a consistent structure:

```json
{
  "error": true,
  "message": "Descriptive error message",
  "statusCode": 400,
  "isRetryable": false,
  "provider": "OpenAI"
}
```

### Common Error Scenarios

#### Token Limit Exceeded
```json
{
  "error": true,
  "message": "Token limit exceeded. Try reducing your request size or using a model with higher token limits.",
  "statusCode": 400,
  "isRetryable": false,
  "provider": "OpenAI"
}
```

#### Missing API Key
```json
{
  "error": true,
  "message": "Invalid or missing API key",
  "statusCode": 401,
  "isRetryable": false,
  "provider": "Anthropic"
}
```

#### Unknown Model
```json
{
  "error": true,
  "message": "Model \"invalid-model\" is not available for this provider.",
  "statusCode": 400,
  "isRetryable": false,
  "provider": "Google"
}
```

### Error Categories

The system categorizes errors into specific types for better handling:

- **Validation Errors**: Invalid request parameters
- **Authentication Errors**: Missing or invalid credentials
- **Rate Limiting**: Too many requests
- **Token Limit**: Context window exceeded
- **Network Errors**: Connection issues
- **Provider Errors**: Upstream service failures

**Section sources**
- [errors.ts:20-70](file://app/lib/.server/api/errors.ts#L20-L70)
- [errors.ts:123-134](file://app/lib/.server/api/errors.ts#L123-L134)
- [errors.ts:323-334](file://app/lib/.server/api/errors.ts#L323-L334)

## Provider-Specific Parameters

Different providers support various parameters that can be customized for optimal performance.

### Temperature Settings

Temperature controls randomness in model output:

- **Low temperature (0.1-0.3)**: More deterministic, focused responses
- **Medium temperature (0.5-0.7)**: Balanced creativity and accuracy
- **High temperature (0.8-1.0)**: More creative, diverse responses

Note: Some reasoning models require temperature to be set to exactly 1.0.

### Model-Specific Parameters

| Parameter | Description | Supported By |
|-----------|-------------|--------------|
| `temperature` | Controls randomness (0.0-2.0) | Most providers |
| `topP` | Nucleus sampling threshold | OpenAI, Anthropic |
| `maxTokens` | Maximum response length | All providers |
| `presencePenalty` | Penalizes repetition | OpenAI |
| `frequencyPenalty` | Penalizes frequent tokens | OpenAI |

### Provider Configuration Options

Providers can be configured with additional settings:

```json
{
  "provider": {
    "name": "OpenAI",
    "settings": {
      "baseUrl": "https://custom-openai-proxy.example.com/v1",
      "timeout": 30000
    }
  }
}
```

### Reasoning Models

Special handling for reasoning models (Claude Opus, GPT-4o with reasoning):

- Automatic temperature adjustment to 1.0
- Enhanced context window handling
- Specialized error handling for reasoning-specific limitations

**Section sources**
- [api.llmcall.ts:255-258](file://app/routes/api.llmcall.ts#L255-L258)
- [stream-text.ts:353-370](file://app/lib/.server/llm/stream-text.ts#L353-L370)

## Examples

### Basic Non-Streaming Request

```javascript
// Simple text generation
const response = await fetch('/api/llmcall', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    message: "Explain quantum computing in simple terms",
    provider: { name: "OpenAI" },
    model: "gpt-4o"
  })
});

const result = await response.json();
console.log(result.text);
```

### Streaming Response

```javascript
// Real-time streaming for long responses
const response = await fetch('/api/llmcall', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    message: "Write a comprehensive guide about machine learning",
    provider: { name: "Anthropic" },
    model: "claude-3-opus-20240229",
    streamOutput: true
  })
});

const reader = response.body.getReader();
const decoder = new TextDecoder();

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  process.stdout.write(decoder.decode(value));
}
```

### With System Prompt

```javascript
// Using system prompt for context
const response = await fetch('/api/llmcall', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    system: "You are a helpful coding assistant specialized in JavaScript development.",
    message: "Help me debug this React component",
    provider: { name: "Google" },
    model: "gemini-1.5-pro-latest"
  })
});
```

### Error Handling

```javascript
try {
  const response = await fetch('/api/llmcall', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: "Your prompt here",
      provider: { name: "OpenAI" },
      model: "gpt-4o"
    })
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.message);
  }

  const result = await response.json();
  console.log('Response:', result.text);
  
} catch (error) {
  console.error('API Error:', error.message);
}
```

### Cost Estimation

```javascript
// Estimate costs before making expensive calls
function estimateCost(provider, model, promptTokens, completionTokens) {
  const multipliers = {
    'OpenAI': { 'gpt-4o': 2.5, 'gpt-4-turbo': 2.0 },
    'Anthropic': { 'claude-3-opus': 4.0, 'claude-3-sonnet': 2.5 },
    'Google': { 'gemini-1.5-pro': 1.5, 'gemini-1.5-flash': 0.7 }
  };
  
  const baseCost = (promptTokens + completionTokens) / 1000;
  const multiplier = multipliers[provider]?.[model] || 1.0;
  
  return baseCost * multiplier;
}
```

## Troubleshooting Guide

### Common Issues and Solutions

#### Authentication Problems

**Issue**: "Invalid or missing API key" error
**Solution**: 
1. Verify API key is set in environment variables
2. Check key format matches provider requirements
3. Ensure key has necessary permissions

#### Rate Limiting

**Issue**: "Rate limit exceeded" error
**Solution**:
1. Implement exponential backoff in client code
2. Add retry logic with increasing delays
3. Consider upgrading to higher tier plans
4. Monitor usage patterns and optimize requests

#### Token Limit Errors

**Issue**: "Token limit exceeded" error
**Solution**:
1. Reduce prompt length
2. Use smaller models with larger context windows
3. Implement conversation summarization
4. Split large tasks into smaller chunks

#### Streaming Issues

**Issue**: Streaming connection drops or errors
**Solution**:
1. Implement reconnection logic
2. Handle network interruptions gracefully
3. Add timeout handling
4. Use proper error boundaries

### Debugging Tips

1. **Enable logging**: Check server logs for detailed error information
2. **Validate requests**: Use request validation tools to check payload structure
3. **Monitor usage**: Track token usage and costs regularly
4. **Test with small prompts**: Start with simple prompts to verify connectivity

### Performance Optimization

1. **Batch requests**: Combine related prompts when possible
2. **Cache responses**: Store frequently used responses
3. **Optimize prompts**: Keep prompts concise and focused
4. **Use appropriate models**: Match model capability to task complexity

### Monitoring and Analytics

Track these metrics for optimal performance:

- Response times per provider/model
- Token usage patterns
- Error rates by category
- Cost per request
- Streaming success rates

**Section sources**
- [errors.ts:173-280](file://app/lib/.server/api/errors.ts#L173-L280)
- [api.llmcall.ts:294-311](file://app/routes/api.llmcall.ts#L294-L311)