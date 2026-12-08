import { randomUUID } from 'node:crypto';
import type { UIMessage } from 'ai';
import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';
import type { ChatRow, DbExecutor, MessageRow, ProjectRow } from '~/lib/.server/db/types';
import type { IChatMetadata } from '~/lib/persistence/db';
import type { Snapshot } from '~/lib/persistence/types';

export interface ServerChatRecord {
  id: string;
  urlId: string;
  description?: string;
  messages: UIMessage[];
  timestamp: string;
  metadata?: IChatMetadata;
  snapshot?: Snapshot;
  projectId?: string | null;
}

export class ChatRepoError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ChatRepoError';
    this.status = status;
  }
}

function mapChatRow(row: ChatRow, messages: UIMessage[], includeSnapshot = false): ServerChatRecord {
  return {
    id: row.id,
    urlId: row.url_id,
    description: row.description ?? undefined,
    messages,
    timestamp: (row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at)).toISOString(),
    metadata: (row.metadata_json as IChatMetadata | null) ?? undefined,
    projectId: row.project_id ?? null,
    ...(includeSnapshot && row.snapshot_json ? { snapshot: row.snapshot_json as unknown as Snapshot } : {}),
  };
}

function mapMessageRows(rows: MessageRow[]): UIMessage[] {
  return rows.map((row) => row.content_json as unknown as UIMessage);
}

async function resolveAvailableUrlId(tx: DbExecutor, userId: string, desired?: string): Promise<string> {
  const existingRows = await tx.query<{ url_id: string }>(`SELECT url_id FROM chats WHERE user_id = $1`, [userId]);
  const used = new Set(existingRows.rows.map((r) => r.url_id));

  if (desired && desired.trim()) {
    const clean = desired.trim();

    if (!used.has(clean)) {
      return clean;
    }

    let suffix = 2;

    while (used.has(`${clean}-${suffix}`)) {
      suffix++;
    }

    return `${clean}-${suffix}`;
  }

  let numeric = 1;

  while (used.has(String(numeric))) {
    numeric++;
  }

  return String(numeric);
}

async function replaceChatMessages(tx: DbExecutor, chatId: string, messages: UIMessage[]): Promise<void> {
  await tx.query(`DELETE FROM messages WHERE chat_id = $1`, [chatId]);

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const msgId = msg.id || `${chatId}-msg-${i}`;
    await tx.query(
      `INSERT INTO messages (id, chat_id, sort_order, role, content_json)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (chat_id, id) DO UPDATE
       SET sort_order = EXCLUDED.sort_order, role = EXCLUDED.role, content_json = EXCLUDED.content_json`,
      [msgId, chatId, i, msg.role || 'user', JSON.stringify(msg)],
    );
  }
}

export async function listUserChats(userId: string, env?: RuntimeEnv): Promise<ServerChatRecord[]> {
  const db = await ensureDatabaseReady(env);

  const chatRows = await db.query<ChatRow>(`SELECT * FROM chats WHERE user_id = $1 ORDER BY updated_at DESC`, [userId]);

  if (chatRows.rows.length === 0) {
    return [];
  }

  const chatIds = chatRows.rows.map((r) => r.id);

  const msgRows = await db.query<MessageRow>(
    `SELECT * FROM messages WHERE chat_id = ANY($1::text[]) ORDER BY sort_order ASC`,
    [chatIds],
  );

  const messagesByChat = new Map<string, UIMessage[]>();

  for (const row of msgRows.rows) {
    const arr = messagesByChat.get(row.chat_id) ?? [];
    arr.push(row.content_json as unknown as UIMessage);
    messagesByChat.set(row.chat_id, arr);
  }

  return chatRows.rows.map((row) => mapChatRow(row, messagesByChat.get(row.id) ?? [], false));
}

export async function getUserChat(userId: string, mixedId: string, env?: RuntimeEnv): Promise<ServerChatRecord | null> {
  const db = await ensureDatabaseReady(env);

  const chatResult = await db.query<ChatRow>(
    `SELECT * FROM chats WHERE user_id = $1 AND (id = $2 OR url_id = $2) LIMIT 1`,
    [userId, mixedId],
  );

  const chat = chatResult.rows[0];

  if (!chat) {
    return null;
  }

  const msgResult = await db.query<MessageRow>(`SELECT * FROM messages WHERE chat_id = $1 ORDER BY sort_order ASC`, [
    chat.id,
  ]);

  return mapChatRow(chat, mapMessageRows(msgResult.rows), true);
}

export async function saveUserChat(
  input: {
    userId: string;
    id: string;
    urlId?: string;
    description?: string;
    messages: UIMessage[];
    metadata?: IChatMetadata;
    timestamp?: string;
    projectId?: string | null;
  },
  env?: RuntimeEnv,
): Promise<ServerChatRecord> {
  const db = await ensureDatabaseReady(env);
  const updatedAt = input.timestamp ? new Date(input.timestamp) : new Date();
  const safeUpdatedAt = Number.isNaN(updatedAt.getTime()) ? new Date() : updatedAt;

  return db.withTransaction(async (tx) => {
    const ownerCheck = await tx.query<ChatRow>(`SELECT * FROM chats WHERE id = $1 LIMIT 1`, [input.id]);
    const existing = ownerCheck.rows[0];

    if (existing && existing.user_id !== input.userId) {
      throw new ChatRepoError('شما به این گفتگو دسترسی ندارید.', 403);
    }

    let urlId = input.urlId?.trim() || existing?.url_id;

    if (!urlId) {
      urlId = await resolveAvailableUrlId(tx, input.userId);
    }

    const rowResult = existing
      ? await tx.query<ChatRow>(
          `UPDATE chats
           SET url_id = $2,
               description = COALESCE($3, description),
               metadata_json = COALESCE($4::jsonb, metadata_json),
               project_id = COALESCE($5, project_id),
               updated_at = $6
           WHERE id = $1 AND user_id = $7
           RETURNING *`,
          [
            input.id,
            urlId,
            input.description ?? null,
            input.metadata ? JSON.stringify(input.metadata) : null,
            input.projectId ?? null,
            safeUpdatedAt.toISOString(),
            input.userId,
          ],
        )
      : await tx.query<ChatRow>(
          `INSERT INTO chats (id, user_id, project_id, url_id, description, metadata_json, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
           RETURNING *`,
          [
            input.id,
            input.userId,
            input.projectId ?? null,
            urlId,
            input.description ?? null,
            input.metadata ? JSON.stringify(input.metadata) : null,
            safeUpdatedAt.toISOString(),
          ],
        );

    await replaceChatMessages(tx, input.id, input.messages);

    return mapChatRow(rowResult.rows[0], input.messages, true);
  });
}

export async function createUserChatWithNextId(
  input: {
    userId: string;
    messages: UIMessage[];
    urlId?: string;
    description?: string;
    metadata?: IChatMetadata;
    ensureUrlId?: boolean;
    projectId?: string | null;
    snapshot?: Snapshot;
  },
  env?: RuntimeEnv,
): Promise<{ id: string; urlId: string }> {
  const db = await ensureDatabaseReady(env);

  return db.withTransaction(async (tx) => {
    const id = randomUUID();
    const urlId = await resolveAvailableUrlId(tx, input.userId, input.urlId);

    await tx.query(
      `INSERT INTO chats (id, user_id, project_id, url_id, description, metadata_json, snapshot_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
      [
        id,
        input.userId,
        input.projectId ?? null,
        urlId,
        input.description ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
        input.snapshot ? JSON.stringify(input.snapshot) : null,
      ],
    );

    await replaceChatMessages(tx, id, input.messages);

    return { id, urlId };
  });
}

export async function updateUserChatSnapshot(
  userId: string,
  chatId: string,
  snapshot: Snapshot,
  env?: RuntimeEnv,
): Promise<void> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<{ id: string }>(
    `UPDATE chats
     SET snapshot_json = $3::jsonb, updated_at = NOW()
     WHERE user_id = $1 AND (id = $2 OR url_id = $2)
     RETURNING id`,
    [userId, chatId, JSON.stringify(snapshot)],
  );

  if ((result.rowCount ?? 0) === 0) {
    throw new ChatRepoError('گفتگو برای ذخیره اسنپ‌شات یافت نشد.', 404);
  }

  const resolvedChatId = result.rows[0]?.id;

  if (resolvedChatId && snapshot.chatIndex) {
    await db.query(
      `INSERT INTO chat_snapshots (id, chat_id, user_id, message_id, snapshot_json)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (chat_id, message_id) DO UPDATE
       SET snapshot_json = EXCLUDED.snapshot_json, created_at = NOW()`,
      [randomUUID(), resolvedChatId, userId, snapshot.chatIndex, JSON.stringify(snapshot)],
    );
  }
}

export async function getArchivedUserChatSnapshot(
  userId: string,
  chatId: string,
  messageIds: string[],
  env?: RuntimeEnv,
): Promise<Snapshot | undefined> {
  if (!messageIds.length) {
    return undefined;
  }

  const db = await ensureDatabaseReady(env);

  const chatRes = await db.query<{ id: string }>(
    `SELECT id FROM chats WHERE user_id = $1 AND (id = $2 OR url_id = $2) LIMIT 1`,
    [userId, chatId],
  );

  const resolvedChatId = chatRes.rows[0]?.id;

  if (!resolvedChatId) {
    return undefined;
  }

  const rowsRes = await db.query<{ message_id: string; snapshot_json: Snapshot }>(
    `SELECT message_id, snapshot_json
     FROM chat_snapshots
     WHERE chat_id = $1 AND user_id = $2 AND message_id = ANY($3::text[])`,
    [resolvedChatId, userId, messageIds],
  );

  const byMsgId = new Map<string, Snapshot>();

  for (const row of rowsRes.rows) {
    byMsgId.set(row.message_id, row.snapshot_json);
  }

  for (let i = messageIds.length - 1; i >= 0; i--) {
    const found = byMsgId.get(messageIds[i]);

    if (found) {
      return found;
    }
  }

  return undefined;
}

export async function updateUserChatDescription(
  userId: string,
  chatId: string,
  description: string,
  env?: RuntimeEnv,
): Promise<void> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query(
    `UPDATE chats
     SET description = $3, updated_at = NOW()
     WHERE user_id = $1 AND (id = $2 OR url_id = $2)`,
    [userId, chatId, description],
  );

  if ((result.rowCount ?? 0) === 0) {
    throw new ChatRepoError('گفتگو برای ویرایش عنوان یافت نشد.', 404);
  }
}

export async function deleteUserChat(userId: string, chatId: string, env?: RuntimeEnv): Promise<void> {
  const db = await ensureDatabaseReady(env);

  await db.query(`DELETE FROM chats WHERE user_id = $1 AND (id = $2 OR url_id = $2)`, [userId, chatId]);
}

export async function forkUserChat(
  userId: string,
  chatId: string,
  messageId: string,
  env?: RuntimeEnv,
): Promise<{ id: string; urlId: string }> {
  const existing = await getUserChat(userId, chatId, env);

  if (!existing) {
    throw new ChatRepoError('گفتگو یافت نشد.', 404);
  }

  const msgIndex = existing.messages.findIndex((m) => m.id === messageId);

  if (msgIndex === -1) {
    throw new ChatRepoError('پیام موردنظر یافت نشد.', 404);
  }

  const sliced = existing.messages.slice(0, msgIndex + 1);
  const newDescription = existing.description ? `${existing.description} (انشعاب)` : 'گفتگوی انشعاب‌یافته';

  const archivedSnap = await getArchivedUserChatSnapshot(
    userId,
    chatId,
    sliced.map((m) => m.id),
    env,
  );

  return createUserChatWithNextId(
    {
      userId,
      messages: sliced,
      description: newDescription,
      metadata: existing.metadata,
      projectId: existing.projectId,
      snapshot: archivedSnap ?? existing.snapshot,
    },
    env,
  );
}

export async function duplicateUserChat(
  userId: string,
  chatId: string,
  env?: RuntimeEnv,
): Promise<{ id: string; urlId: string }> {
  const existing = await getUserChat(userId, chatId, env);

  if (!existing) {
    throw new ChatRepoError('گفتگو یافت نشد.', 404);
  }

  const newDescription = existing.description ? `${existing.description} (کپی)` : 'کپی گفتگو';

  return createUserChatWithNextId(
    {
      userId,
      messages: existing.messages,
      description: newDescription,
      metadata: existing.metadata,
      projectId: existing.projectId,
      snapshot: existing.snapshot,
    },
    env,
  );
}

export async function listUserProjects(userId: string, env?: RuntimeEnv): Promise<ProjectRow[]> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<ProjectRow>(`SELECT * FROM projects WHERE user_id = $1 ORDER BY updated_at DESC`, [
    userId,
  ]);

  return result.rows;
}

export async function createUserProject(
  userId: string,
  input: { name: string; slug?: string; description?: string; activeChatId?: string },
  env?: RuntimeEnv,
): Promise<ProjectRow> {
  const db = await ensureDatabaseReady(env);
  const name = input.name.trim();

  if (!name) {
    throw new ChatRepoError('نام پروژه الزامی است.', 400);
  }

  const baseSlug =
    input.slug?.trim().toLowerCase() ||
    name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\-_]+/gu, '-')
      .replace(/^-+|-+$/g, '') ||
    `project-${Date.now()}`;

  const existingSlugs = await db.query<{ slug: string }>(`SELECT slug FROM projects WHERE user_id = $1`, [userId]);
  const used = new Set(existingSlugs.rows.map((r) => r.slug));

  let slug = baseSlug;
  let i = 2;

  while (used.has(slug)) {
    slug = `${baseSlug}-${i++}`;
  }

  const result = await db.query<ProjectRow>(
    `INSERT INTO projects (id, user_id, name, slug, description, active_chat_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [randomUUID(), userId, name, slug, input.description ?? null, input.activeChatId ?? null],
  );

  return result.rows[0];
}

export async function updateUserChatProject(
  userId: string,
  chatId: string,
  projectId: string | null,
  env?: RuntimeEnv,
): Promise<void> {
  const db = await ensureDatabaseReady(env);

  if (projectId !== null) {
    const ownsProject = await db.query<{ id: string }>(
      `SELECT id FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [projectId, userId],
    );

    if (ownsProject.rows.length === 0) {
      throw new ChatRepoError('پروژه انتخاب‌شده یافت نشد.', 404);
    }
  }

  const result = await db.query(
    `UPDATE chats
     SET project_id = $3, updated_at = NOW()
     WHERE user_id = $1 AND (id = $2 OR url_id = $2)`,
    [userId, chatId, projectId],
  );

  if ((result.rowCount ?? 0) === 0) {
    throw new ChatRepoError('گفتگو برای انتقال به پروژه یافت نشد.', 404);
  }
}

export async function updateUserProject(
  userId: string,
  projectId: string,
  input: { name?: string; description?: string | null },
  env?: RuntimeEnv,
): Promise<ProjectRow> {
  const db = await ensureDatabaseReady(env);
  const name = input.name?.trim();

  if (input.name !== undefined && !name) {
    throw new ChatRepoError('نام پروژه نمی‌تواند خالی باشد.', 400);
  }

  const result = await db.query<ProjectRow>(
    `UPDATE projects
     SET name = COALESCE($3, name),
         description = COALESCE($4, description),
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [projectId, userId, name ?? null, input.description ?? null],
  );

  if (result.rows.length === 0) {
    throw new ChatRepoError('پروژه یافت نشد.', 404);
  }

  return result.rows[0];
}

export async function deleteUserProject(userId: string, projectId: string, env?: RuntimeEnv): Promise<void> {
  const db = await ensureDatabaseReady(env);

  await db.query(`DELETE FROM projects WHERE id = $1 AND user_id = $2`, [projectId, userId]);
}
