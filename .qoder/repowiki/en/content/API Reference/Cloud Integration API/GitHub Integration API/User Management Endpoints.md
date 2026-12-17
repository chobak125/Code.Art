# User Management Endpoints

<cite>
**Referenced Files in This Document**
- [api.github-user.ts](file://app/routes/api.github-user.ts)
- [security.ts](file://app/lib/security.ts)
- [cookies.ts](file://app/lib/api/cookies.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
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
This document provides detailed API documentation for the GitHub user management endpoints, focusing on retrieving authenticated user information via GET /api/github-user. It explains how GitHub tokens are resolved from cookies, environment variables, or context, and describes error handling for invalid tokens (401), rate limiting behavior, and the security wrapper that protects these routes.

## Project Structure
The GitHub user endpoint is implemented as a React Router loader and action within the routes layer. Security headers, CORS, method checks, and IP-based rate limiting are applied by a shared security wrapper. Token resolution reads from cookies and falls back to environment/context values.

```mermaid
graph TB
Client["Client"] --> Route["GET /api/github-user<br/>Loader"]
Route --> Security["withSecurity Wrapper"]
Security --> RateLimit["IP Rate Limit Check"]
Security --> Handler["githubUserLoader"]
Handler --> Cookies["getApiKeysFromCookie"]
Handler --> Fetch["fetch('https://api.github.com/user')"]
Fetch --> Response["JSON: login, name, avatar_url, html_url, type"]
```

**Diagram sources**
- [api.github-user.ts:4-70](file://app/routes/api.github-user.ts#L4-L70)
- [security.ts:238-397](file://app/lib/security.ts#L238-L397)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

**Section sources**
- [api.github-user.ts:1-70](file://app/routes/api.github-user.ts#L1-L70)
- [security.ts:238-397](file://app/lib/security.ts#L238-L397)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

## Core Components
- Endpoint: GET /api/github-user
  - Purpose: Return authenticated GitHub user profile fields including login, name, avatar URL, HTML URL, and profile type.
  - Authentication: Resolves GitHub token from multiple sources.
  - Security: Protected by withSecurity wrapper with allowedMethods=['GET'] and rateLimit enabled.
  - Error Handling: Returns 401 when no token is found or when GitHub returns 401; returns 500 for unexpected errors.

Token Resolution Order
- Cookie JSON object key GITHUB_API_KEY
- Cookie JSON object key VITE_GITHUB_ACCESS_TOKEN
- Context cloudflare.env.GITHUB_TOKEN
- Context cloudflare.env.VITE_GITHUB_ACCESS_TOKEN
- Process env GITHUB_TOKEN
- Process env VITE_GITHUB_ACCESS_TOKEN

Response Fields
- login: string
- name: string | null
- avatar_url: string
- html_url: string
- type: string

Request Examples
- GET /api/github-user
  - Headers: Cookie containing apiKeys JSON with one of the supported keys, or rely on server-side token configuration.

Response Example
- 200 OK
  - { "login": "...", "name": "...", "avatar_url": "...", "html_url": "...", "type": "User" }

Error Responses
- 401 Unauthorized
  - { "error": "GitHub token not found" }
- 401 Unauthorized
  - { "error": "Invalid GitHub token" }
- 500 Internal Server Error
  - { "error": "Failed to fetch GitHub user information", "details": "<message>" }

Rate Limiting
- Enabled by default for this route via withSecurity options.
- Prefix rule applies to /api/github-* endpoints: 30 requests per 60 seconds per IP.
- When exceeded, client receives 429 with Retry-After and X-RateLimit headers.

Security Wrapper Usage
- Allowed methods enforced to GET only.
- Origin validation and CORS headers applied.
- Security headers added to all responses.

**Section sources**
- [api.github-user.ts:4-70](file://app/routes/api.github-user.ts#L4-L70)
- [security.ts:238-397](file://app/lib/security.ts#L238-L397)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

## Architecture Overview
The request flow includes cookie parsing, token resolution, GitHub API call, and standardized error handling. The security wrapper ensures consistent protection across routes.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Route Loader"
participant S as "withSecurity"
participant RL as "Rate Limiter"
participant H as "githubUserLoader"
participant G as "GitHub API"
C->>R : GET /api/github-user
R->>S : Invoke withSecurity
S->>RL : checkIpRateLimit(endpoint)
RL-->>S : allowed/unavailable
S->>H : Execute handler
H->>H : getApiKeysFromCookie(cookieHeader)
H->>H : Resolve githubToken from cookie/env/context
H->>G : fetch('https : //api.github.com/user', Authorization : Bearer <token>)
G-->>H : 200 JSON user data or 401
H-->>S : Response JSON or Error
S-->>C : JSON response with security headers
```

**Diagram sources**
- [api.github-user.ts:4-70](file://app/routes/api.github-user.ts#L4-L70)
- [security.ts:238-397](file://app/lib/security.ts#L238-L397)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

## Detailed Component Analysis

### GET /api/github-user Endpoint
- Method: GET
- Path: /api/github-user
- Authentication: GitHub token resolved from cookie, context, or environment variables.
- Success Response: 200 with user fields.
- Error Responses:
  - 401 if token missing or invalid.
  - 500 for internal failures.

Token Resolution Logic
- Reads cookie header and parses JSON apiKeys.
- Falls back to context cloudflare.env and process.env.
- If none available, returns 401 immediately.

GitHub API Call
- Calls https://api.github.com/user with Accept and Authorization headers.
- On non-ok response:
  - If status is 401, return 401 with specific message.
  - Otherwise throw error to be caught and converted to 500.

Security Wrapper Integration
- Allowed methods restricted to GET.
- Rate limit enabled; prefix rule for /api/github-* applies.
- Security headers applied to all responses.

```mermaid
flowchart TD
Start(["Start"]) --> ParseCookies["Parse Cookie Header"]
ParseCookies --> ResolveToken["Resolve GitHub Token<br/>cookie -> context -> env"]
ResolveToken --> HasToken{"Token Present?"}
HasToken --> |No| Return401Missing["Return 401 'GitHub token not found'"]
HasToken --> |Yes| CallGitHub["Call GitHub /user with Bearer token"]
CallGitHub --> Ok{"Response ok?"}
Ok --> |No| Status401{"Status 401?"}
Status401 --> |Yes| Return401Invalid["Return 401 'Invalid GitHub token'"]
Status401 --> |No| ThrowError["Throw error"]
Ok --> |Yes| MapFields["Map login, name, avatar_url, html_url, type"]
MapFields --> Return200["Return 200 JSON"]
ThrowError --> Return500["Return 500 with details"]
```

**Diagram sources**
- [api.github-user.ts:4-70](file://app/routes/api.github-user.ts#L4-L70)

**Section sources**
- [api.github-user.ts:4-70](file://app/routes/api.github-user.ts#L4-L70)

### Security Wrapper and Token Validation
- withSecurity enforces:
  - OPTIONS preflight handling.
  - Origin allowlist and CORS headers.
  - Allowed methods enforcement.
  - IP-based rate limiting.
  - Optional session auth (not required here).
  - Consistent security headers on all responses.
- Token validation itself is delegated to GitHub API; the endpoint returns 401 when GitHub rejects the token.

Rate Limiting Details
- For /api/github-* endpoints, a prefix rule applies: 30 requests per 60 seconds per IP.
- When rate limited, response includes Retry-After and X-RateLimit headers.

```mermaid
classDiagram
class WithSecurity {
+checkRateLimit(request, endpoint, context)
+createSecurityHeaders(request)
+applySecurityHeaders(headers, request)
+validateApiKeyFormat(apiKey, provider)
+sanitizeErrorMessage(error, isDevelopment)
+withSecurity(handler, options)
}
class RateLimit {
+checkIpRateLimit(request, endpoint, context)
+rateLimitResponse(decision)
}
class Cookies {
+parseCookies(cookieHeader)
+getApiKeysFromCookie(cookieHeader)
}
WithSecurity --> RateLimit : "uses"
WithSecurity --> Cookies : "optional usage"
```

**Diagram sources**
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)
- [cookies.ts:1-50](file://app/lib/api/cookies.ts#L1-L50)

**Section sources**
- [security.ts:238-397](file://app/lib/security.ts#L238-L397)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)

## Dependency Analysis
- Route depends on:
  - Cookie parsing utility to extract apiKeys.
  - Security wrapper for method checks, origin validation, and rate limiting.
  - GitHub API for user data retrieval.
- Security wrapper depends on:
  - Rate limiter module for IP-based limits.
  - Canonical error utilities for consistent error shapes.

```mermaid
graph LR
A["api.github-user.ts"] --> B["lib/api/cookies.ts"]
A --> C["lib/security.ts"]
C --> D["lib/.server/api/rate-limit.ts"]
A --> E["GitHub API"]
```

**Diagram sources**
- [api.github-user.ts:1-70](file://app/routes/api.github-user.ts#L1-L70)
- [security.ts:238-397](file://app/lib/security.ts#L238-L397)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

**Section sources**
- [api.github-user.ts:1-70](file://app/routes/api.github-user.ts#L1-L70)
- [security.ts:238-397](file://app/lib/security.ts#L238-L397)
- [cookies.ts:41-44](file://app/lib/api/cookies.ts#L41-L44)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)

## Performance Considerations
- Single external HTTP call to GitHub API per request; ensure efficient token resolution to avoid redundant work.
- Rate limiting is IP-based and uses an in-memory store; monitor memory usage under high concurrency.
- Avoid unnecessary logging of sensitive tokens; sanitize error messages in production.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common Issues and Resolutions
- Missing Token
  - Symptom: 401 with "GitHub token not found".
  - Cause: No token present in cookie, context, or environment.
  - Resolution: Ensure at least one of the configured token sources is set.

- Invalid Token
  - Symptom: 401 with "Invalid GitHub token".
  - Cause: GitHub API rejected the token (expired, revoked, insufficient scopes).
  - Resolution: Refresh or reissue the GitHub token with appropriate permissions.

- Rate Limited
  - Symptom: 429 with Retry-After header.
  - Cause: Exceeded 30 requests per 60 seconds per IP for /api/github-*.
  - Resolution: Implement retry logic respecting Retry-After and consider batching or caching where appropriate.

- Unexpected Errors
  - Symptom: 500 with generic details.
  - Cause: Network issues or malformed responses.
  - Resolution: Inspect logs and verify network connectivity to GitHub API.

**Section sources**
- [api.github-user.ts:19-64](file://app/routes/api.github-user.ts#L19-L64)
- [security.ts:279-297](file://app/lib/security.ts#L279-L297)
- [rate-limit.ts:315-332](file://app/lib/.server/api/rate-limit.ts#L315-L332)

## Conclusion
The GET /api/github-user endpoint provides authenticated GitHub user information with robust security and rate limiting. Tokens are resolved securely from multiple sources, and the security wrapper ensures consistent protection and headers. Proper error handling communicates clear statuses for missing or invalid tokens, while rate limiting safeguards against abuse.

[No sources needed since this section summarizes without analyzing specific files]