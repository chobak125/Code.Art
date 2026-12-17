# Connection Setup & Authentication

<cite>
**Referenced Files in This Document**
- [ConnectionForm.tsx](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [phase6-supabase-removal.spec.ts](file://tests/unit/phase6-supabase-removal.spec.ts)
- [phase7-project-database-isolation.spec.ts](file://tests/unit/phase7-project-database-isolation.spec.ts)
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
This document explains how connection setup and authentication are implemented for service integrations, with a focus on token-based flows, environment variable configuration, manual token entry, initialization sequence, error handling, and connection testing. It also provides step-by-step guidance for obtaining tokens, configuring environment variables, and troubleshooting common issues. Security considerations for token storage and transmission are included.

Important context: Supabase as an external database connector has been removed from the active product path. The repository enforces this through tests that forbid Supabase-related patterns and routes. Legacy metadata migration exists to safely transition projects away from external credentials. For current database connectivity, the project uses an internal project database mechanism rather than direct Supabase client usage.

## Project Structure
The connection UI is built from a reusable form component used by service tabs. A concrete example shows how environment variables and manual token input are presented together. Server-side provisioning writes runtime tokens into workspace environment files without exposing them to the browser.

```mermaid
graph TB
subgraph "UI Layer"
CF["ConnectionForm.tsx"]
VC["VercelConnection.tsx"]
end
subgraph "Server Layer"
LDM["legacy-database-migration.ts"]
PDP["project-db-provisioning.ts"]
end
subgraph "Tests"
T1["phase6-supabase-removal.spec.ts"]
T2["phase7-project-database-isolation.spec.ts"]
end
VC --> CF
CF --> |"User enters token or env var"| PDP
LDM --> |"Legacy metadata only"| PDP
T1 --> |"Policy enforcement"| CF
T2 --> |"Env isolation rules"| PDP
```

**Diagram sources**
- [ConnectionForm.tsx:31-142](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx#L31-L142)
- [VercelConnection.tsx:159-180](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L159-L180)
- [legacy-database-migration.ts:1-40](file://app/lib/.server/persistence/legacy-database-migration.ts#L1-L40)
- [project-db-provisioning.ts:285-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L285-L332)
- [phase6-supabase-removal.spec.ts:56-118](file://tests/unit/phase6-supabase-removal.spec.ts#L56-L118)
- [phase7-project-database-isolation.spec.ts:123-161](file://tests/unit/phase7-project-database-isolation.spec.ts#L123-L161)

**Section sources**
- [ConnectionForm.tsx:31-142](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx#L31-L142)
- [VercelConnection.tsx:159-180](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L159-L180)
- [legacy-database-migration.ts:1-40](file://app/lib/.server/persistence/legacy-database-migration.ts#L1-L40)
- [project-db-provisioning.ts:285-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L285-L332)
- [phase6-supabase-removal.spec.ts:56-118](file://tests/unit/phase6-supabase-removal.spec.ts#L56-L118)
- [phase7-project-database-isolation.spec.ts:123-161](file://tests/unit/phase7-project-database-isolation.spec.ts#L123-L161)

## Core Components
- ConnectionForm: A reusable React component that renders token input, optional environment variable hints, token type selection, connect/disconnect actions, and error display. It supports both manual token entry and automatic connection via environment variables.
- VercelConnection: Demonstrates how to present environment variable configuration alongside manual token entry, including debug indicators for token presence and user state.
- Legacy Database Migration: Reads legacy metadata (including retired Supabase identifiers) but intentionally drops credential fields during migration.
- Project DB Provisioning: Writes server-only runtime tokens into workspace .env files and constructs safe DSNs; removes managed keys when cleaning env.

Key responsibilities:
- UI collects tokens and displays environment variable tips.
- Server writes runtime tokens securely into isolated workspace environments.
- Tests enforce no Supabase client SDK or environment variables in the active product path.

**Section sources**
- [ConnectionForm.tsx:31-142](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx#L31-L142)
- [VercelConnection.tsx:159-180](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L159-L180)
- [legacy-database-migration.ts:1-40](file://app/lib/.server/persistence/legacy-database-migration.ts#L1-L40)
- [project-db-provisioning.ts:285-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L285-L332)
- [phase6-supabase-removal.spec.ts:56-118](file://tests/unit/phase6-supabase-removal.spec.ts#L56-L118)

## Architecture Overview
Token-based authentication follows a clear separation between client and server:
- Client UI presents token input and environment variable hints.
- Server provisions runtime tokens into workspace .env files.
- Tests ensure no external Supabase dependencies leak into the active product path.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "ConnectionForm / Service Tab"
participant Env as "Environment Variables"
participant Server as "Project DB Provisioning"
participant Workspace as "Workspace .env"
User->>UI : Enter token or set env var
UI->>Env : Read configured env vars
UI->>Server : Submit token/connection request
Server->>Workspace : Write runtime tokens (server-only)
Server-->>UI : Success or error response
UI-->>User : Show connected state or error message
```

[No diagram sources needed since this diagram shows conceptual workflow, not actual code structure]

## Detailed Component Analysis

### ConnectionForm Component
Responsibilities:
- Renders token input field with password masking.
- Displays optional environment variable hint for automatic connection.
- Supports multiple token types and descriptions.
- Provides connect/disconnect actions and error rendering.

```mermaid
flowchart TD
Start(["Render Form"]) --> CheckEnv["Show Environment Variable Hint"]
CheckEnv --> TokenInput["Render Token Input"]
TokenInput --> TokenType{"Multiple Token Types?"}
TokenType --> |Yes| TypeSelect["Render Token Type Selector"]
TokenType --> |No| ConnectButton["Render Connect Button"]
TypeSelect --> ConnectButton
ConnectButton --> OnSubmit{"onConnect called"}
OnSubmit --> Validate["Validate Token and Context"]
Validate --> Success{"Valid?"}
Success --> |Yes| Connected["Set Connected State"]
Success --> |No| Error["Display Error Message"]
Connected --> End(["Done"])
Error --> End
```

**Diagram sources**
- [ConnectionForm.tsx:31-142](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx#L31-L142)

**Section sources**
- [ConnectionForm.tsx:31-142](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx#L31-L142)

### VercelConnection Example
Highlights:
- Shows how to present environment variable configuration alongside manual token entry.
- Includes debug indicators for token presence and user state.

```mermaid
flowchart TD
Start(["Service Tab Render"]) --> EnvTip["Display Environment Variable Tip"]
EnvTip --> ManualEntry["Manual Token Entry Field"]
ManualEntry --> DebugInfo["Debug Indicators"]
DebugInfo --> ConnectAction["Connect Action"]
ConnectAction --> Result{"Connection Result"}
Result --> |Success| ConnectedState["Connected State"]
Result --> |Failure| ErrorState["Error State"]
```

**Diagram sources**
- [VercelConnection.tsx:159-180](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L159-L180)

**Section sources**
- [VercelConnection.tsx:159-180](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L159-L180)

### Legacy Database Migration
Purpose:
- Safely reads legacy metadata that may include retired Supabase identifiers.
- Drops credential fields during migration to prevent leakage.

```mermaid
flowchart TD
Start(["Read Legacy Metadata"]) --> DetectLegacy["Detect Legacy External Markers"]
DetectLegacy --> ExtractFields["Extract Fields"]
ExtractFields --> DropCreds["Drop Credential Fields"]
DropCreds --> Migrate["Migrate to Internal Project Database Identity"]
Migrate --> End(["Return Safe Metadata"])
```

**Diagram sources**
- [legacy-database-migration.ts:1-40](file://app/lib/.server/persistence/legacy-database-migration.ts#L1-L40)

**Section sources**
- [legacy-database-migration.ts:1-40](file://app/lib/.server/persistence/legacy-database-migration.ts#L1-L40)

### Project DB Provisioning
Purpose:
- Writes server-only runtime tokens into workspace .env files.
- Builds tenant-scoped DSNs and sets REST URLs.
- Removes managed database variables when cleaning env.

```mermaid
flowchart TD
Start(["Provision Request"]) --> GetConfig["Get Admin Config"]
GetConfig --> BuildDSN["Build Tenant DSN"]
BuildDSN --> ReadEnv["Read Existing Workspace Env"]
ReadEnv --> MergeVars["Merge Managed Keys"]
MergeVars --> WriteEnv["Write Workspace .env"]
WriteEnv --> Cleanup{"Cleanup Needed?"}
Cleanup --> |Yes| RemoveManaged["Remove Managed Keys"]
Cleanup --> |No| Done(["Done"])
RemoveManaged --> Done
```

**Diagram sources**
- [project-db-provisioning.ts:285-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L285-L332)

**Section sources**
- [project-db-provisioning.ts:285-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L285-L332)

## Dependency Analysis
- UI components depend on shared ConnectionForm for consistent token input and error handling.
- Server provisioning depends on admin config and workspace env utilities to write runtime tokens securely.
- Tests enforce policy constraints that prevent Supabase client SDK usage and environment variables in the active product path.

```mermaid
graph LR
CF["ConnectionForm.tsx"] --> VC["VercelConnection.tsx"]
VC --> PDP["project-db-provisioning.ts"]
LDM["legacy-database-migration.ts"] --> PDP
T1["phase6-supabase-removal.spec.ts"] --> CF
T2["phase7-project-database-isolation.spec.ts"] --> PDP
```

**Diagram sources**
- [ConnectionForm.tsx:31-142](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx#L31-L142)
- [VercelConnection.tsx:159-180](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L159-L180)
- [project-db-provisioning.ts:285-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L285-L332)
- [legacy-database-migration.ts:1-40](file://app/lib/.server/persistence/legacy-database-migration.ts#L1-L40)
- [phase6-supabase-removal.spec.ts:56-118](file://tests/unit/phase6-supabase-removal.spec.ts#L56-L118)
- [phase7-project-database-isolation.spec.ts:123-161](file://tests/unit/phase7-project-database-isolation.spec.ts#L123-L161)

**Section sources**
- [ConnectionForm.tsx:31-142](file://app/components/@settings/shared/service-integration/ConnectionForm.tsx#L31-L142)
- [VercelConnection.tsx:159-180](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L159-L180)
- [project-db-provisioning.ts:285-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L285-L332)
- [legacy-database-migration.ts:1-40](file://app/lib/.server/persistence/legacy-database-migration.ts#L1-L40)
- [phase6-supabase-removal.spec.ts:56-118](file://tests/unit/phase6-supabase-removal.spec.ts#L56-L118)
- [phase7-project-database-isolation.spec.ts:123-161](file://tests/unit/phase7-project-database-isolation.spec.ts#L123-L161)

## Performance Considerations
- Keep token validation minimal on the client; defer heavy checks to the server.
- Avoid re-rendering large forms; use memoization where appropriate.
- Ensure workspace .env writes are batched and idempotent to reduce I/O overhead.
- Use environment variable hints to reduce repeated manual entries.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing environment variable:
  - Symptom: Automatic connection fails; manual entry required.
  - Resolution: Set the documented environment variable in your local environment before starting the app.
- Invalid or expired token:
  - Symptom: Connection test returns an error.
  - Resolution: Re-obtain the token from the provider’s dashboard and update the environment variable or manual input.
- Supabase references in active product path:
  - Symptom: Build or lint failures due to forbidden patterns.
  - Resolution: Remove Supabase client SDK usage and environment variables; rely on internal project database mechanisms instead.
- Workspace env contamination:
  - Symptom: Managed database keys appear in unexpected places.
  - Resolution: Use provided cleanup functions to remove managed keys from workspace env.

Security best practices:
- Store tokens in environment variables or secure vaults; never hardcode in source.
- Transmit tokens over HTTPS only.
- Limit token scope to least privilege.
- Rotate tokens regularly and revoke unused ones.

Step-by-step guides:
- Obtaining a token:
  - Log in to the provider’s dashboard.
  - Create a new access token with minimal required scopes.
  - Copy the token securely.
- Configuring environment variables:
  - Add the token to your local environment file using the documented variable name.
  - Restart the application to pick up the change.
- Manual token entry:
  - Open the service tab.
  - Paste the token into the masked input field.
  - Click Connect and verify the success state.

Examples:
- Successful connection:
  - UI shows connected state and hides error messages.
- Failed connection:
  - UI displays an error message indicating invalid or missing credentials.

**Section sources**
- [phase6-supabase-removal.spec.ts:56-118](file://tests/unit/phase6-supabase-removal.spec.ts#L56-L118)
- [phase7-project-database-isolation.spec.ts:123-161](file://tests/unit/phase7-project-database-isolation.spec.ts#L123-L161)

## Conclusion
The application uses a secure, server-driven approach for token provisioning and environment management. The UI provides consistent token input and environment variable hints, while tests enforce strict policies against external Supabase dependencies. For database connectivity, prefer the internal project database mechanism and follow the security and troubleshooting guidance provided here.

[No sources needed since this section summarizes without analyzing specific files]