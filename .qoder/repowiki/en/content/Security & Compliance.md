# Security & Compliance

<cite>
**Referenced Files in This Document**
- [security.ts](file://app/lib/security.ts)
- [sanitize.ts](file://app/lib/security/sanitize.ts)
- [url.ts](file://app/utils/url.ts)
- [codex-permission-policy.ts](file://shared/codex-permission-policy.ts)
- [codeart-ssl.conf.example](file://deploy/nginx/codeart-ssl.conf.example)
- [secure-cookies.spec.ts](file://app/lib/api/secure-cookies.spec.ts)
- [phase2-auth-and-rate-limiter.spec.ts](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts)
- [z-ai.ts](file://app/lib/modules/llm/providers/z-ai.ts)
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
This document describes the security and compliance model for the application, focusing on input validation and sanitization, authentication and authorization, data protection, secure communication, XSS prevention, CSRF mitigation, SSRF protection, rate limiting, audit logging, compliance posture, security headers, vulnerability assessment, secure coding practices, testing strategies, incident response, and monitoring. It also documents the Codex permission policy implementation and how security boundaries are enforced across components.

## Project Structure
Security-related functionality is implemented across several layers:
- Server-side security middleware and utilities (rate limiting, headers, error sanitization)
- Input sanitization for HTML rendering
- URL validation with SSRF protections
- Authentication and session handling tests
- Secure cookie behavior verification
- LLM provider token generation
- Nginx TLS configuration example
- Shared Codex permission policy

```mermaid
graph TB
subgraph "Server Runtime"
A["security.ts<br/>Rate limiting, headers, error wrapping"]
B["sanitize.ts<br/>HTML sanitization"]
C["url.ts<br/>URL validation & SSRF protection"]
end
subgraph "Shared Policy"
D["codex-permission-policy.ts<br/>Codex sandbox & approval policy"]
end
subgraph "Deployment"
E["codeart-ssl.conf.example<br/>TLS, HSTS, proxy headers"]
end
subgraph "Auth & Tokens"
F["phase2-auth-and-rate-limiter.spec.ts<br/>Password hashing, sessions, policies"]
G["z-ai.ts<br/>JWT-like token generation"]
H["secure-cookies.spec.ts<br/>Secure cookie enforcement"]
end
A --> B
A --> C
A --> D
E --> A
F --> A
G --> A
H --> A
```

**Diagram sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [url.ts:1-42](file://app/utils/url.ts#L1-L42)
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)
- [z-ai.ts:91-136](file://app/lib/modules/llm/providers/z-ai.ts#L91-L136)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

**Section sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [url.ts:1-42](file://app/utils/url.ts#L1-L42)
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)
- [z-ai.ts:91-136](file://app/lib/modules/llm/providers/z-ai.ts#L91-L136)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

## Core Components
- Rate limiting and request control: per-endpoint windows, IP normalization, method checks, CORS preflight handling, and structured error responses.
- Security headers: CSP, HSTS, Referrer-Policy, Permissions-Policy, X-Frame-Options, X-Content-Type-Options, and dynamic CORS based on allowed origins.
- Error sanitization: prevents sensitive information leakage in production while preserving developer details in development.
- HTML sanitization: strict allowlists for tags and attributes; fallback to escaping when DOMPurify is unavailable.
- URL validation and SSRF protection: protocol allowlist, blocked hostnames, private IP ranges, and link-local addresses.
- Codex permission policy: deterministic mapping from chat mode to sandbox and approval settings.
- TLS and reverse proxy: enforce HTTPS, HSTS, and proper forwarding headers.
- Auth primitives: password hashing and verification, opaque tokens, session extraction precedence, and JWT-like token generation for providers.
- Secure cookies: strict SameSite, Secure flag enforcement, and path scoping verified by tests.

**Section sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [url.ts:1-42](file://app/utils/url.ts#L1-L42)
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)
- [z-ai.ts:91-136](file://app/lib/modules/llm/providers/z-ai.ts#L91-L136)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

## Architecture Overview
The security architecture enforces a layered defense:
- Reverse proxy ensures TLS termination, HSTS, and safe forwarding headers.
- Application middleware applies rate limiting, origin validation, method restrictions, and security headers.
- Handlers use sanitized inputs and validated URLs before performing operations.
- Shared policy modules constrain execution environments and approvals.
- Tests validate auth flows, cookie security, and sanitizer behavior.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Proxy as "Nginx/TLS"
participant App as "App Middleware"
participant Handler as "Route Handler"
participant Sanitizer as "Sanitizers"
participant Policy as "Policy Module"
Client->>Proxy : HTTPS Request
Proxy->>App : Forwarded Headers + TLS
App->>App : Validate Origin & Method
App->>App : Check Rate Limit
App->>Handler : Invoke with Context
Handler->>Sanitizer : Sanitize Inputs
Handler->>Policy : Resolve Permission Policy
Handler-->>App : Response
App->>App : Apply Security Headers
App-->>Proxy : Secured Response
Proxy-->>Client : Final Response
```

**Diagram sources**
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)

## Detailed Component Analysis

### Input Validation and Sanitization
- HTML sanitization uses a strict allowlist for tags and attributes, forbids dangerous elements, and falls back to escaping when DOMPurify is unsupported.
- Code-specific sanitization further restricts allowed tags to code-oriented elements.
- URL validation enforces http/https protocols, blocks localhost and loopback variants, and rejects private or link-local IP ranges to prevent SSRF.

```mermaid
flowchart TD
Start(["Input Received"]) --> TypeCheck{"Is HTML?"}
TypeCheck --> |Yes| SanitizeHtml["Apply Strict Allowlist<br/>FORBID dangerous tags"]
TypeCheck --> |No| UrlCheck{"Is URL?"}
UrlCheck --> |Yes| ValidateUrl["Validate Protocol<br/>Block Private IPs & Localhost"]
UrlCheck --> |No| PassThrough["Pass Through"]
SanitizeHtml --> Output(["Safe Output"])
ValidateUrl --> Output
PassThrough --> Output
```

**Diagram sources**
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [url.ts:1-42](file://app/utils/url.ts#L1-L42)

**Section sources**
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [url.ts:1-42](file://app/utils/url.ts#L1-L42)

### Authentication and Authorization
- Password hashing and verification use unique random salts; short passwords are rejected.
- Session token extraction prioritizes Bearer tokens over cookies.
- Provider token generation creates HMAC-signed tokens with expiration and validates structure.
- Cookie security is enforced via strict SameSite, Secure flags, and path scoping, verified by property-based tests.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Auth as "Auth Layer"
participant Store as "Session Store"
participant Provider as "LLM Provider"
Client->>Auth : Login / API Call
Auth->>Auth : Verify Password Hash
Auth->>Store : Create/Read Session Token
Auth-->>Client : Set Secure Cookies or Return Bearer
Client->>Provider : Call with Signed Token
Provider->>Provider : Validate Token Structure & Expiry
Provider-->>Client : Authorized Response
```

**Diagram sources**
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)
- [z-ai.ts:91-136](file://app/lib/modules/llm/providers/z-ai.ts#L91-L136)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

**Section sources**
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)
- [z-ai.ts:91-136](file://app/lib/modules/llm/providers/z-ai.ts#L91-L136)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

### Data Protection and Secure Communication
- TLS termination and HSTS are configured at the reverse proxy layer.
- Application-level HSTS is enabled in production.
- Content-Security-Policy restricts script, style, image, font, and connection sources.
- Referrer-Policy and Permissions-Policy limit data exposure and disable risky features.
- Error messages are sanitized to avoid leaking secrets or internal details.

```mermaid
graph LR
TLS["TLS Termination<br/>(Nginx)"] --> HSTS["HSTS Enforcement"]
HSTS --> CSP["CSP Headers"]
CSP --> RP["Referrer-Policy"]
RP --> PP["Permissions-Policy"]
CSP --> ErrSan["Error Message Sanitization"]
```

**Diagram sources**
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)

**Section sources**
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)

### XSS Prevention
- Strict HTML allowlists and forbidden tag lists mitigate XSS risks.
- Fallback to HTML escaping ensures safety even if sanitization libraries are unavailable.
- CSP restricts inline scripts and external sources to trusted domains.

**Section sources**
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)

### CSRF Protection
- Strict SameSite cookie attribute reduces cross-site request risk.
- Secure flag ensures cookies are only sent over HTTPS.
- CSP form-action restriction limits form submissions to same origin.

**Section sources**
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)

### SQL Injection Prevention
- Use parameterized queries and ORM abstractions in database access layers.
- Avoid string concatenation for query construction.
- Validate and sanitize all user-supplied inputs before use.

[No sources needed since this section provides general guidance]

### File Upload Security
- Enforce file type allowlists and size limits at both proxy and application layers.
- Store uploads outside web roots and serve through controlled endpoints.
- Scan files for malware and validate checksums where applicable.

[No sources needed since this section provides general guidance]

### Audit Logging and Compliance
- Log authentication events, authorization decisions, and significant system changes.
- Retain logs securely with integrity controls and limited retention periods.
- Align logging with privacy regulations and minimize PII collection.

[No sources needed since this section provides general guidance]

### Security Headers Configuration
- X-Frame-Options DENY prevents clickjacking.
- X-Content-Type-Options nosniff prevents MIME sniffing.
- CSP restricts resource loading and execution contexts.
- HSTS enforces HTTPS in production.
- Referrer-Policy and Permissions-Policy reduce data exposure and disable risky features.

**Section sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)

### Vulnerability Assessment Procedures
- Conduct regular SAST/DAST scans and dependency audits.
- Perform penetration testing against critical endpoints.
- Review CSP, HSTS, and CORS configurations periodically.
- Validate rate limiting effectiveness under load.

[No sources needed since this section provides general guidance]

### Secure Coding Practices
- Validate and sanitize all inputs.
- Fail closed on errors; never expose stack traces or secrets.
- Use least privilege for service accounts and tokens.
- Keep dependencies updated and monitor advisories.

[No sources needed since this section provides general guidance]

### Security Testing Strategies
- Property-based tests verify cookie security and sanitizer behavior.
- Unit tests cover password hashing, session extraction, and token validation.
- Integration tests should exercise auth flows, rate limiting, and header enforcement.

**Section sources**
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)

### Incident Response Procedures
- Define clear escalation paths for auth failures, rate limit abuse, and data leaks.
- Maintain runbooks for certificate expiry, CSP misconfigurations, and proxy misrouting.
- Preserve evidence and notify stakeholders per compliance requirements.

[No sources needed since this section provides general guidance]

### Security Monitoring Approaches
- Monitor failed login attempts, rate limit triggers, and CSP violations.
- Track upstream provider token errors and malformed requests.
- Alert on unusual traffic patterns and proxy health issues.

[No sources needed since this section provides general guidance]

### Codex Permission Policy Implementation
- Chat mode determines sandbox permissions and approval workflow.
- Discuss mode enforces read-only sandbox and no automatic approvals.
- Build mode enables workspace write with automatic review.
- Dangerous bypass is disabled to maintain strict boundaries.

```mermaid
flowchart TD
Mode["Chat Mode"] --> Decide{"Mode = 'discuss'?"}
Decide --> |Yes| ReadOnly["Sandbox: read-only<br/>Approval: never"]
Decide --> |No| WorkspaceWrite["Sandbox: workspace-write<br/>Approval: automatic-review"]
ReadOnly --> Args["Append Policy Args"]
WorkspaceWrite --> Args
Args --> Execute["Execute with Restricted Policy"]
```

**Diagram sources**
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)

**Section sources**
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)

## Dependency Analysis
Security components interact as follows:
- The security middleware wraps handlers, applying rate limiting, origin checks, and headers.
- Sanitizers are invoked by handlers to process untrusted content.
- URL validation protects outbound calls and integrations.
- Policy modules constrain execution context and approvals.
- Deployment config ensures TLS and HSTS at the edge.

```mermaid
graph TB
M["Middleware (security.ts)"] --> S["Sanitizers (sanitize.ts)"]
M --> U["URL Validator (url.ts)"]
M --> P["Policy (codex-permission-policy.ts)"]
E["Edge (codeart-ssl.conf.example)"] --> M
T["Auth Tests (phase2-auth-and-rate-limiter.spec.ts)"] --> M
J["Provider Token (z-ai.ts)"] --> M
C["Cookie Tests (secure-cookies.spec.ts)"] --> M
```

**Diagram sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [url.ts:1-42](file://app/utils/url.ts#L1-L42)
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)
- [z-ai.ts:91-136](file://app/lib/modules/llm/providers/z-ai.ts#L91-L136)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

**Section sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [sanitize.ts:1-65](file://app/lib/security/sanitize.ts#L1-L65)
- [url.ts:1-42](file://app/utils/url.ts#L1-L42)
- [codex-permission-policy.ts:1-25](file://shared/codex-permission-policy.ts#L1-L25)
- [codeart-ssl.conf.example:1-45](file://deploy/nginx/codeart-ssl.conf.example#L1-L45)
- [phase2-auth-and-rate-limiter.spec.ts:1-34](file://tests/unit/phase2-auth-and-rate-limiter.spec.ts#L1-L34)
- [z-ai.ts:91-136](file://app/lib/modules/llm/providers/z-ai.ts#L91-L136)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

## Performance Considerations
- Rate limiter cleans expired entries when store size exceeds threshold to avoid O(N) overhead.
- In-memory store is suitable for serverless environments; consider distributed stores for horizontal scaling.
- CSP and header computation are lightweight; ensure caching where appropriate.
- Sanitization cost depends on input size; batch processing may be beneficial for large payloads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- If clients receive 403 due to origin not allowed, verify CORS configuration and environment variables for allowed origins.
- If rate limiting returns 429, check client IP trust configuration and adjust window sizes or limits as needed.
- If CSP blocks resources, update allowlists to include required domains and inline usage.
- If HSTS causes issues in development, ensure non-production environments do not enable it.
- If cookies are not sent, confirm Secure and SameSite settings align with HTTPS and browser policies.

**Section sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [secure-cookies.spec.ts:1-36](file://app/lib/api/secure-cookies.spec.ts#L1-L36)

## Conclusion
The application implements a comprehensive security model combining robust middleware, strict input sanitization, authenticated flows, secure cookies, TLS enforcement, and well-defined permission policies. Continuous testing, careful configuration, and proactive monitoring ensure resilience against common threats while maintaining usability and performance.