import { describe, expect, it } from 'vitest';
import {
  assertSafePgIdentifier,
  buildTenantIdentifiers,
  decryptDbPassword,
  encryptDbPassword,
  parseEnvFile,
  serializeEnvFile,
} from '~/lib/.server/project-db/manager';
import { buildHardenedDockerRunArgs, getDockerRuntimeConfig } from '~/lib/.server/runtime/docker-orchestrator';
import { PromptLibrary } from '~/lib/common/prompt-library';
import { PROJECT_TOOL_NAMES } from '~/lib/runtime/projectMcp.shared';

describe('Phase 4 Internal Project Database Unit Checks', () => {
  it('encrypts and decrypts tenant passwords with AES-256-GCM and rejects tampering', () => {
    const env = { SESSION_SECRET: 'unit-secret-key-999' };
    const encrypted = encryptDbPassword('Sup3r$ecret!Pass', env);

    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain('Sup3r$ecret');
    expect(decryptDbPassword(encrypted, env)).toBe('Sup3r$ecret!Pass');

    const tampered = `${encrypted.slice(0, -4)}dead`;
    expect(() => decryptDbPassword(tampered, env)).toThrow();
  });

  it('strictly validates SQL identifiers and builds isolated per-tenant DB names', () => {
    expect(assertSafePgIdentifier('user_notes_2026')).toBe('user_notes_2026');
    expect(() => assertSafePgIdentifier('notes; DROP TABLE users;--')).toThrow();
    expect(() => assertSafePgIdentifier('1invalid')).toThrow();
    expect(() => assertSafePgIdentifier('bad"quote')).toThrow();

    const a1 = buildTenantIdentifiers('user-1', 'chat-10');
    const b1 = buildTenantIdentifiers('user-2', 'chat-10');
    expect(a1.dbName).toMatch(/^ca_app_[a-f0-9]{14}$/);
    expect(a1.dbUser).toMatch(/^ca_u_[a-f0-9]{14}$/);
    expect(a1.dbName).not.toBe(b1.dbName);
    expect(a1.dbUser).not.toBe(b1.dbUser);
  });

  it('parses and serializes .env files cleanly without losing quoted values', () => {
    const raw = '# comment\nCUSTOM_KEY="hello world"\nPORT=5173\n';
    const parsed = parseEnvFile(raw);
    expect(parsed).toEqual({ CUSTOM_KEY: 'hello world', PORT: '5173' });

    const serialized = serializeEnvFile({ ...parsed, DATABASE_URL: 'postgres://u:p@host:5432/db' });
    const reparsed = parseEnvFile(serialized);
    expect(reparsed.CUSTOM_KEY).toBe('hello world');
    expect(reparsed.DATABASE_URL).toBe('postgres://u:p@host:5432/db');
  });

  it('guides AI models toward CodeArt self-hosted PostgreSQL and exposes native DB tools', () => {
    expect(PROJECT_TOOL_NAMES).toContain('project_db_tables');
    expect(PROJECT_TOOL_NAMES).toContain('project_db_query');

    const promptActive = PromptLibrary.getPropmtFromLibrary('default', {
      cwd: '/home/project',
      allowedHtmlElements: [],
      modificationTagName: 'modifications',
      projectTools: true,
      supabase: {
        isConnected: true,
        hasSelectedProject: true,
        credentials: { supabaseUrl: '/api/project-db/rest', anonKey: 'ca_db_test' },
      },
    });
    expect(promptActive).toContain('DATABASE_URL');
    expect(promptActive).toContain('project_db_query');
    expect(promptActive).toContain('row-level security');

    const promptUnconnected = PromptLibrary.getPropmtFromLibrary('default', {
      cwd: '/home/project',
      allowedHtmlElements: [],
      modificationTagName: 'modifications',
      projectTools: false,
      supabase: { isConnected: false, hasSelectedProject: false },
    });
    expect(promptUnconnected).toContain('دیتابیس داخلی');
    expect(promptUnconnected).not.toContain('connect to Supabase in chat box');
  });

  it('adds host.docker.internal gateway host to hardened Docker sandbox containers', () => {
    const cfg = getDockerRuntimeConfig({ CODEART_RUNTIME_BACKEND: 'docker' });
    const args = buildHardenedDockerRunArgs({
      containerName: 'codeart-ws-test',
      hostDir: '/tmp/ws-test',
      ownerHash: 'abc123',
      workspaceId: 'ws-1',
      config: cfg,
    });

    const idx = args.indexOf('--add-host');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('host.docker.internal:host-gateway');
  });
});
