import type { ActionFunctionArgs } from 'react-router';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  hasLegacyExternalDatabaseMetadata,
  migrateLegacyProjectDatabaseMetadata,
} from '~/lib/.server/persistence/legacy-database-migration';

/**
 * Migrates the retired external database metadata of a chat into the internal
 * project database contract. The read is owner-scoped and credentials are never
 * returned to the caller.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const session = await requireAuthenticatedUser(request, env);

  let chatId = '';

  try {
    const body = (await request.json()) as { chatId?: string };
    chatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';

    if (!chatId) {
      return Response.json({ error: true, message: 'شناسه گفتگو الزامی است.' }, { status: 400 });
    }
  } catch {
    return Response.json({ error: true, message: 'بدنه درخواست نامعتبر است.' }, { status: 400 });
  }

  const hasLegacy = await hasLegacyExternalDatabaseMetadata(session.user.id, chatId, env);

  if (!hasLegacy) {
    return Response.json({
      migrated: false,
      projectDatabase: { isProvisioned: false, hasProject: false },
    });
  }

  const migration = await migrateLegacyProjectDatabaseMetadata(session.user.id, chatId, env);

  return Response.json({
    migrated: true,
    projectDatabase: {
      isProvisioned: Boolean(migration?.projectDatabaseId),
      hasProject: Boolean(migration?.projectDatabaseId),
      projectDatabaseId: migration?.projectDatabaseId,
      projectDatabaseName: migration?.projectDatabaseName,
      droppedCredentialFields: migration?.droppedCredentialFields ?? [],
    },
  });
}
