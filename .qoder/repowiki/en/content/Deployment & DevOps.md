# Deployment & DevOps

<cite>
**Referenced Files in This Document**
- [DEPLOY.md](file://DEPLOY.md)
- [Dockerfile](file://Dockerfile)
- [docker-compose.yaml](file://docker-compose.yaml)
- [docker-compose.production.yml](file://docker-compose.production.yml)
- [vite.config.ts](file://vite.config.ts)
- [wrangler.jsonc](file://wrangler.jsonc)
- [.github/workflows/ci.yaml](file://.github/workflows/ci.yaml)
- [.github/workflows/docker.yaml](file://.github/workflows/docker.yaml)
- [deploy/install-server.sh](file://deploy/install-server.sh)
- [deploy/backup.sh](file://deploy/backup.sh)
- [deploy/restore.sh](file://deploy/restore.sh)
- [package.json](file://package.json)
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
10. [Appendices](#appendices)

## Introduction
This document provides comprehensive deployment and DevOps guidance for the CodeArt application. It covers build processes, Docker containerization, CI/CD pipeline setup, environment configuration, and production deployment strategies across multiple targets: Cloudflare Workers, traditional servers (Nginx/Caddy), and containerized deployments using Docker Compose. It also documents asset optimization via Vite, environment variable management, database migrations, backup and recovery procedures, monitoring, scaling considerations, load balancing, SSL certificate management, disaster recovery planning, automation, rollback procedures, and operational monitoring approaches.

## Project Structure
The project is organized to support multi-target builds and secure production deployments:
- Frontend and SSR are built with React Router and Vite, producing optimized client and server bundles.
- Dockerfiles define multi-stage builds for development and production images.
- Docker Compose files orchestrate services including PostgreSQL databases, a hardened Docker socket proxy, Nginx reverse proxy, and the main application server.
- GitHub Actions workflows implement CI validation and Docker image publishing.
- Deployment scripts automate installation, SSL provisioning, backups, and restores.

```mermaid
graph TB
subgraph "Build"
A["Vite + React Router<br/>vite.config.ts"] --> B["Node.js Server<br/>server/index.mjs"]
end
subgraph "Container Runtime"
C["Docker Image<br/>Dockerfile"] --> D["App Container<br/>app-prod"]
E["PostgreSQL Primary<br/>postgres"]
F["PostgreSQL Projects<br/>project-db"]
G["Docker Socket Proxy<br/>docker-socket-proxy"]
H["Nginx Reverse Proxy<br/>nginx"]
end
subgraph "CI/CD"
I["GitHub Actions CI<br/>.github/workflows/ci.yaml"]
J["GitHub Actions Docker Publish<br/>.github/workflows/docker.yaml"]
end
subgraph "Deployment Scripts"
K["Install Server<br/>deploy/install-server.sh"]
L["Backup<br/>deploy/backup.sh"]
M["Restore<br/>deploy/restore.sh"]
end
A --> C
B --> D
D --> E
D --> F
D --> G
H --> D
I --> C
J --> C
K --> D
L --> E
L --> F
M --> E
M --> F
```

**Diagram sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [Dockerfile:1-108](file://Dockerfile#L1-L108)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [.github/workflows/ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [.github/workflows/docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [deploy/backup.sh:1-39](file://deploy/backup.sh#L1-L39)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)

**Section sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [Dockerfile:1-108](file://Dockerfile#L1-L108)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [.github/workflows/ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [.github/workflows/docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [deploy/backup.sh:1-39](file://deploy/backup.sh#L1-L39)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)

## Core Components
- Build system: Vite with React Router plugin, CSS optimization, dependency pre-bundling, and environment-specific defines.
- Container runtime: Multi-stage Dockerfile producing production and development images; health checks and Node server entrypoint.
- Orchestration: Docker Compose defining primary and project databases, hardened Docker socket proxy, app server, and Nginx edge proxy.
- CI/CD: GitHub Actions jobs for type checking, linting, tests, Docker build validation, and publishing multi-arch images to GHCR.
- Deployment automation: One-click installer script generating secure environment variables, building sandbox image, configuring firewall, and launching stack with optional Caddy SSL or Nginx HTTP.
- Backup and recovery: Scripts that dump both PostgreSQL instances and archive storage directories, verify integrity, and perform destructive restore only with explicit confirmation.

**Section sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [Dockerfile:1-108](file://Dockerfile#L1-L108)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [.github/workflows/ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [.github/workflows/docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [deploy/backup.sh:1-39](file://deploy/backup.sh#L1-L39)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)

## Architecture Overview
The production architecture uses a hardened, network-isolated design:
- The main application server runs inside a container with strict resource limits and no direct access to the Docker socket; it communicates through a restricted docker-socket-proxy.
- Two PostgreSQL instances are isolated on an internal network: one for SaaS data and another dedicated to user-generated projects.
- Nginx acts as the edge reverse proxy handling HTTP, WebSocket terminal streams, SSE live previews, and optionally TLS termination when paired with Caddy.
- Health checks and readiness endpoints ensure safe rollouts and automated monitoring.

```mermaid
graph TB
Client["Browser / API Clients"] --> Nginx["Nginx Edge Proxy"]
Nginx --> App["CodeArt App Server"]
App --> PGPrimary["PostgreSQL Primary"]
App --> PGProjects["PostgreSQL Projects"]
App --> DockerProxy["Docker Socket Proxy"]
DockerProxy --> HostDocker["Host Docker Engine"]
```

**Diagram sources**
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

## Detailed Component Analysis

### Vite Build Configuration and Asset Optimization
- Environment loading: Dotenv loads `.env.local` and `.env`, exposing selected prefixes to the client.
- Client/server separation: SSR externalizes Node-only modules; client manifest is enabled for parallel builds under Cloudflare plugin.
- Chunking strategy: Manual chunks split vendor libraries (React, AI SDKs, UI components), editor dependencies, and terminal packages to improve caching and reduce initial bundle size.
- Dependency pre-bundling: Extensive include list ensures stable dev performance and avoids first-load invalidation.
- Plugins: Browser polyfills for Buffer/process/global, UnoCSS, Chrome 129 workaround middleware, and a Docker runtime gateway plugin attaching WebSocket and preview handlers.
- CSS optimization: CSS modules are optimized during production builds.

```mermaid
flowchart TD
Start(["Vite Config Entry"]) --> LoadEnv["Load .env.local/.env"]
LoadEnv --> Define["Define process.env.NODE_ENV"]
Define --> Resolve["Resolve aliases (~)"]
Resolve --> Server["Dev Server Headers & Watch Rules"]
Server --> Build["Build Options (target, manualChunks, cssCodeSplit)"]
Build --> OptimizeDeps["Pre-bundle Dependencies"]
OptimizeDeps --> Environments["Client Env Defines & Manifest"]
Environments --> Plugins["Plugins: Polyfills, React Router, UnoCSS, Docker Gateway"]
Plugins --> End(["Bundles Ready"])
```

**Diagram sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)

**Section sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)

### Docker Containerization Strategy
- Multi-stage build: Separate stages for CLI tools, dependencies, production runtime, and development.
- Production stage: Installs curl, CA certs, Chromium, Codex CLI; exposes port 5173; includes HEALTHCHECK against `/api/health`.
- Development stage: Runs dev server with host binding and HMR settings.
- Non-sensitive build args: VITE_LOG_LEVEL and DEFAULT_NUM_CTX are passed into runtime env.

```mermaid
classDiagram
class Dockerfile {
+build_stage()
+prod_deps_stage()
+production_stage()
+development_stage()
+healthcheck()
}
```

**Diagram sources**
- [Dockerfile:1-108](file://Dockerfile#L1-L108)

**Section sources**
- [Dockerfile:1-108](file://Dockerfile#L1-L108)

### Docker Compose Orchestration
- Services:
  - postgres: Primary SaaS database with health check.
  - project-db: Isolated per-project database accessible from app and sandbox networks.
  - docker-socket-proxy: Hardened proxy restricting Docker operations.
  - app-prod: Main application server with strict env, volumes, and health check against `/api/ready`.
  - nginx: Edge reverse proxy templated via NGINX_ENVSUBST.
- Networks:
  - codeart-internal: Internal-only network shielding DB and socket proxy.
  - codeart-edge: Bridge network between nginx and app-prod.
  - codeart-sandbox: Isolated sandbox network with ICC disabled.
- Volumes: Persistent data for primary and project databases.

```mermaid
graph TB
subgraph "codeart-internal"
PG["postgres"]
PDB["project-db"]
DP["docker-socket-proxy"]
APP["app-prod"]
end
subgraph "codeart-edge"
NGINX["nginx"]
end
subgraph "codeart-sandbox"
SB["User Sandbox Containers"]
end
NGINX --> APP
APP --> PG
APP --> PDB
APP --> DP
SB -.->|Preview Ports| APP
```

**Diagram sources**
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

**Section sources**
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [docker-compose.yaml:1-155](file://docker-compose.yaml#L1-L155)

### CI/CD Pipeline Setup
- CI job:
  - Checkout, setup-and-build action, cache TypeScript compilation and ESLint caches.
  - Run typecheck, lint, tests, and upload coverage artifacts.
  - Validate Docker production and development targets and compose configuration.
- Docker publish job:
  - Triggers on pushes to main/stable and tags.
  - Builds multi-arch images (linux/amd64, linux/arm64) targeting production stage.
  - Pushes to GHCR with metadata tags (latest, stable, tag, short SHA).
  - Verifies manifest after push.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant GH as "GitHub Actions"
participant Build as "Docker Buildx"
participant Reg as "GHCR"
Dev->>GH : Push to main/stable or tag
GH->>GH : ci.yaml (typecheck, lint, test)
GH->>Build : docker build --target codeart-production
Build-->>GH : Build success
GH->>Reg : docker build-push (multi-arch)
Reg-->>GH : Image published
GH->>GH : imagetools inspect manifest
```

**Diagram sources**
- [.github/workflows/ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [.github/workflows/docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)

**Section sources**
- [.github/workflows/ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [.github/workflows/docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)

### Production Deployment Strategies

#### Traditional Servers (Nginx/Caddy)
- One-click installer:
  - Detects and installs Docker Engine and Compose v2 if missing.
  - Generates secure random secrets for session, database passwords, and admin credentials.
  - Creates `.env.production` with required variables and file permissions.
  - Builds sandbox image and configures UFW firewall rules.
  - Launches stack with Caddy (automatic Let’s Encrypt TLS) when domain provided, otherwise Nginx on port 80.
  - Polls `/api/ready` until service is healthy.
- SSL options:
  - Caddy pattern available for automatic certificate issuance.
  - Nginx template supports WebSocket terminal and SSE streaming.

```mermaid
flowchart TD
Start(["Run install-server.sh"]) --> CheckDocker["Check Docker & Compose"]
CheckDocker --> GenerateSecrets["Generate Secrets (.env.production)"]
GenerateSecrets --> BuildSandbox["Build codeart-sandbox image"]
BuildSandbox --> Firewall["Configure UFW (if active)"]
Firewall --> ChooseTLS{"Domain Provided?"}
ChooseTLS --> |Yes| Caddy["Launch with Caddy (HTTPS)"]
ChooseTLS --> |No| Nginx["Launch with Nginx (HTTP)"]
Caddy --> Ready["Poll /api/ready"]
Nginx --> Ready
Ready --> Done(["Service Ready"])
```

**Diagram sources**
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)

**Section sources**
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [DEPLOY.md:1-107](file://DEPLOY.md#L1-L107)

#### Containerized Deployments (Docker Compose)
- Profiles:
  - default/development: app-dev with hot reload and bind mounts.
  - production: app-prod with strict env, volumes, and health checks.
  - prebuilt: app-prebuild using a prebuilt image.
- Networking:
  - Strict internal network isolates sensitive services.
  - Edge network connects nginx and app-prod.
  - Sandbox network disables inter-container communication.
- Persistence:
  - Named volumes for PostgreSQL data.
  - Host-mounted workspaces and published directories.

**Section sources**
- [docker-compose.yaml:1-155](file://docker-compose.yaml#L1-L155)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

#### Cloudflare Workers Target
- Wrangler configuration:
  - Points to workers/app.ts as the main entry.
  - Enables nodejs_compat compatibility flags.
  - Uploads source maps and enables observability.
- Note: The Vite config includes comments indicating Cloudflare plugin usage and parallel client/server builds requiring explicit manifest requests.

**Section sources**
- [wrangler.jsonc:1-11](file://wrangler.jsonc#L1-L11)
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)

### Environment Variable Management
- Vite envPrefix: Exposes VITE_*, OPENAI_LIKE_API_BASE_URL/MODELS, OLLAMA_API_BASE_URL, LMSTUDIO_API_BASE_URL, TOGETHER_API_BASE_URL to the client.
- Docker Compose: Loads .env and .env.local; passes API keys and runtime settings to containers.
- Installer: Generates secure SESSION_SECRET, POSTGRES_PASSWORD, PROJECT_DB_PASSWORD, and admin credentials; writes .env.production with restrictive permissions.

**Section sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [docker-compose.yaml:1-155](file://docker-compose.yaml#L1-L155)
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)

### Database Migrations, Backup, and Recovery
- Backups:
  - Dumps primary and project databases using pg_dump in custom format.
  - Archives workspaces and published storage.
  - Generates manifest and SHA256 checksums; creates latest symlink.
- Restores:
  - Requires explicit RESTORE_CONFIRM=YES.
  - Validates backup directory and checksums.
  - Drops and recreates databases, restores dumps, extracts storage archive, and restarts services.

```mermaid
flowchart TD
BackupStart(["Backup"]) --> DumpPG["pg_dump primary & project-db"]
DumpPG --> ArchiveStorage["Archive workspaces/published"]
ArchiveStorage --> Manifest["Create manifest.txt + SHA256SUMS"]
Manifest --> LinkLatest["Symlink latest -> timestamp dir"]
LinkLatest --> BackupEnd(["Backup Complete"])
RestoreStart(["Restore"]) --> Confirm{"RESTORE_CONFIRM=YES?"}
Confirm --> |No| Abort["Abort"]
Confirm --> |Yes| Validate["Validate backup dir + checksums"]
Validate --> StopServices["Stop app-prod/nginx/caddy"]
StopServices --> DropRecreate["Drop & recreate databases"]
DropRecreate --> RestoreDump["pg_restore primary & project-db"]
RestoreDump --> ExtractStorage["Extract storage.tar.gz"]
ExtractStorage --> Restart["Restart app-prod/nginx"]
Restart --> RestoreEnd(["Restore Complete"])
```

**Diagram sources**
- [deploy/backup.sh:1-39](file://deploy/backup.sh#L1-L39)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)

**Section sources**
- [deploy/backup.sh:1-39](file://deploy/backup.sh#L1-L39)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)
- [DEPLOY.md:1-107](file://DEPLOY.md#L1-L107)

### Monitoring and Health Checks
- Application health endpoint: `/api/health` used by Docker HEALTHCHECK.
- Readiness endpoint: `/api/ready` polled by installer and Compose healthcheck.
- Observability: Enabled in Wrangler configuration for Cloudflare Workers.

**Section sources**
- [Dockerfile:1-108](file://Dockerfile#L1-L108)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [wrangler.jsonc:1-11](file://wrangler.jsonc#L1-L11)

### Scaling Considerations and Load Balancing
- Horizontal scaling:
  - Multiple app-prod containers behind Nginx can be scaled; ensure shared stateless sessions via external store if needed.
- Resource limits:
  - CPU, memory, and PID limits configured for sandbox containers.
  - Workspace size limits enforced via CODEART_MAX_WORKSPACE_MB.
- Network isolation:
  - Internal networks shield databases and socket proxy.
  - Sandbox network disables inter-container communication.
- Preview and publishing:
  - Preview upstream host and origin configurable; published root mounted for serving generated apps.

**Section sources**
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

### SSL Certificate Management
- Automatic TLS:
  - Caddy configuration pattern provisions Let’s Encrypt certificates when a domain is supplied.
- Manual TLS:
  - Nginx template supports SSL termination; installer switches to Nginx HTTP when no domain is provided.

**Section sources**
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [DEPLOY.md:1-107](file://DEPLOY.md#L1-L107)

### Disaster Recovery Planning
- Automated pre-upgrade backups:
  - Installer performs backup before upgrade if a running production stack exists.
- Integrity verification:
  - Restore validates SHA256 checksums before proceeding.
- Explicit destructive operations:
  - Restore requires explicit confirmation to prevent accidental data loss.

**Section sources**
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)

### Deployment Automation and Rollback Procedures
- Automation:
  - CI validates builds and tests; Docker publish workflow builds and pushes multi-arch images.
  - Installer automates environment generation, firewall configuration, and stack launch.
- Rollback:
  - Use previous tagged images from GHCR.
  - Re-run installer with existing `.env.production` to redeploy known-good stack.
  - Restore from last verified backup if data corruption occurs.

**Section sources**
- [.github/workflows/docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [deploy/backup.sh:1-39](file://deploy/backup.sh#L1-L39)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)

## Dependency Analysis
Key runtime and build-time dependencies relevant to deployment:
- Node.js and pnpm versions enforced via engines field.
- Wrangler for Cloudflare Workers deployment.
- Electron builder for desktop packaging (not covered here but present in scripts).
- React Router and Vite plugins for SSR and client bundling.

```mermaid
graph TB
Pkg["package.json"] --> Scripts["Scripts: build, start, dockerstart"]
Pkg --> Deps["Dependencies: react-router, vite, wrangler"]
Pkg --> Engines["Engines: node >=22.12.0, pnpm >=9.15.9"]
```

**Diagram sources**
- [package.json:1-247](file://package.json#L1-L247)

**Section sources**
- [package.json:1-247](file://package.json#L1-L247)

## Performance Considerations
- Vite chunking reduces initial payload and improves caching for vendor libraries.
- Pre-bundling critical dependencies accelerates dev server startup and avoids first-load invalidation.
- CSS modules optimization minimizes stylesheet overhead in production.
- Docker HEALTHCHECK and readiness polling ensure fast detection of unhealthy instances.
- Resource limits for sandbox containers prevent runaway workloads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Service not ready:
  - Verify `/api/ready` responds; installer polls this endpoint.
  - Check container logs for app-prod and nginx.
- Database connectivity:
  - Ensure DATABASE_URL and PROJECT_DB_ADMIN_URL point to correct hosts and ports.
  - Confirm health checks pass for postgres and project-db.
- SSL issues:
  - If using Caddy, confirm domain DNS resolves and ports 80/443 are open.
  - For Nginx, validate template variables and certificate paths.
- Restore failures:
  - Ensure RESTORE_CONFIRM=YES is set.
  - Validate backup directory contains primary.dump, project.dump, and SHA256SUMS.

**Section sources**
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [deploy/install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [deploy/restore.sh:1-36](file://deploy/restore.sh#L1-L36)

## Conclusion
The CodeArt deployment model emphasizes security, reliability, and scalability. Vite-based builds produce optimized assets, while Docker Compose orchestrates a hardened runtime with isolated networks and restricted Docker socket access. CI/CD pipelines validate builds and publish multi-arch images, and the installer automates secure environment setup, SSL provisioning, and stack launch. Backup and restore scripts provide robust disaster recovery with explicit safeguards. Operational monitoring leverages health and readiness endpoints, and resource limits protect against abuse. Together, these practices enable confident deployments across Cloudflare Workers, traditional servers, and containerized environments.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Quick Commands Reference
- Local development:
  - `pnpm run dev`
  - `pnpm run electron:dev`
- Production build and start:
  - `pnpm run build && pnpm run start`
- Docker:
  - `pnpm run dockerbuild:prod`
  - `docker compose -f docker-compose.production.yml up -d`
- Cloudflare Workers:
  - `pnpm run deploy`

**Section sources**
- [package.json:1-247](file://package.json#L1-L247)
- [DEPLOY.md:1-107](file://DEPLOY.md#L1-L107)