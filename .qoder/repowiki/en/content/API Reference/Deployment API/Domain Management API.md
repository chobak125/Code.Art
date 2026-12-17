# Domain Management API

<cite>
**Referenced Files in This Document**
- [api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)
- [api.internal.tls-check.ts](file://app/routes/api.internal.tls-check.ts)
- [publish-manager.ts](file://app/lib/.server/deployments/publish-manager.ts)
- [workspace-auth.ts](file://app/lib/.server/runtime/workspace-auth.ts)
- [security.ts](file://app/lib/security.ts)
- [006_phase9_published_deployments.ts](file://app/lib/.server/db/migrations/006_phase9_published_deployments.ts)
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
This document provides comprehensive API documentation for domain management endpoints used to configure and manage custom domains for published deployments. It covers:
- Domain configuration and assignment
- DNS verification workflows (TXT ownership and CNAME routing)
- Domain status tracking and propagation monitoring
- Validation rules for custom domains
- SSL certificate lifecycle via on-demand TLS checks
- Security considerations including ownership verification, cross-tenant isolation, and CORS policies

The system supports attaching a custom domain to an existing published deployment, verifying DNS records, and enabling secure HTTPS access through ACME-based on-demand TLS when the domain is authorized.

## Project Structure
Domain management is implemented across route handlers and server-side utilities:
- Route handler for attaching and verifying custom domains
- Internal endpoint for on-demand TLS authorization
- Core domain logic for normalization, conflict detection, DNS verification, and status updates
- Workspace owner resolution for authorization
- Security headers and CORS policy enforcement
- Database schema for published deployments and domain metadata

```mermaid
graph TB
Client["Client App"] --> Router["React Router Routes"]
Router --> DomainAPI["POST /api/deploy/domain"]
Router --> TLSCheck["GET /api/internal/tls-check"]
DomainAPI --> Auth["resolveWorkspaceOwner()"]
DomainAPI --> Manager["attachAndVerifyCustomDomain()"]
TLSCheck --> CheckTLS["checkDomainForOnDemandTls()"]
Manager --> DNS["DNS TXT/CNAME Resolution"]
Manager --> Registry["File Registry + DB"]
Auth --> Session["Session / Billing Mode"]
```

**Diagram sources**
- [api.deploy.domain.ts:14-56](file://app/routes/api.deploy.domain.ts#L14-L56)
- [api.internal.tls-check.ts:10-22](file://app/routes/api.internal.tls-check.ts#L10-L22)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)
- [publish-manager.ts:1305-1350](file://app/lib/.server/deployments/publish-manager.ts#L1305-L1350)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)

**Section sources**
- [api.deploy.domain.ts:1-56](file://app/routes/api.deploy.domain.ts#L1-L56)
- [api.internal.tls-check.ts:1-22](file://app/routes/api.internal.tls-check.ts#L1-L22)
- [publish-manager.ts:102-137](file://app/lib/.server/deployments/publish-manager.ts#L102-L137)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)
- [publish-manager.ts:1305-1350](file://app/lib/.server/deployments/publish-manager.ts#L1305-L1350)
- [workspace-auth.ts:1-39](file://app/lib/.server/runtime/workspace-auth.ts#L1-L39)
- [006_phase9_published_deployments.ts:1-55](file://app/lib/.server/db/migrations/006_phase9_published_deployments.ts#L1-L55)

## Core Components
- POST /api/deploy/domain: Attaches a custom domain to a workspace’s published deployment and optionally verifies DNS immediately.
- GET /api/internal/tls-check: Authorizes on-demand TLS issuance by validating that a domain belongs to a live deployment or verified custom domain.
- Domain normalization and validation: Ensures custom domains conform to strict DNS naming rules.
- DNS verification: Checks TXT ownership record and optional CNAME routing to the platform base domain.
- Domain status tracking: Maintains states such as pending_dns, verified, ssl_active, and error.
- Conflict detection: Prevents cross-tenant domain reuse and enforces ownership.
- On-demand TLS authorization: Validates domains before issuing certificates.

**Section sources**
- [api.deploy.domain.ts:8-56](file://app/routes/api.deploy.domain.ts#L8-L56)
- [api.internal.tls-check.ts:10-22](file://app/routes/api.internal.tls-check.ts#L10-L22)
- [publish-manager.ts:102-137](file://app/lib/.server/deployments/publish-manager.ts#L102-L137)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)
- [publish-manager.ts:1305-1350](file://app/lib/.server/deployments/publish-manager.ts#L1305-L1350)

## Architecture Overview
The domain management flow integrates authentication, validation, DNS checks, registry/database persistence, and TLS authorization.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Router as "React Router"
participant Handler as "POST /api/deploy/domain"
participant Auth as "resolveWorkspaceOwner()"
participant Manager as "attachAndVerifyCustomDomain()"
participant DNS as "DNS Resolver"
participant Store as "Registry/DB"
Client->>Router : POST /api/deploy/domain {workspaceId, customDomain, verifyNow}
Router->>Handler : action(request, context)
Handler->>Auth : resolveWorkspaceOwner(request, env)
Auth-->>Handler : ownerKey, userId, isAdmin
Handler->>Manager : attachAndVerifyCustomDomain(ownerKey, workspaceId, customDomain, verifyNow, requestOrigin, env)
Manager->>Manager : normalizeCustomDomain(customDomain)
Manager->>Store : getWorkspaceDeployment(ownerKey, workspaceId)
Store-->>Manager : PublishedDeploymentRecord
Manager->>Store : check cross-tenant conflicts (registry + DB)
alt verifyNow == true
Manager->>DNS : resolveTxt("_codeart-verify.<domain>")
DNS-->>Manager : TXT records
Manager->>DNS : resolveCname("<domain>")
DNS-->>Manager : CNAME records
Manager->>Manager : update domainStatus, token, publicUrl
end
Manager->>Store : persist updated record
Manager-->>Handler : {deployment, verified, dnsMessageFa}
Handler-->>Client : {ok, deployment, publishBaseDomain}
```

**Diagram sources**
- [api.deploy.domain.ts:14-56](file://app/routes/api.deploy.domain.ts#L14-L56)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)

## Detailed Component Analysis

### Endpoint: POST /api/deploy/domain
Purpose: Attach a custom domain to a published deployment and optionally verify DNS immediately.

Request
- Method: POST
- Path: /api/deploy/domain
- Content-Type: application/json
- Body schema:
  - workspaceId: string (required, min length 1, max length 80)
  - customDomain: string (required, min length 3, max length 253)
  - verifyNow: boolean (optional, default true)

Response
- Success (200):
  - ok: true
  - deployment: object containing domain metadata and public URL
  - verified: boolean indicating if TXT ownership was detected
  - dnsMessageFa: human-readable message with next steps
  - publishBaseDomain: string or null
- Error (400/405):
  - ok: false
  - error: descriptive message

Validation Rules
- customDomain must be a valid DNS name after normalization (lowercase, no scheme/path/port, proper label lengths).
- workspaceId must belong to the authenticated owner.
- Cross-tenant domain conflicts are rejected.

Security
- Authorization via session or billing mode; unauthorized requests return canonical errors.
- Request origin is captured and passed into domain URL building.

Example Flow
- Attach domain without immediate verification: set verifyNow=false to store domain and token, then instruct user to add TXT and CNAME records.
- Verify immediately: set verifyNow=true to perform DNS TXT lookup and optional CNAME check.

Error Handling
- Invalid domain format returns 400.
- Missing published deployment returns 400.
- Domain already owned by another tenant returns 400.

**Section sources**
- [api.deploy.domain.ts:8-56](file://app/routes/api.deploy.domain.ts#L8-L56)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)

### Endpoint: GET /api/internal/tls-check
Purpose: Authorize on-demand TLS issuance for a domain by confirming it belongs to a live deployment or verified custom domain.

Request
- Method: GET
- Path: /api/internal/tls-check?domain=<normalized-domain>

Response
- 200 OK: Domain is authorized for TLS
- 403 Forbidden: Domain is not authorized
- 400 Bad Request: Missing domain parameter

Authorization Logic
- Normalizes domain input.
- Allows subdomains under the configured base domain if the slug resolves to a live deployment.
- Allows verified custom domains with domainStatus verified or ssl_active.
- Falls back to database query when configured.

Use Case
- Reverse proxy (e.g., Caddy) calls this endpoint before issuing certificates.

**Section sources**
- [api.internal.tls-check.ts:10-22](file://app/routes/api.internal.tls-check.ts#L10-L22)
- [publish-manager.ts:1305-1350](file://app/lib/.server/deployments/publish-manager.ts#L1305-L1350)

### Domain Validation and Normalization
Normalization removes schemes, paths, ports, lowercases, and validates DNS label constraints. Invalid inputs return null.

Rules
- Max length 253 characters
- Labels must start and end with alphanumeric
- Hyphens allowed within labels
- No leading/trailing hyphens
- Must contain at least one dot (subdomain structure)

Public URL Construction
- If custom domain is verified or ssl_active, use https://customDomain
- Otherwise, construct https://slug.baseDomain
- Throws if base domain is not configured

**Section sources**
- [publish-manager.ts:102-137](file://app/lib/.server/deployments/publish-manager.ts#L102-L137)

### DNS Verification Process
When verifyNow is true, the system performs:
- TXT record lookup for _codeart-verify.<domain> to confirm ownership token presence
- Optional CNAME lookup for <domain> to ensure it points to the platform base domain
- Updates domainStatus to ssl_active if TXT matches; otherwise remains pending_dns
- Provides guidance messages for next steps

Propagation Monitoring
- Users should wait for DNS propagation and retry verification
- The endpoint returns a message guiding users to add both TXT and CNAME records

**Section sources**
- [publish-manager.ts:1099-1135](file://app/lib/.server/deployments/publish-manager.ts#L1099-L1135)

### Domain Status Tracking
States
- none: Initial state before any domain configuration
- pending_dns: Awaiting TXT/CNAME setup
- verified: Ownership confirmed via TXT
- ssl_active: Ownership confirmed and traffic routed via CNAME
- error: Unspecified error state

Persistence
- Stored in file registry and optionally in database
- Updated timestamps reflect latest changes

**Section sources**
- [publish-manager.ts:31-62](file://app/lib/.server/deployments/publish-manager.ts#L31-L62)
- [publish-manager.ts:1139-1169](file://app/lib/.server/deployments/publish-manager.ts#L1139-L1169)
- [006_phase9_published_deployments.ts:5-34](file://app/lib/.server/db/migrations/006_phase9_published_deployments.ts#L5-L34)

### SSL Certificate Management
On-Demand TLS
- TLS issuance is gated by /api/internal/tls-check
- Only authorized domains receive certificates
- Authorization considers base domain subdomains and verified custom domains

Certificate Lifecycle
- Certificates are issued on demand when traffic arrives for authorized domains
- Domain must be live and either a base subdomain or verified custom domain

**Section sources**
- [api.internal.tls-check.ts:10-22](file://app/routes/api.internal.tls-check.ts#L10-L22)
- [publish-manager.ts:1305-1350](file://app/lib/.server/deployments/publish-manager.ts#L1305-L1350)

### Domain Propagation Monitoring
Guidance
- After adding TXT and CNAME records, wait for DNS propagation
- Use verifyNow=true to re-check DNS records
- Messages indicate whether TXT ownership was found and whether CNAME is correctly configured

Operational Tips
- Ensure TXT record contains the generated token
- Ensure CNAME points to the configured base domain
- Retry verification after propagation completes

**Section sources**
- [publish-manager.ts:1103-1135](file://app/lib/.server/deployments/publish-manager.ts#L1103-L1135)

### Adding Custom Domains
Steps
- Publish the project first
- Call POST /api/deploy/domain with workspaceId and customDomain
- Optionally set verifyNow=true to validate DNS immediately
- Follow instructions in dnsMessageFa to add TXT and CNAME records
- Re-verify until domainStatus becomes ssl_active

Conflict Handling
- Attempting to assign a domain already owned by another tenant results in an error
- System checks both file registry and database for conflicts

**Section sources**
- [api.deploy.domain.ts:14-56](file://app/routes/api.deploy.domain.ts#L14-L56)
- [publish-manager.ts:1070-1092](file://app/lib/.server/deployments/publish-manager.ts#L1070-L1092)

### Verifying DNS Records
Verification Workflow
- Generate and store domainVerificationToken
- Query TXT records for _codeart-verify.<domain>
- Optionally query CNAME records for <domain>
- Update domainStatus based on results

User Instructions
- Add TXT record with token
- Add CNAME record pointing to base domain
- Wait for propagation and re-verify

**Section sources**
- [publish-manager.ts:1094-1135](file://app/lib/.server/deployments/publish-manager.ts#L1094-L1135)

### Managing Domain Expiration
Current Behavior
- No explicit expiration fields are present in the schema
- Domain status reflects current verification state
- Operators can unpublish deployments to remove domain bindings

Recommendations
- Implement periodic checks for DNS validity and renewals
- Integrate with external services for certificate renewal notifications
- Track last verification timestamp and alert on staleness

[No sources needed since this section provides general guidance]

### Security Considerations
Ownership Verification
- Strict cross-tenant guard prevents domain reuse across owners
- Token-based TXT ownership ensures domain control

CORS Policies
- Allowed origins validated against configured allowlist
- Electron clients and local loopback origins permitted in development/desktop modes
- Security headers applied including HSTS in production

Access Control
- Workspace owner resolution enforces session or billing mode requirements
- Unauthorized requests return canonical errors

**Section sources**
- [publish-manager.ts:1070-1092](file://app/lib/.server/deployments/publish-manager.ts#L1070-L1092)
- [security.ts:80-158](file://app/lib/security.ts#L80-L158)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)

## Dependency Analysis
```mermaid
classDiagram
class DomainAPI {
+action(request, context)
}
class TLSCheck {
+loader(request, context)
}
class PublishManager {
+normalizeCustomDomain(raw)
+buildPublicDeployUrl(input)
+attachAndVerifyCustomDomain(input)
+checkDomainForOnDemandTls(domain, env)
}
class WorkspaceAuth {
+resolveWorkspaceOwner(request, env)
}
class Security {
+createSecurityHeaders(request)
+getAllowedOrigin(request)
}
class Migration {
+runPhase9PublishedDeploymentsMigration(db)
}
DomainAPI --> WorkspaceAuth : "authorizes"
DomainAPI --> PublishManager : "uses"
TLSCheck --> PublishManager : "verifies"
PublishManager --> Migration : "persists schema"
DomainAPI --> Security : "applies headers"
```

**Diagram sources**
- [api.deploy.domain.ts:14-56](file://app/routes/api.deploy.domain.ts#L14-L56)
- [api.internal.tls-check.ts:10-22](file://app/routes/api.internal.tls-check.ts#L10-L22)
- [publish-manager.ts:102-137](file://app/lib/.server/deployments/publish-manager.ts#L102-L137)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)
- [publish-manager.ts:1305-1350](file://app/lib/.server/deployments/publish-manager.ts#L1305-L1350)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)
- [security.ts:80-158](file://app/lib/security.ts#L80-L158)
- [006_phase9_published_deployments.ts:1-55](file://app/lib/.server/db/migrations/006_phase9_published_deployments.ts#L1-L55)

**Section sources**
- [api.deploy.domain.ts:1-56](file://app/routes/api.deploy.domain.ts#L1-L56)
- [api.internal.tls-check.ts:1-22](file://app/routes/api.internal.tls-check.ts#L1-L22)
- [publish-manager.ts:102-137](file://app/lib/.server/deployments/publish-manager.ts#L102-L137)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)
- [publish-manager.ts:1305-1350](file://app/lib/.server/deployments/publish-manager.ts#L1305-L1350)
- [workspace-auth.ts:1-39](file://app/lib/.server/runtime/workspace-auth.ts#L1-L39)
- [security.ts:80-158](file://app/lib/security.ts#L80-L158)
- [006_phase9_published_deployments.ts:1-55](file://app/lib/.server/db/migrations/006_phase9_published_deployments.ts#L1-L55)

## Performance Considerations
- DNS lookups are asynchronous and may fail due to propagation; implement retries with exponential backoff on the client side.
- Avoid frequent verification calls; batch operations and cache results where appropriate.
- Database queries are indexed on custom_domain to optimize conflict checks.
- File registry reads/writes are lightweight but should be minimized during high-throughput scenarios.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common Issues
- Invalid domain format: Ensure domain follows DNS naming rules and does not include scheme, path, or port.
- Missing published deployment: Publish the project before attaching a custom domain.
- Domain conflict: Another tenant owns the domain; choose a different domain or transfer ownership.
- DNS not propagated: Wait for TXT and CNAME records to propagate globally and retry verification.
- TLS denied: Confirm domain is live and either a base subdomain or verified custom domain.

Debugging Steps
- Check response error messages for specific failure reasons.
- Verify TXT record contains the generated token.
- Confirm CNAME points to the configured base domain.
- Use GET /api/internal/tls-check to test authorization.

**Section sources**
- [api.deploy.domain.ts:30-56](file://app/routes/api.deploy.domain.ts#L30-L56)
- [publish-manager.ts:1053-1092](file://app/lib/.server/deployments/publish-manager.ts#L1053-L1092)
- [api.internal.tls-check.ts:10-22](file://app/routes/api.internal.tls-check.ts#L10-L22)

## Conclusion
The Domain Management API provides robust support for custom domain configuration, DNS verification, and on-demand TLS authorization. It enforces strict validation, cross-tenant isolation, and security headers while offering clear guidance for DNS propagation and troubleshooting. Operators can integrate these endpoints to deliver secure, branded URLs for their users’ published applications.

[No sources needed since this section summarizes without analyzing specific files]