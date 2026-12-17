# Environment & Configuration Management

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [DEPLOY.md](file://DEPLOY.md)
- [docker-compose.yaml](file://docker-compose.yaml)
- [docker-compose.production.yml](file://docker-compose.production.yml)
- [deploy/install-server.sh](file://deploy/install-server.sh)
- [scripts/setup-env.sh](file://scripts/setup-env.sh)
- [app/config/platform.ts](file://app/config/platform.ts)
- [app/lib/.server/db/client.ts](file://app/lib/.server/db/client.ts)
- [app/lib/.server/runtime/project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [app/lib/.server/runtime/project-db-secret-vault.ts](file://app/lib/.server/runtime/project-db-secret-vault.ts)
- [app/lib/.server/runtime/project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)
- [app/lib/.server/runtime/docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [app/routes/api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [electron/main/utils/safe-vault.ts](file://electron/main/utils/safe-vault.ts)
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
This document explains how environment variables, secrets, configuration templates, and deployment profiles are managed across development, staging, and production environments. It covers:
- Where environment values come from and how they are loaded
- How sensitive credentials are stored and rotated securely
- How to create environment-specific configurations
- How to validate and update runtime configuration safely
- Security considerations for credential storage, environment isolation, and auditing
- Troubleshooting common configuration issues

## Project Structure
The project uses layered configuration sources:
- Docker Compose files define service-level defaults, env_file loading, and profile selection
- Shell installers generate secure .env.production files with randomized secrets
- Server-side modules read environment variables through a centralized resolver
- Workspace `.env` files are managed per project inside isolated sandboxes
- Electron desktop app stores local secrets using the OS keychain

```mermaid
graph TB
A["Docker Compose<br/>profiles and env_file"] --> B["Server Runtime<br/>environment resolver"]
C["Installer Script<br/>.env.production generator"] --> A
D["Workspace .env API<br/>read/write/validate"] --> E["Docker Orchestrator<br/>container env injection"]
F["Secret Vault<br/>AES-256-GCM + SHA-256"] --> G["Project DB Registry<br/>encrypted secrets"]
H["Platform Config<br/>feature flags"] --> I["Routes and UI"]
J["Electron Safe Vault<br/>OS keychain"] --> K["Desktop App Secrets"]
```

**Diagram sources**
- [docker-compose.yaml:25-125](file://docker-compose.yaml#L25-L125)
- [docker-compose.production.yml:83-152](file://docker-compose.production.yml#L83-L152)
- [deploy/install-server.sh:104-158](file://deploy/install-server.sh#L104-L158)
- [app/lib/.server/runtime/project-db-provisioning.ts:218-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L283)
- [app/lib/.server/runtime/project-db-secret-vault.ts:65-114](file://app/lib/.server/runtime/project-db-secret-vault.ts#L65-L114)
- [app/lib/.server/runtime/project-db-registry.ts:544-585](file://app/lib/.server/runtime/project-db-registry.ts#L544-L585)
- [app/lib/.server/runtime/docker-orchestrator.ts:1048-1095](file://app/lib/.server/runtime/docker-orchestrator.ts#L1048-L1095)
- [app/config/platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)

**Section sources**
- [docker-compose.yaml:1-155](file://docker-compose.yaml#L1-L155)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [scripts/setup-env.sh:1-41](file://scripts/setup-env.sh#L1-L41)
- [app/config/platform.ts:1-45](file://app/config/platform.ts#L1-L45)

## Core Components
- Environment loader and resolver
  - The server resolves environment variables via a centralized resolver used by database and provisioning modules.
- Docker Compose profiles and env_file precedence
  - Development, prebuilt, and production profiles load `.env` and `.env.local`, with explicit overrides for container runtime.
- Installer-generated production secrets
  - The installer creates `.env.production` with randomized database passwords, session secret, admin credentials, and sandbox limits.
- Workspace environment management
  - Per-project `.env` files are parsed, serialized, validated, and written into isolated workspaces.
- Secret vault and registry
  - Sensitive values (database password, runtime token) are encrypted at rest and hashed for verification; only server code can access them.
- Platform feature flags
  - Static platform configuration controls connector and deployment availability.
- Desktop secret storage
  - Electron uses OS-safe storage for local API keys.

**Section sources**
- [app/lib/.server/db/client.ts](file://app/lib/.server/db/client.ts)
- [docker-compose.yaml:25-125](file://docker-compose.yaml#L25-L125)
- [docker-compose.production.yml:83-152](file://docker-compose.production.yml#L83-L152)
- [deploy/install-server.sh:104-158](file://deploy/install-server.sh#L104-L158)
- [app/lib/.server/runtime/project-db-provisioning.ts:218-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L283)
- [app/lib/.server/runtime/project-db-secret-vault.ts:65-114](file://app/lib/.server/runtime/project-db-secret-vault.ts#L65-L114)
- [app/lib/.server/runtime/project-db-registry.ts:544-585](file://app/lib/.server/runtime/project-db-registry.ts#L544-L585)
- [app/config/platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)

## Architecture Overview
Environment and secret handling spans multiple layers:
- Compose orchestrates services and injects environment variables
- Installer generates secure production configuration
- Server reads environment via a resolver
- Provisioning writes workspace `.env` with managed keys protected from client mutation
- Secret vault encrypts sensitive data and hashes tokens for verification
- Registry persists encrypted secrets and supports rotation
- Docker orchestrator merges safe env vars before spawning containers

```mermaid
sequenceDiagram
participant Admin as "Admin"
participant Installer as "install-server.sh"
participant Compose as "docker-compose.production.yml"
participant Server as "App Server"
participant Resolver as "db/client.ts"
participant Vault as "project-db-secret-vault.ts"
participant Registry as "project-db-registry.ts"
participant Provision as "project-db-provisioning.ts"
participant Docker as "docker-orchestrator.ts"
Admin->>Installer : Run one-click installer
Installer->>Compose : Generate .env.production
Installer->>Compose : Start stack
Compose->>Server : Load env_file and environment
Server->>Resolver : resolveEnvVar(...)
Provision->>Vault : sealSecret(...)
Provision->>Registry : storeSecret(...)
Provision->>Provision : syncDatabaseEnvToWorkspace(...)
Provision->>Docker : writeWorkspaceEnvVars(.env)
Docker-->>Server : Container env merged safely
```

**Diagram sources**
- [deploy/install-server.sh:104-158](file://deploy/install-server.sh#L104-L158)
- [docker-compose.production.yml:99-152](file://docker-compose.production.yml#L99-L152)
- [app/lib/.server/db/client.ts](file://app/lib/.server/db/client.ts)
- [app/lib/.server/runtime/project-db-secret-vault.ts:65-114](file://app/lib/.server/runtime/project-db-secret-vault.ts#L65-L114)
- [app/lib/.server/runtime/project-db-registry.ts:544-585](file://app/lib/.server/runtime/project-db-registry.ts#L544-L585)
- [app/lib/.server/runtime/project-db-provisioning.ts:292-322](file://app/lib/.server/runtime/project-db-provisioning.ts#L292-L322)
- [app/lib/.server/runtime/docker-orchestrator.ts:1048-1095](file://app/lib/.server/runtime/docker-orchestrator.ts#L1048-L1095)

## Detailed Component Analysis

### Environment Loading and Profiles
- Development and prebuilt profiles use `.env` and `.env.local` with explicit environment overrides for ports, logging, and runtime behavior.
- Production profile loads `.env.local` and `.env.production` and sets hardened defaults such as `NODE_ENV=production`, sandbox resource limits, and internal networks.
- The installer generates `.env.production` with strong random secrets and sensible defaults, then starts the production stack.

```mermaid
flowchart TD
Start(["Start Compose"]) --> Profile{"Profile selected?"}
Profile --> |development| DevEnv["Load .env and .env.local<br/>Set dev flags"]
Profile --> |prebuilt| PreEnv["Load .env and .env.local<br/>Prebuilt image"]
Profile --> |production| ProdEnv["Load .env.local and .env.production<br/>Hardened defaults"]
DevEnv --> Run["Run app-prod or app-dev"]
PreEnv --> Run
ProdEnv --> Run
```

**Diagram sources**
- [docker-compose.yaml:25-125](file://docker-compose.yaml#L25-L125)
- [docker-compose.production.yml:83-152](file://docker-compose.production.yml#L83-L152)
- [deploy/install-server.sh:104-158](file://deploy/install-server.sh#L104-L158)

**Section sources**
- [docker-compose.yaml:25-125](file://docker-compose.yaml#L25-L125)
- [docker-compose.production.yml:83-152](file://docker-compose.production.yml#L83-L152)
- [deploy/install-server.sh:104-158](file://deploy/install-server.sh#L104-L158)

### Secret Management and Vault
- Secrets are encrypted at rest using AES-256-GCM with a key derived from a server secret resolved via environment variables.
- Tokens are hashed with SHA-256 and compared using constant-time comparison.
- The registry stores both encrypted secrets and their hashes; decryption occurs only on the server side.
- If the vault is not configured, operations fail fast rather than leaking or downgrading security.

```mermaid
classDiagram
class SecretVault {
+isSecretVaultConfigured(env) bool
+sealSecret(plaintext, env) SealedSecret
+openSecret(sealed, env) string
+hashSecret(plaintext) string
+verifySecretHash(candidate, expectedHash) bool
}
class Registry {
+storeSecret(input) void
+readSecrets(instanceId) Secrets | null
}
class Provisioning {
+provisionProjectDatabase(input) Result
+syncDatabaseEnvToWorkspace(input) void
+removeManagedDatabaseEnvVars(vars) Record
}
SecretVault <.. Registry : "encrypts/decrypts"
Registry <.. Provisioning : "persists/reads"
```

**Diagram sources**
- [app/lib/.server/runtime/project-db-secret-vault.ts:65-114](file://app/lib/.server/runtime/project-db-secret-vault.ts#L65-L114)
- [app/lib/.server/runtime/project-db-registry.ts:544-585](file://app/lib/.server/runtime/project-db-registry.ts#L544-L585)
- [app/lib/.server/runtime/project-db-provisioning.ts:346-467](file://app/lib/.server/runtime/project-db-provisioning.ts#L346-L467)

**Section sources**
- [app/lib/.server/runtime/project-db-secret-vault.ts:1-124](file://app/lib/.server/runtime/project-db-secret-vault.ts#L1-L124)
- [app/lib/.server/runtime/project-db-registry.ts:544-585](file://app/lib/.server/runtime/project-db-registry.ts#L544-L585)
- [app/lib/.server/runtime/project-db-provisioning.ts:346-467](file://app/lib/.server/runtime/project-db-provisioning.ts#L346-L467)

### Workspace Environment Variables
- Workspace `.env` files are parsed and serialized with strict key validation and value escaping.
- Managed database keys are protected from browser mutation; attempts to overwrite them return an error.
- The API validates payloads and supports set, replace, and delete operations.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.project-db.env.ts"
participant Provision as "project-db-provisioning.ts"
participant Docker as "docker-orchestrator.ts"
Client->>Route : POST {workspaceId, action, key, value, variables}
Route->>Route : Validate payload
alt op === 'replace'
Route->>Provision : writeWorkspaceEnvVars(variables)
else op === 'delete'
Route->>Provision : readWorkspaceEnvVars()
Route->>Provision : writeWorkspaceEnvVars(current without key)
else op === 'set'
Route->>Route : Check protected keys
Route->>Provision : writeWorkspaceEnvVars(current with key=value)
end
Provision->>Docker : fsWriteFile('.env')
Docker-->>Route : Success
Route-->>Client : {ok : true}
```

**Diagram sources**
- [app/routes/api.project-db.env.ts:67-129](file://app/routes/api.project-db.env.ts#L67-L129)
- [app/lib/.server/runtime/project-db-provisioning.ts:218-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L283)
- [app/lib/.server/runtime/docker-orchestrator.ts:1048-1095](file://app/lib/.server/runtime/docker-orchestrator.ts#L1048-L1095)

**Section sources**
- [app/routes/api.project-db.env.ts:67-129](file://app/routes/api.project-db.env.ts#L67-L129)
- [app/lib/.server/runtime/project-db-provisioning.ts:218-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L283)

### Platform Configuration and Feature Flags
- Platform configuration defines product metadata and toggles for external connectors and deployments.
- Disabled cloud routes return a consistent error response indicating the feature is disabled in this version.

**Section sources**
- [app/config/platform.ts:1-45](file://app/config/platform.ts#L1-L45)

### Desktop Secret Storage
- Electron main process uses OS-safe storage to encrypt and persist local API keys.
- Plain-text legacy entries are cleaned up automatically when decrypted.

**Section sources**
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)

## Dependency Analysis
- Compose depends on environment files and profiles to configure services.
- Server modules depend on the environment resolver to obtain runtime configuration.
- Provisioning depends on the secret vault and registry to manage sensitive data.
- Docker orchestrator depends on workspace `.env` parsing and safe filtering before injecting environment variables into containers.

```mermaid
graph LR
Compose["docker-compose.*"] --> EnvResolver["db/client.ts"]
EnvResolver --> Provision["project-db-provisioning.ts"]
Provision --> Vault["project-db-secret-vault.ts"]
Provision --> Registry["project-db-registry.ts"]
Provision --> Docker["docker-orchestrator.ts"]
Route["api.project-db.env.ts"] --> Provision
Route --> Docker
```

**Diagram sources**
- [docker-compose.yaml:25-125](file://docker-compose.yaml#L25-L125)
- [docker-compose.production.yml:83-152](file://docker-compose.production.yml#L83-L152)
- [app/lib/.server/db/client.ts](file://app/lib/.server/db/client.ts)
- [app/lib/.server/runtime/project-db-provisioning.ts:218-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L283)
- [app/lib/.server/runtime/project-db-secret-vault.ts:65-114](file://app/lib/.server/runtime/project-db-secret-vault.ts#L65-L114)
- [app/lib/.server/runtime/project-db-registry.ts:544-585](file://app/lib/.server/runtime/project-db-registry.ts#L544-L585)
- [app/lib/.server/runtime/docker-orchestrator.ts:1048-1095](file://app/lib/.server/runtime/docker-orchestrator.ts#L1048-L1095)
- [app/routes/api.project-db.env.ts:67-129](file://app/routes/api.project-db.env.ts#L67-L129)

**Section sources**
- [docker-compose.yaml:25-125](file://docker-compose.yaml#L25-L125)
- [docker-compose.production.yml:83-152](file://docker-compose.production.yml#L83-L152)
- [app/lib/.server/runtime/project-db-provisioning.ts:218-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L283)
- [app/lib/.server/runtime/project-db-secret-vault.ts:65-114](file://app/lib/.server/runtime/project-db-secret-vault.ts#L65-L114)
- [app/lib/.server/runtime/project-db-registry.ts:544-585](file://app/lib/.server/runtime/project-db-registry.ts#L544-L585)
- [app/lib/.server/runtime/docker-orchestrator.ts:1048-1095](file://app/lib/.server/runtime/docker-orchestrator.ts#L1048-L1095)
- [app/routes/api.project-db.env.ts:67-129](file://app/routes/api.project-db.env.ts#L67-L129)

## Performance Considerations
- Use connection pooling for database administration pools to avoid excessive overhead during provisioning and repair flows.
- Avoid unnecessary re-parsing of workspace `.env`; cache parsed results within request scope where appropriate.
- Prefer minimal environment variable injection into containers; filter unsafe keys to reduce startup latency and risk.
- Keep secret encryption/decryption calls scoped to provisioning paths to minimize cryptographic overhead in hot paths.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Service does not start due to missing environment variables
  - Ensure `.env.local` and `.env.production` exist and contain required keys like `SESSION_SECRET`, `POSTGRES_PASSWORD`, and `PROJECT_DB_PASSWORD`.
  - Verify that Compose loads `env_file` correctly and that overrides in `environment` take precedence.
- Database connectivity failures
  - Confirm `DATABASE_URL` and `PROJECT_DB_ADMIN_URL` are correct and reachable from the app container.
  - Check health endpoints for PostgreSQL and project database services.
- Secret vault unavailable
  - Set `CODEART_DB_SECRET_KEY` or fallback secrets so the vault can derive an encryption key.
  - If vault is misconfigured, provisioning will fail early; inspect logs for vault errors.
- Workspace `.env` mutations blocked
  - Protected keys cannot be overwritten from the browser; use server-side APIs or direct file edits if necessary.
- Docker environment setup
  - Use the helper script to synchronize `.env.local` to `.env` for Docker Compose compatibility.
- Production readiness checks
  - After installation, verify `/api/ready` responds successfully; otherwise inspect container status and logs.

**Section sources**
- [docker-compose.production.yml:99-152](file://docker-compose.production.yml#L99-L152)
- [deploy/install-server.sh:104-158](file://deploy/install-server.sh#L104-L158)
- [app/lib/.server/runtime/project-db-secret-vault.ts:65-114](file://app/lib/.server/runtime/project-db-secret-vault.ts#L65-L114)
- [app/routes/api.project-db.env.ts:67-129](file://app/routes/api.project-db.env.ts#L67-L129)
- [scripts/setup-env.sh:1-41](file://scripts/setup-env.sh#L1-L41)
- [DEPLOY.md:68-107](file://DEPLOY.md#L68-L107)

## Conclusion
This system enforces secure, auditable, and environment-isolated configuration management:
- Environments are clearly separated via Compose profiles and env_file precedence
- Secrets are encrypted at rest and hashed for verification, with server-only access
- Workspace `.env` files are validated and protected against unauthorized changes
- Installation and deployment scripts generate secure defaults and verify readiness
- Platform configuration centralizes feature toggles for consistency across deployments

[No sources needed since this section summarizes without analyzing specific files]