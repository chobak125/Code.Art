import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

const SCAN_ROOTS = ['app', 'electron', 'shared'];
const SCAN_EXTENSIONS = ['.ts', '.tsx'];
const IGNORED_DIRECTORIES = new Set(['node_modules', '.git', 'build', 'dist', '.cache', 'coverage']);

function collectFiles(directory: string, files: string[] = []): string[] {
  for (const entry of readdirSync(directory)) {
    if (IGNORED_DIRECTORIES.has(entry)) {
      continue;
    }

    const absolute = join(directory, entry);
    const stats = statSync(absolute);

    if (stats.isDirectory()) {
      collectFiles(absolute, files);
      continue;
    }

    if (SCAN_EXTENSIONS.some((extension) => entry.endsWith(extension))) {
      files.push(absolute);
    }
  }

  return files;
}

function collectSourceFiles(): string[] {
  const files: string[] = [];

  for (const root of SCAN_ROOTS) {
    const absolute = join(ROOT, root);

    try {
      if (statSync(absolute).isDirectory()) {
        collectFiles(absolute, files);
      }
    } catch {
      /* root is optional */
    }
  }

  return files;
}

/**
 * Phase 6 contract: the CodeArt product path must not contain the retired external
 * database product. Only the migration-aware identifiers and explicit prohibition
 * assertions are allowed to mention it.
 */
const ALLOWED_SUPABASE_CONTEXTS = [
  'phase6-project-database.spec.ts',
  'tests/unit/phase4-project-db.spec.ts',
  'app/lib/common/prompts/phase6-project-database.spec.ts',
];

const FORBIDDEN_SUPABASE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /supabase\.com/i, reason: 'external Supabase endpoint' },
  { pattern: /api\.supabase\.com/i, reason: 'external Supabase management API' },
  { pattern: /@supabase\/supabase-js/i, reason: 'Supabase client SDK dependency' },
  { pattern: /VITE_SUPABASE_[A-Z_]+/i, reason: 'Supabase browser credential variable' },
  { pattern: /SUPABASE_(URL|ANON_KEY|SERVICE_ROLE)/i, reason: 'Supabase credential variable' },
  { pattern: /boltAction\s+type="supabase"/i, reason: 'Supabase action contract' },
  { pattern: /type:\s*'supabase'/i, reason: 'Supabase action type' },
  { pattern: /case\s+'supabase'/i, reason: 'Supabase action branch' },
  { pattern: /connectorEnabled[^\n]*supabase/i, reason: 'Supabase connector toggle' },
  { pattern: /isConnectorEnabledInPlatform\('supabase'\)/i, reason: 'Supabase platform connector flag' },
];

describe('Phase 6 product path contract', () => {
  const sourceFiles = collectSourceFiles();

  it('scans the active product path', () => {
    expect(sourceFiles.length).toBeGreaterThan(100);
  });

  it.each(FORBIDDEN_SUPABASE_PATTERNS)('does not contain $reason', ({ pattern }) => {
    const offenders: string[] = [];

    for (const file of sourceFiles) {
      const relativePath = relative(ROOT, file).replaceAll('\\', '/');

      if (ALLOWED_SUPABASE_CONTEXTS.includes(relativePath)) {
        continue;
      }

      const content = readFileSync(file, 'utf8');

      if (pattern.test(content)) {
        offenders.push(relativePath);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('keeps the internal project database contract as the only database path', () => {
    const actions = readFileSync(join(ROOT, 'app/types/actions.ts'), 'utf8');

    expect(actions).toContain("export type ActionType = 'file' | 'shell' | 'project-db'");
    expect(actions).not.toContain("'supabase'");
  });

  it('exposes no Supabase route or connector activation path', () => {
    const routes = readFileSync(join(ROOT, 'app/routes.ts'), 'utf8');
    const activation = readFileSync(join(ROOT, 'app/lib/services/connectorActivation.ts'), 'utf8');
    const platform = readFileSync(join(ROOT, 'app/config/platform.ts'), 'utf8');

    expect(routes).not.toMatch(/api\/supabase/i);
    expect(activation).not.toMatch(/supabase/i);
    expect(platform).not.toMatch(/supabase/i);
  });
});
