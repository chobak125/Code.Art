import { describe, expect, it } from 'vitest';
import { buildHardenedDockerRunArgs, getDockerRuntimeConfig } from '~/lib/.server/runtime/docker-orchestrator';
import { assertSafePgIdentifier, parseEnvFile, serializeEnvFile } from '~/lib/.server/runtime/project-db-provisioning';
import { deriveProjectDatabaseNames } from '~/lib/.server/runtime/project-db-registry';
import { openSecret, sealSecret } from '~/lib/.server/runtime/project-db-secret-vault';
import { PromptLibrary } from '~/lib/common/prompt-library';
import { PROJECT_TOOL_NAMES } from '~/lib/runtime/projectMcp.shared';

describe('Phase 4 Internal Project Database Unit Checks', () => {
  it('encrypts and decrypts tenant passwords with AES-256-GCM and rejects tampering', () => {
    const env = { SESSION_SECRET: 'unit-secret-key-999' };
    const sealed = sealSecret('Sup3r$ecret!Pass', env);

    expect(sealed.encrypted.startsWith('v1:')).toBe(false);
    expect(sealed.encrypted).not.toContain('Sup3r$ecret');
    expect(sealed.hash).not.toContain('Sup3r$ecret');
    expect(openSecret(sealed, env)).toBe('Sup3r$ecret!Pass');

    const tampered = `${sealed.encrypted.slice(0, -4)}dead`;
    expect(() => openSecret({ encrypted: tampered }, env)).toThrow();
  });

  it('strictly validates SQL identifiers and builds isolated per-tenant DB names', () => {
    expect(assertSafePgIdentifier('user_notes_2026')).toBe('user_notes_2026');
    expect(() => assertSafePgIdentifier('notes; DROP TABLE users;--')).toThrow();
    expect(() => assertSafePgIdentifier('1invalid')).toThrow();
    expect(() => assertSafePgIdentifier('bad"quote')).toThrow();

    const a1 = deriveProjectDatabaseNames('user-1', 'chat-10');
    const b1 = deriveProjectDatabaseNames('user-2', 'chat-10');
    const sameOwnerOtherProject = deriveProjectDatabaseNames('user-1', 'chat-11');

    expect(a1.dbName).toMatch(/^ca_app_[a-f0-9]{20}$/);
    expect(a1.dbUser).toMatch(/^ca_user_[a-f0-9]{20}$/);
    expect(a1.dbSchema).toMatch(/^app_[a-f0-9]{20}$/);
    expect(a1.dbName).not.toBe(b1.dbName);
    expect(a1.dbUser).not.toBe(b1.dbUser);
    expect(a1.dbName).not.toBe(sameOwnerOtherProject.dbName);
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
      projectDatabase: { isProvisioned: true, hasProject: true },
    });
    expect(promptActive).toContain('DATABASE_URL');
    expect(promptActive).toContain('project_db_query');
    expect(promptActive).toContain('row-level security');

    const promptUnconnected = PromptLibrary.getPropmtFromLibrary('default', {
      cwd: '/home/project',
      allowedHtmlElements: [],
      modificationTagName: 'modifications',
      projectTools: false,
      projectDatabase: { isProvisioned: false, hasProject: false },
    });
    expect(promptUnconnected).toContain('Internal Project Database');
    expect(promptUnconnected).toContain('not provisioned');
    expect(promptUnconnected).toContain('blocked/unavailable');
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
