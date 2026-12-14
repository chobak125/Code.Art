import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('~/lib/.server/db/client', () => ({
  ensureDatabaseReady: async () => ({ query: mocks.query }),
}));

const OWNER = 'user-a';

function mockRows(rows: Array<Record<string, unknown>>) {
  mocks.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT id, user_id, metadata_json')) {
      return { rows, rowCount: rows.length };
    }

    return { rows: [], rowCount: 1 };
  });
}

describe('Phase 6 legacy project database metadata migration', () => {
  it('migrates legacy external metadata and drops every credential field', async () => {
    const { migrateLegacyProjectDatabaseMetadata } =
      await import('~/lib/.server/persistence/legacy-database-migration');

    mockRows([
      {
        id: 'chat-1',
        user_id: OWNER,
        metadata_json: {
          supabaseProjectId: 'abc-project',
          supabaseUrl: 'https://legacy.example.supabase.co',
          supabaseAnonKey: 'anon-secret-value',
          supabaseServiceRoleKey: 'service-secret-value',
          projectDatabaseId: 'db-42',
          projectDatabaseName: 'ca_app_abc',
        },
      },
    ]);

    const result = await migrateLegacyProjectDatabaseMetadata(OWNER, 'chat-1');

    expect(result).not.toBeNull();
    expect(result?.migratedFromLegacyConnector).toBe(true);
    expect(result?.projectDatabaseId).toBe('db-42');
    expect(result?.droppedCredentialFields).toEqual(['supabaseAnonKey', 'supabaseServiceRoleKey']);

    // The write must remove the legacy identifiers and the credentials.
    const updateCall = mocks.query.mock.calls.find((call) => String(call[0]).includes('UPDATE chats'));

    expect(updateCall).toBeDefined();

    const [, params] = updateCall as unknown as [string, unknown[]];
    const written = JSON.parse(String(params[2]));

    expect(written.supabaseProjectId).toBeUndefined();
    expect(written.supabaseUrl).toBeUndefined();
    expect(written.supabaseAnonKey).toBeUndefined();
    expect(written.supabaseServiceRoleKey).toBeUndefined();
    expect(written.projectDatabaseId).toBe('db-42');
    expect(written.migratedFromLegacyConnector).toBe(true);
    expect(JSON.stringify(written)).not.toContain('secret-value');
    expect(JSON.stringify(written)).not.toContain('supabase.com');
  });

  it('scopes the read to the owner so another account cannot read legacy metadata', async () => {
    const { migrateLegacyProjectDatabaseMetadata } =
      await import('~/lib/.server/persistence/legacy-database-migration');

    mockRows([
      {
        id: 'chat-1',
        user_id: 'user-b',
        metadata_json: { supabaseProjectId: 'abc-project' },
      },
    ]);

    await migrateLegacyProjectDatabaseMetadata(OWNER, 'chat-1');

    const selectCall = mocks.query.mock.calls.find((call) =>
      String(call[0]).includes('SELECT id, user_id, metadata_json'),
    );

    expect(selectCall).toBeDefined();

    const [sql, params] = selectCall as unknown as [string, unknown[]];

    expect(sql).toContain('user_id = $1');
    expect(params[0]).toBe(OWNER);
    expect(params).toContain('chat-1');
  });

  it('does nothing for chats that carry no legacy external metadata', async () => {
    const { migrateLegacyProjectDatabaseMetadata } =
      await import('~/lib/.server/persistence/legacy-database-migration');

    mockRows([
      {
        id: 'chat-2',
        user_id: OWNER,
        metadata_json: { gitUrl: 'https://github.com/example/repo', gitBranch: 'main' },
      },
    ]);

    const result = await migrateLegacyProjectDatabaseMetadata(OWNER, 'chat-2');

    expect(result).toBeNull();

    const updateCall = mocks.query.mock.calls.find((call) => String(call[0]).includes('UPDATE chats'));

    expect(updateCall).toBeUndefined();
  });

  it('reports whether a chat still carries legacy external metadata', async () => {
    const { hasLegacyExternalDatabaseMetadata } = await import('~/lib/.server/persistence/legacy-database-migration');

    mockRows([{ id: 'chat-3', user_id: OWNER, metadata_json: { supabaseProjectRef: 'legacy-ref' } }]);

    expect(await hasLegacyExternalDatabaseMetadata(OWNER, 'chat-3')).toBe(true);

    mockRows([{ id: 'chat-4', user_id: OWNER, metadata_json: { projectDatabaseId: 'db-1' } }]);

    expect(await hasLegacyExternalDatabaseMetadata(OWNER, 'chat-4')).toBe(false);
  });
});
