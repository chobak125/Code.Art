import { describe, expect, it } from 'vitest';
import { PromptLibrary } from '~/lib/common/prompt-library';

const baseOptions = {
  cwd: '/home/project',
  allowedHtmlElements: [],
  modificationTagName: 'modifications',
  projectDatabase: { isProvisioned: true, hasProject: true },
};

describe('Phase 6 database prompt contract', () => {
  it.each(PromptLibrary.getList().map(({ id }) => id))('does not expose external database defaults in %s', (id) => {
    const prompt = PromptLibrary.getPromptFromLibrary(id, baseOptions);

    expect(prompt).not.toMatch(/supabase\.com|@supabase\/supabase-js|VITE_SUPABASE_|SUPABASE_URL/i);
    expect(prompt).not.toMatch(/boltAction type="supabase"|supabase_status/i);
    expect(prompt).toContain('CodeArt');
    expect(prompt).toContain('server-owned');
  });

  it('reports unavailable provisioning without fabricating credentials', () => {
    const prompt = PromptLibrary.getPromptFromLibrary('default', {
      ...baseOptions,
      projectDatabase: { isProvisioned: false, hasProject: false },
    });

    expect(prompt).toContain('not provisioned');
    expect(prompt).toContain('blocked/unavailable');
    expect(prompt).not.toMatch(/DATABASE_URL\s*=|VITE_CODEART_DB_|anonKey|connection secret/i);
  });
});
