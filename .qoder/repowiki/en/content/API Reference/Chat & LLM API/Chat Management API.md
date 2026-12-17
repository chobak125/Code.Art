# Chat Management API

<cite>
**Referenced Files in This Document**
- [app/routes/api.chats.ts](file://app/routes/api.chats.ts)
- [app/routes/api.chats.$id.ts](file://app/routes/api.chats.$id.ts)
- [app/lib/.server/persistence/chats-repo.ts](file://app/lib/.server/persistence/chats-repo.ts)
- [app/lib/persistence/serverPersistence.ts](file://app/lib/persistence/serverPersistence.ts)
- [app/lib/persistence/chats.ts](file://app/lib/persistence/chats.ts)
- [app/lib/.server/db/types.ts](file://app/lib/.server/db/types.ts)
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
This document provides comprehensive API documentation for chat conversation management endpoints. It covers listing, creating, retrieving, and deleting conversations; explains the conversation data model including messages, timestamps, metadata, and associated files; and outlines supported operations such as forking, duplicating, and snapshot retrieval. The endpoints are implemented using React Router server routes backed by a persistence layer that persists chats and messages to a database.

## Project Structure
The chat management API is exposed via two route handlers:
- A collection endpoint for listing and creating/upserting chats
- A resource endpoint for retrieving, updating, deleting, and performing bulk actions on a specific chat

```mermaid
graph TB
Client["Client App"] --> R1["/api/chats<br/>GET / POST"]
Client --> R2["/api/chats/:id<br/>GET / PATCH / DELETE / POST"]
subgraph "Routes"
R1
R2
end
subgraph "Persistence Layer"
Repo["chats-repo.ts"]
end
subgraph "Database Types"
Types["db/types.ts"]
end
R1 --> Repo
R2 --> Repo
Repo --> Types
```

**Diagram sources**
- [app/routes/api.chats.ts:1-109](file://app/routes/api.chats.ts#L1-L109)
- [app/routes/api.chats.$id.ts:1-131](file://app/routes/api.chats.$id.ts#L1-L131)
- [app/lib/.server/persistence/chats-repo.ts:1-539](file://app/lib/.server/persistence/chats-repo.ts#L1-L539)
- [app/lib/.server/db/types.ts:145-164](file://app/lib/.server/db/types.ts#L145-L164)

**Section sources**
- [app/routes/api.chats.ts:1-109](file://app/routes/api.chats.ts#L1-L109)
- [app/routes/api.chats.$id.ts:1-131](file://app/routes/api.chats.$id.ts#L1-L131)

## Core Components
- Route handlers:
  - GET /api/chats lists all chats for the authenticated user
  - POST /api/chats creates or upserts a chat with messages, metadata, and optional project association
  - GET /api/chats/:id retrieves a single chat by id or urlId
  - DELETE /api/chats/:id deletes a chat
  - PATCH /api/chats/:id updates description, snapshot, or project association
  - POST /api/chats/:id supports fork, duplicate, and archived-snapshot retrieval
- Persistence functions:
  - listUserChats, getUserChat, saveUserChat, createUserChatWithNextId
  - updateUserChatDescription, updateUserChatSnapshot, updateUserChatProject
  - deleteUserChat, forkUserChat, duplicateUserChat, getArchivedUserChatSnapshot
- Data models:
  - ChatRow and MessageRow define persisted schema
  - ServerChatRecord maps rows to a normalized chat object with messages array and timestamp

Key behaviors:
- Authentication is required for all endpoints
- Database configuration check returns safe fallbacks when not configured
- Input validation uses a schema for create/upsert payloads
- URL IDs are resolved to be unique per user
- Messages are stored separately and ordered by sort_order

**Section sources**
- [app/routes/api.chats.ts:13-109](file://app/routes/api.chats.ts#L13-L109)
- [app/routes/api.chats.$id.ts:17-131](file://app/routes/api.chats.$id.ts#L17-L131)
- [app/lib/.server/persistence/chats-repo.ts:29-44](file://app/lib/.server/persistence/chats-repo.ts#L29-L44)
- [app/lib/.server/db/types.ts:145-164](file://app/lib/.server/db/types.ts#L145-L164)

## Architecture Overview
The API follows a layered architecture:
- Routes handle HTTP methods, authentication, input parsing, and error mapping
- Persistence layer performs DB queries and maps results to domain objects
- Types define the database row structures used by persistence

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Route Handler"
participant P as "Persistence Layer"
participant D as "Database"
C->>R : "POST /api/chats (create/upsert)"
R->>R : "Validate body with schema"
R->>P : "createUserChatWithNextId or saveUserChat"
P->>D : "INSERT/UPDATE chats + messages"
D-->>P : "Rows affected"
P-->>R : "Normalized chat record"
R-->>C : "201 Created or 200 OK"
```

**Diagram sources**
- [app/routes/api.chats.ts:39-109](file://app/routes/api.chats.ts#L39-L109)
- [app/lib/.server/persistence/chats-repo.ts:139-248](file://app/lib/.server/persistence/chats-repo.ts#L139-L248)

## Detailed Component Analysis

### Endpoint: GET /api/chats
Purpose:
- List all chats for the authenticated user
- Returns an array of normalized chat records including messages and metadata

Behavior:
- Requires authentication
- If database is not configured, returns empty list
- Orders chats by updated_at descending
- Loads messages for all chats in a batch query

Response:
- JSON object with field chats containing an array of chat records

Notes:
- No pagination parameters are currently supported by this endpoint
- Filtering by date or project is not implemented at the route level
- Search functionality is not implemented at the route level

**Section sources**
- [app/routes/api.chats.ts:26-37](file://app/routes/api.chats.ts#L26-L37)
- [app/lib/.server/persistence/chats-repo.ts:91-116](file://app/lib/.server/persistence/chats-repo.ts#L91-L116)

### Endpoint: POST /api/chats
Purpose:
- Create a new chat or upsert an existing one
- Accepts messages array, optional metadata, description, urlId, projectId, and snapshot

Validation:
- Body validated against schema with fields: mode, id, urlId, description, messages, metadata, timestamp, ensureUrlId, projectId, snapshot
- Mode defaults to 'upsert'; 'create' forces creation with auto-generated id

Behavior:
- For 'create' or missing id:
  - Generates a UUID for id
  - Resolves a unique urlId per user
  - Inserts chat row and messages
- For 'upsert':
  - Updates existing chat if owned by user
  - Updates urlId, description, metadata, project_id, updated_at
  - Replaces messages for the chat

Response:
- On create: 201 with { id, urlId }
- On upsert: 200 with { chat, id, urlId }

Error handling:
- Invalid body returns 400
- Unauthorized access returns 403
- Database errors return 500

**Section sources**
- [app/routes/api.chats.ts:13-109](file://app/routes/api.chats.ts#L13-L109)
- [app/lib/.server/persistence/chats-repo.ts:139-248](file://app/lib/.server/persistence/chats-repo.ts#L139-L248)

### Endpoint: GET /api/chats/:id
Purpose:
- Retrieve a specific chat by internal id or public urlId
- Includes full messages array and optional snapshot

Behavior:
- Requires authentication
- Validates presence of id parameter
- Looks up chat by user_id and (id OR url_id)
- Returns 404 if not found

Response:
- JSON object with field chat containing normalized chat record

**Section sources**
- [app/routes/api.chats.$id.ts:17-38](file://app/routes/api.chats.$id.ts#L17-L38)
- [app/lib/.server/persistence/chats-repo.ts:118-137](file://app/lib/.server/persistence/chats-repo.ts#L118-L137)

### Endpoint: DELETE /api/chats/:id
Purpose:
- Delete a chat by internal id or public urlId

Behavior:
- Requires authentication
- Deletes chat row where user_id matches and (id OR url_id) matches

Response:
- JSON object with ok: true

Error handling:
- Not found or unauthorized cases handled by repository logic

**Section sources**
- [app/routes/api.chats.$id.ts:54-59](file://app/routes/api.chats.$id.ts#L54-L59)
- [app/lib/.server/persistence/chats-repo.ts:350-354](file://app/lib/.server/persistence/chats-repo.ts#L350-L354)

### Endpoint: PATCH /api/chats/:id
Purpose:
- Update chat description, snapshot, or project association

Supported fields:
- description: string
- snapshot: Record<string, unknown>
- projectId: string | null

Behavior:
- Requires authentication
- Updates only provided fields
- Validates ownership and existence

Response:
- JSON object with ok: true

**Section sources**
- [app/routes/api.chats.$id.ts:61-81](file://app/routes/api.chats.$id.ts#L61-L81)
- [app/lib/.server/persistence/chats-repo.ts:250-281](file://app/lib/.server/persistence/chats-repo.ts#L250-L281)
- [app/lib/.server/persistence/chats-repo.ts:330-348](file://app/lib/.server/persistence/chats-repo.ts#L330-L348)
- [app/lib/.server/persistence/chats-repo.ts:473-502](file://app/lib/.server/persistence/chats-repo.ts#L473-L502)

### Endpoint: POST /api/chats/:id
Purpose:
- Perform bulk operations on a chat: fork, duplicate, or retrieve archived snapshot

Supported actions:
- action: 'fork' | 'duplicate' | 'archived-snapshot'
- messageId: required for fork
- messageIds: array of strings for archived-snapshot

Behavior:
- Fork:
  - Slices messages up to and including messageId
  - Creates a new chat with sliced messages and derived description
  - Copies metadata and project association
- Duplicate:
  - Creates a new chat with full messages and derived description
  - Copies metadata and project association
- Archived-snapshot:
  - Retrieves snapshot entries for specified message ids
  - Returns most recent matching snapshot

Response:
- Fork/Duplicate: 201 with { id, urlId }
- Archived-snapshot: JSON with snapshot field

**Section sources**
- [app/routes/api.chats.$id.ts:83-117](file://app/routes/api.chats.$id.ts#L83-L117)
- [app/lib/.server/persistence/chats-repo.ts:283-328](file://app/lib/.server/persistence/chats-repo.ts#L283-L328)
- [app/lib/.server/persistence/chats-repo.ts:356-421](file://app/lib/.server/persistence/chats-repo.ts#L356-L421)

### Conversation Data Model
Normalized chat record includes:
- id: string
- urlId: string
- description?: string
- messages: UIMessage[]
- timestamp: string (ISO)
- metadata?: IChatMetadata
- snapshot?: Snapshot
- projectId?: string | null

Database rows:
- ChatRow: id, user_id, project_id, url_id, description, metadata_json, snapshot_json, created_at, updated_at
- MessageRow: id, chat_id, sort_order, role, content_json, created_at

Mapping:
- mapChatRow converts rows to normalized record and sets timestamp from updated_at
- mapMessageRows converts message rows to UIMessage array

**Section sources**
- [app/lib/.server/persistence/chats-repo.ts:8-44](file://app/lib/.server/persistence/chats-repo.ts#L8-L44)
- [app/lib/.server/db/types.ts:145-164](file://app/lib/.server/db/types.ts#L145-L164)

### Pagination, Filtering, and Search
Current implementation:
- GET /api/chats does not support pagination parameters
- No filtering by date or project is implemented at the route level
- No search functionality is implemented at the route level

Recommendations:
- Add query parameters for page, limit, offset
- Add filters for date range and project_id
- Add search term for description or message content

[No sources needed since this section provides general guidance]

### Examples of Chat CRUD Operations
- Create a new chat:
  - Method: POST
  - Path: /api/chats
  - Body: { mode: 'create', messages: [...], urlId?, description?, metadata?, ensureUrlId?, projectId? }
  - Response: 201 { id, urlId }
- Upsert an existing chat:
  - Method: POST
  - Path: /api/chats
  - Body: { mode: 'upsert', id, messages, urlId?, description?, metadata?, timestamp?, projectId? }
  - Response: 200 { chat, id, urlId }
- Retrieve a chat:
  - Method: GET
  - Path: /api/chats/:id
  - Response: 200 { chat }
- Delete a chat:
  - Method: DELETE
  - Path: /api/chats/:id
  - Response: 200 { ok: true }
- Update description/snapshot/project:
  - Method: PATCH
  - Path: /api/chats/:id
  - Body: { description?, snapshot?, projectId? }
  - Response: 200 { ok: true }
- Fork a chat:
  - Method: POST
  - Path: /api/chats/:id
  - Body: { action: 'fork', messageId }
  - Response: 201 { id, urlId }
- Duplicate a chat:
  - Method: POST
  - Path: /api/chats/:id
  - Body: { action: 'duplicate' }
  - Response: 201 { id, urlId }
- Retrieve archived snapshot:
  - Method: POST
  - Path: /api/chats/:id
  - Body: { action: 'archived-snapshot', messageIds: [...] }
  - Response: 200 { snapshot }

**Section sources**
- [app/routes/api.chats.ts:39-109](file://app/routes/api.chats.ts#L39-L109)
- [app/routes/api.chats.$id.ts:40-131](file://app/routes/api.chats.$id.ts#L40-L131)

### Conversation History Retrieval
- Client-side persistence utilities call server endpoints to load and store messages
- serverGetAllChats calls GET /api/chats
- serverSetMessages calls POST /api/chats with mode 'upsert'
- serverCreateChatWithNextId calls POST /api/chats with mode 'create'

**Section sources**
- [app/lib/persistence/serverPersistence.ts:62-106](file://app/lib/persistence/serverPersistence.ts#L62-L106)

## Dependency Analysis
The API depends on:
- Authentication session middleware
- Database client and transaction helpers
- Persistence functions for chat and message operations
- Type definitions for database rows

```mermaid
graph LR
Auth["requireAuthenticatedUser"] --> R1["/api/chats"]
Auth --> R2["/api/chats/:id"]
R1 --> Repo["chats-repo.ts"]
R2 --> Repo
Repo --> DBTypes["db/types.ts"]
Repo --> DBClient["db/client"]
```

**Diagram sources**
- [app/routes/api.chats.ts:1-12](file://app/routes/api.chats.ts#L1-L12)
- [app/routes/api.chats.$id.ts:1-15](file://app/routes/api.chats.$id.ts#L1-L15)
- [app/lib/.server/persistence/chats-repo.ts:1-6](file://app/lib/.server/persistence/chats-repo.ts#L1-L6)
- [app/lib/.server/db/types.ts:145-164](file://app/lib/.server/db/types.ts#L145-L164)

**Section sources**
- [app/routes/api.chats.ts:1-12](file://app/routes/api.chats.ts#L1-L12)
- [app/routes/api.chats.$id.ts:1-15](file://app/routes/api.chats.$id.ts#L1-L15)
- [app/lib/.server/persistence/chats-repo.ts:1-6](file://app/lib/.server/persistence/chats-repo.ts#L1-L6)

## Performance Considerations
- Batch loading of messages reduces round-trips during list operations
- Transactions ensure consistency for chat and message writes
- URL ID resolution avoids collisions by scanning existing IDs per user
- Large message arrays increase payload size; consider chunking or streaming for very large histories
- Avoid unnecessary snapshot updates; snapshots are stored separately and indexed by message index

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Database not configured:
  - GET /api/chats returns empty list
  - Other endpoints return 503 with message indicating database not configured
- Validation errors:
  - POST /api/chats returns 400 with message from schema validation
- Unauthorized access:
  - Save operations on another user's chat return 403
- Not found:
  - GET /api/chats/:id returns 404 when chat does not exist
  - Patch operations on non-existent chat return 404
- Internal errors:
  - Unhandled exceptions return 500 with generic message

Debugging tips:
- Check session authentication before calling endpoints
- Validate request bodies against schema fields
- Ensure chat id or urlId is present for resource endpoints
- Inspect repository error types and status codes

**Section sources**
- [app/routes/api.chats.ts:26-48](file://app/routes/api.chats.ts#L26-L48)
- [app/routes/api.chats.ts:52-109](file://app/routes/api.chats.ts#L52-L109)
- [app/routes/api.chats.$id.ts:17-59](file://app/routes/api.chats.$id.ts#L17-L59)
- [app/lib/.server/persistence/chats-repo.ts:156-162](file://app/lib/.server/persistence/chats-repo.ts#L156-L162)
- [app/lib/.server/persistence/chats-repo.ts:330-348](file://app/lib/.server/persistence/chats-repo.ts#L330-L348)

## Conclusion
The Chat Management API provides robust CRUD operations for conversations with strong validation, authentication, and persistence. While pagination, filtering, and search are not yet implemented, the current design supports efficient message storage, metadata handling, and advanced operations like forking and duplication. Future enhancements can extend the list endpoint with query parameters and introduce search capabilities without disrupting existing contracts.