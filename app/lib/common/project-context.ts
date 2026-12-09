import type { FileMap } from '~/lib/stores/files';

export interface ProjectContextMetadata {
  version: 1;
  exists: boolean;
  fileCount: number;
  paths: string[];
  manifestPaths: string[];
  frameworks: string[];
}

export interface PlanWorkspaceFile {
  path: string;
  content: string;
}

export interface PlanWorkspaceContext {
  version: 1;
  files: PlanWorkspaceFile[];
  truncated: boolean;
}

const MAX_METADATA_PATHS = 300;
const MAX_PLAN_FILES = 12;
const MAX_PLAN_TOTAL_CHARS = 48_000;
const MAX_PLAN_FILE_CHARS = 12_000;

const IGNORED_SEGMENTS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.vite', '.cache', 'coverage']);

const MANIFEST_NAMES = new Set([
  'package.json',
  'vite.config.ts',
  'vite.config.js',
  'next.config.ts',
  'next.config.js',
  'tsconfig.json',
  'README.md',
  'readme.md',
]);

function normalizeProjectPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\/home\/project\/?/, '')
    .replace(/^\/+/, '');
}

function isSafeContextPath(rawPath: string): boolean {
  const path = normalizeProjectPath(rawPath);

  if (!path || path.split('/').some((segment) => IGNORED_SEGMENTS.has(segment))) {
    return false;
  }

  const base = path.split('/').pop()?.toLowerCase() ?? '';

  return !(
    base === '.env' ||
    base.startsWith('.env.') ||
    base.endsWith('.pem') ||
    base.endsWith('.key') ||
    base === 'id_rsa' ||
    base === 'id_ed25519'
  );
}

function detectFrameworks(files: FileMap): string[] {
  const packageEntry = Object.entries(files).find(([path, entry]) => {
    return normalizeProjectPath(path) === 'package.json' && entry?.type === 'file';
  })?.[1];

  if (!packageEntry || packageEntry.type !== 'file') {
    return [];
  }

  let packageJson: Record<string, unknown>;

  try {
    packageJson = JSON.parse(packageEntry.content) as Record<string, unknown>;
  } catch {
    return [];
  }

  const dependencies = {
    ...((packageJson.dependencies as Record<string, unknown> | undefined) ?? {}),
    ...((packageJson.devDependencies as Record<string, unknown> | undefined) ?? {}),
  };

  const detected: string[] = [];

  const candidates: Array<[string, string]> = [
    ['react', 'React'],
    ['next', 'Next.js'],
    ['@remix-run/react', 'Remix'],
    ['react-router', 'React Router'],
    ['vue', 'Vue'],
    ['nuxt', 'Nuxt'],
    ['svelte', 'Svelte'],
    ['@sveltejs/kit', 'SvelteKit'],
    ['astro', 'Astro'],
    ['vite', 'Vite'],
    ['express', 'Express'],
    ['fastify', 'Fastify'],
  ];

  for (const [dependency, label] of candidates) {
    if (dependency in dependencies && !detected.includes(label)) {
      detected.push(label);
    }
  }

  return detected;
}

export function buildProjectContextMetadata(files: FileMap): ProjectContextMetadata {
  const filePaths = Object.entries(files)
    .filter(([path, entry]) => entry?.type === 'file' && isSafeContextPath(path))
    .map(([path]) => normalizeProjectPath(path))
    .sort();

  return {
    version: 1,
    exists: filePaths.length > 0,
    fileCount: filePaths.length,
    paths: filePaths.slice(0, MAX_METADATA_PATHS),
    manifestPaths: filePaths.filter((path) => MANIFEST_NAMES.has(path.split('/').pop() ?? '')).slice(0, 24),
    frameworks: detectFrameworks(files),
  };
}

export function resolveProjectFileCount(
  projectContext: ProjectContextMetadata | undefined,
  requestFiles: Record<string, unknown> | undefined,
): number {
  return projectContext?.fileCount ?? Object.keys(requestFiles ?? {}).length;
}

export function formatProjectContextMetadata(context?: ProjectContextMetadata): string | undefined {
  if (!context?.exists || context.fileCount === 0) {
    return undefined;
  }

  const shownPaths = context.paths.slice(0, 120);

  return [
    '<authoritative_project_metadata>',
    `existing_project=true`,
    `file_count=${context.fileCount}`,
    context.frameworks.length > 0 ? `frameworks=${context.frameworks.join(', ')}` : '',
    context.manifestPaths.length > 0 ? `manifests=${context.manifestPaths.join(', ')}` : '',
    shownPaths.length > 0 ? `known_paths=${shownPaths.join(', ')}` : '',
    'This metadata is authoritative for project existence and path/framework classification. File contents are intentionally omitted; inspect relevant files through the available read-only/project tools before editing.',
    '</authoritative_project_metadata>',
  ]
    .filter(Boolean)
    .join('\n');
}

function promptTerms(prompt: string): string[] {
  return [...new Set(prompt.toLowerCase().match(/[\p{L}\p{N}_-]{3,}/gu) ?? [])].slice(0, 40);
}

function relevanceScore(path: string, prompt: string): number {
  const normalizedPath = normalizeProjectPath(path).toLowerCase();
  const base = normalizedPath.split('/').pop() ?? normalizedPath;

  let score = MANIFEST_NAMES.has(base) ? 100 : 0;

  if (/^(src\/)?(app|main|index)\.(tsx?|jsx?|vue|svelte)$/.test(normalizedPath)) {
    score += 60;
  }

  for (const term of promptTerms(prompt)) {
    if (normalizedPath.includes(term)) {
      score += 20;
    }
  }

  return score;
}

export function buildPlanWorkspaceContext(files: FileMap, prompt: string): PlanWorkspaceContext {
  const candidates = Object.entries(files)
    .filter(
      ([path, entry]) =>
        entry?.type === 'file' &&
        !entry.isBinary &&
        !entry.isLocked &&
        !entry.lockedByFolder &&
        isSafeContextPath(path),
    )
    .map(([path, entry]) => ({
      path: normalizeProjectPath(path),
      content: entry?.type === 'file' ? entry.content : '',
      score: relevanceScore(path, prompt),
    }))
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const selected: PlanWorkspaceFile[] = [];

  let totalChars = 0;
  let truncated = candidates.length > MAX_PLAN_FILES;

  for (const candidate of candidates) {
    if (selected.length >= MAX_PLAN_FILES || totalChars >= MAX_PLAN_TOTAL_CHARS) {
      truncated = true;
      break;
    }

    const remaining = MAX_PLAN_TOTAL_CHARS - totalChars;
    const content = candidate.content.slice(0, Math.min(MAX_PLAN_FILE_CHARS, remaining));

    if (content.length < candidate.content.length) {
      truncated = true;
    }

    selected.push({ path: candidate.path, content });
    totalChars += content.length;
  }

  return { version: 1, files: selected, truncated };
}

export function formatPlanWorkspaceContext(context?: PlanWorkspaceContext): string | undefined {
  if (!context || context.files.length === 0) {
    return undefined;
  }

  return [
    '<read_only_workspace_context>',
    'The following bounded snapshot is read-only. Ground the plan in these real files and cite relevant paths. Never propose edits outside the user request.',
    ...context.files.flatMap((file) => [`<file path="${file.path}">`, file.content, '</file>']),
    context.truncated ? '<context_truncated>true</context_truncated>' : '',
    '</read_only_workspace_context>',
  ]
    .filter(Boolean)
    .join('\n');
}
