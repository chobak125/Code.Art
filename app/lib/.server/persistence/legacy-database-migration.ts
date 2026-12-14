import { ensureDatabaseReady, type RuntimeEnv } from '~/lib/.server/db/client';

/**
 * Legacy metadata written by the retired external database connector.
 * It is read only to migrate the project identity; credentials are never
 * returned to the caller, the browser or the model context.
 */
export interface LegacyDatabaseMetadata {
  supabaseProjectId?: string;
  supabaseProjectRef?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  supabaseServiceRoleKey?: string;
  projectDatabaseId?: string;
  projectDatabaseName?: string;
  projectDatabaseUser?: string;
}

export interface MigratedProjectDatabaseMetadata {
  /** The internal project database instance id, when it could be resolved. */
  projectDatabaseId?: string;

  /** Human readable database name, without any credential. */
  projectDatabaseName?: string;

  /** True when the legacy record pointed at an external database provider. */
  migratedFromLegacyConnector: boolean;

  /** Fields that were intentionally dropped because they carried credentials. */
  droppedCredentialFields: string[];
}

interface LegacyRow {
  id: string;
  user_id: string;
  metadata_json: Record<string, unknown> | null;
}

const LEGACY_EXTERNAL_MARKERS = ['supabaseProjectId', 'supabaseProjectRef', 'supabaseUrl'];
const LEGACY_CREDENTIAL_FIELDS = ['supabaseAnonKey', 'supabaseServiceRoleKey', 'supabaseAccessToken'];

function hasLegacyExternalMetadata(metadata: Record<string, unknown> | null): boolean {
  if (!metadata) {
    return false;
  }

  return LEGACY_EXTERNAL_MARKERS.some((key) => typeof metadata[key] === 'string' && metadata[key]);
}

/**
 * Reads legacy external database metadata for an owner and converts it into the
 * internal project database contract.
 *
 * The read is owner-scoped, so one account can never inspect another account's
 * legacy metadata. Credential fields are detected and dropped, never returned.
 */
export async function migrateLegacyProjectDatabaseMetadata(
  userId: string,
  chatId: string,
  env?: RuntimeEnv,
): Promise<MigratedProjectDatabaseMetadata | null> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<LegacyRow>(
    `SELECT id, user_id, metadata_json
     FROM chats
     WHERE user_id = $1 AND (id = $2 OR url_id = $2)
     LIMIT 1`,
    [userId, chatId],
  );

  const row = result.rows[0];

  if (!row) {
    return null;
  }

  const metadata = (row.metadata_json ?? {}) as LegacyDatabaseMetadata & Record<string, unknown>;

  if (!hasLegacyExternalMetadata(row.metadata_json)) {
    return null;
  }

  const droppedCredentialFields = LEGACY_CREDENTIAL_FIELDS.filter(
    (field) => typeof metadata[field] === 'string' && (metadata[field] as string).length > 0,
  );

  // The migrated record keeps only non-sensitive identifiers.
  const migrated: Record<string, unknown> = {
    ...row.metadata_json,
    migratedFromLegacyConnector: true,
  };

  for (const field of LEGACY_EXTERNAL_MARKERS) {
    delete migrated[field];
  }

  for (const field of LEGACY_CREDENTIAL_FIELDS) {
    delete migrated[field];
  }

  if (typeof metadata.projectDatabaseId === 'string' && metadata.projectDatabaseId) {
    migrated.projectDatabaseId = metadata.projectDatabaseId;
  }

  if (typeof metadata.projectDatabaseName === 'string' && metadata.projectDatabaseName) {
    migrated.projectDatabaseName = metadata.projectDatabaseName;
  }

  await db.query(
    `UPDATE chats
     SET metadata_json = $3::jsonb, updated_at = NOW()
     WHERE user_id = $1 AND id = $2`,
    [userId, row.id, JSON.stringify(migrated)],
  );

  return {
    projectDatabaseId: typeof metadata.projectDatabaseId === 'string' ? metadata.projectDatabaseId : undefined,
    projectDatabaseName: typeof metadata.projectDatabaseName === 'string' ? metadata.projectDatabaseName : undefined,
    migratedFromLegacyConnector: true,
    droppedCredentialFields,
  };
}

/**
 * Reports whether a chat still carries legacy external database metadata.
 * Used by the contract test and by the read path to trigger the migration.
 */
export async function hasLegacyExternalDatabaseMetadata(
  userId: string,
  chatId: string,
  env?: RuntimeEnv,
): Promise<boolean> {
  const db = await ensureDatabaseReady(env);

  const result = await db.query<LegacyRow>(
    `SELECT id, user_id, metadata_json
     FROM chats
     WHERE user_id = $1 AND (id = $2 OR url_id = $2)
     LIMIT 1`,
    [userId, chatId],
  );

  const row = result.rows[0];

  if (!row) {
    return false;
  }

  return hasLegacyExternalMetadata(row.metadata_json);
}
