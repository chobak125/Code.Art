import { createHash, randomUUID } from 'node:crypto';
import dns from 'node:dns/promises';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  assertReleaseNotBlocked,
  PUBLISH_DATABASE_REFERENCE_FILE,
  PublishDatabaseError,
  resolvePublishDatabase,
  runDeployDatabaseHealthCheck,
  toSnapshotReference,
  type DeployMode,
} from './publish-database';
import { DockerPublishBuildExecutor, type PublishBuildExecutor } from './publish-executor';
import {
  getFullstackRuntimeDir,
  NodeFullstackRuntimeLauncher,
  readFullstackRuntimeDescriptor,
  resolveFullstackRuntimePort,
  resolveFullstackServerEntry,
  writeFullstackRuntimeDescriptor,
  writeFullstackRuntimeEnvFile,
  type FullstackRuntimeLauncher,
} from './publish-runtime';
import { ensureDatabaseReady, isDatabaseConfigured, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import type { DbExecutor } from '~/lib/.server/db/types';
import { buildInstanceRuntimeDsn } from '~/lib/.server/runtime/project-db-provisioning';
import { ProjectDatabaseRegistry, type ProjectDatabaseInstance } from '~/lib/.server/runtime/project-db-registry';
import { getWorkspaceHostDir } from '~/lib/.server/runtime/workspace-paths';

export type DomainStatus = 'none' | 'pending_dns' | 'verified' | 'ssl_active' | 'error';

export interface PublishedDeploymentRecord {
  id: string;
  ownerKey: string;
  userId?: string | null;
  workspaceId: string;
  slug: string;
  customDomain: string | null;
  domainVerificationToken: string | null;
  domainStatus: DomainStatus;
  deployMode: DeployMode;
  buildDir: string;
  status: 'building' | 'live' | 'failed' | 'stopped';
  version: number;
  lastBuildLog: string;
  publicUrl: string;
  publishedAt: string;
  updatedAt: string;
  releaseId?: string;
  sourceRevision?: string;
  artifactManifest?: { files: string[]; sha256: string };

  /** Phase 8 — the isolated database instance bound to a full-stack release. */
  databaseInstanceId?: string | null;

  /** Phase 8 — the local port of the separate full-stack runtime. */
  runtimePort?: number | null;

  /** Phase 8 — the last release health verdict (connectivity + migration + primary flow). */
  healthStatus?: 'pending' | 'healthy' | 'failed';
}

export function getPublishRootDir(env?: RuntimeEnv): string {
  const configured = resolveEnvVar('CODEART_PUBLISH_ROOT', env)?.trim();

  if (configured) {
    return path.resolve(configured);
  }

  return path.resolve(process.cwd(), '.codeart-published');
}

export function getPublishBaseDomain(env?: RuntimeEnv): string | null {
  const raw = resolveEnvVar('CODEART_PUBLISH_DOMAIN', env)?.trim().toLowerCase();

  if (!raw) {
    return null;
  }

  return raw.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
}

export function normalizeDeploySlug(raw: string, fallbackWorkspaceId = 'app'): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 42);

  if (cleaned.length >= 3) {
    return cleaned;
  }

  const hash = createHash('sha256').update(`${fallbackWorkspaceId}:${Date.now()}`).digest('hex').slice(0, 8);

  return `app-${hash}`;
}

export function normalizeCustomDomain(raw: string): string | null {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');

  if (
    !cleaned ||
    cleaned.length > 253 ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(cleaned)
  ) {
    return null;
  }

  return cleaned;
}

export function buildPublicDeployUrl(input: {
  slug: string;
  customDomain?: string | null;
  domainStatus?: DomainStatus;
  requestOrigin?: string;
  publishBaseDomain?: string | null;
}): string {
  if (input.customDomain && (input.domainStatus === 'verified' || input.domainStatus === 'ssl_active')) {
    return `https://${input.customDomain}`;
  }

  if (input.publishBaseDomain) {
    return `https://${input.slug}.${input.publishBaseDomain}`;
  }

  throw new Error('CODEART_PUBLISH_DOMAIN is required to keep published applications on an isolated origin.');
}

function getRegistryPath(env?: RuntimeEnv): string {
  return path.join(getPublishRootDir(env), '_registry.json');
}

function getDomainsMapPath(env?: RuntimeEnv): string {
  return path.join(getPublishRootDir(env), '_domains.json');
}

function getReleaseHistoryPath(slug: string, env?: RuntimeEnv): string {
  return path.join(getPublishRootDir(env), '_releases', `${slug}.json`);
}

async function readReleaseHistory(slug: string, env?: RuntimeEnv): Promise<PublishedDeploymentRecord[]> {
  try {
    return JSON.parse(await fs.readFile(getReleaseHistoryPath(slug, env), 'utf8')) as PublishedDeploymentRecord[];
  } catch {
    return [];
  }
}

async function writeReleaseHistory(
  slug: string,
  releases: PublishedDeploymentRecord[],
  env?: RuntimeEnv,
): Promise<void> {
  const file = getReleaseHistoryPath(slug, env);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(releases.slice(-20), null, 2), 'utf8');
}

async function buildArtifactManifest(root: string): Promise<{ files: string[]; sha256: string }> {
  const files: string[] = [];

  async function walk(directory: string): Promise<void> {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) {
        throw new Error('Artifact contains a symbolic link.');
      }

      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        await walk(absolute);
      } else if (entry.isFile()) {
        if (
          entry.name === '.env' ||
          entry.name.startsWith('.env.') ||
          /(?:\.pem|\.key|\.p12|\.pfx)$/i.test(entry.name)
        ) {
          throw new Error(`Artifact contains a secret-like file: ${relative}`);
        }

        files.push(relative);
      }
    }
  }

  await walk(root);
  files.sort();

  const hash = createHash('sha256');

  for (const relative of files) {
    hash.update(relative);
    hash.update('\0');
    hash.update(await fs.readFile(path.join(root, relative)));
    hash.update('\0');
  }

  return { files, sha256: hash.digest('hex') };
}

/**
 * Phase 8 — the manifest of a full-stack release.
 *
 * The runtime release contains the whole server side of the app, so the
 * dependency tree is not part of the manifest. Secret-like files are skipped
 * instead of failing the release: they must never reach a published runtime.
 */
async function buildRuntimeArtifactManifest(root: string): Promise<{ files: string[]; sha256: string }> {
  const files: string[] = [];

  async function walk(directory: string): Promise<void> {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) {
        throw new Error('Artifact contains a symbolic link.');
      }

      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.codeart') {
          continue;
        }

        await walk(absolute);
      } else if (entry.isFile()) {
        if (
          entry.name === '.env' ||
          entry.name.startsWith('.env.') ||
          /(?:\.pem|\.key|\.p12|\.pfx)$/i.test(entry.name)
        ) {
          continue;
        }

        files.push(relative);
      }
    }
  }

  await walk(root);
  files.sort();

  const hash = createHash('sha256');

  for (const relative of files) {
    hash.update(relative);
    hash.update('\0');
    hash.update(await fs.readFile(path.join(root, relative)));
    hash.update('\0');
  }

  return { files, sha256: hash.digest('hex') };
}

async function validateStagedRelease(root: string): Promise<void> {
  const indexPath = path.join(root, 'index.html');

  if (!(await pathExists(indexPath))) {
    throw new Error('خروجی انتشار باید شامل index.html معتبر باشد.');
  }

  const indexStat = await fs.stat(indexPath);

  if (!indexStat.isFile() || indexStat.size === 0 || indexStat.size > 10 * 1024 * 1024) {
    throw new Error('فایل index.html خروجی انتشار معتبر نیست.');
  }

  const manifest = await buildArtifactManifest(root);

  if (!manifest.files.includes('index.html') || manifest.files.length === 0) {
    throw new Error('manifest خروجی انتشار خالی یا ناقص است.');
  }
}

async function readFileRegistry(env?: RuntimeEnv): Promise<Record<string, PublishedDeploymentRecord>> {
  try {
    const raw = await fs.readFile(getRegistryPath(env), 'utf8');
    return JSON.parse(raw) as Record<string, PublishedDeploymentRecord>;
  } catch {
    return {};
  }
}

async function writeFileRegistry(records: Record<string, PublishedDeploymentRecord>, env?: RuntimeEnv): Promise<void> {
  const root = getPublishRootDir(env);
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(getRegistryPath(env), JSON.stringify(records, null, 2), 'utf8');

  // Also maintain fast domain -> slug index for server/runtime-gateway.mjs
  const domainsMap: Record<string, string> = {};

  for (const rec of Object.values(records)) {
    if (
      rec.status === 'live' &&
      rec.customDomain &&
      (rec.domainStatus === 'verified' || rec.domainStatus === 'ssl_active')
    ) {
      domainsMap[rec.customDomain.toLowerCase()] = rec.slug;
    }
  }

  await fs.writeFile(getDomainsMapPath(env), JSON.stringify(domainsMap, null, 2), 'utf8');
}

const SOURCE_EXCLUDED_DIRS = new Set(['node_modules', '.git', '.codeart', 'dist', 'build', 'out']);

const PUBLISHABLE_STATIC_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.txt',
  '.map',
  '.webmanifest',
  '.xml',
  '.wasm',
]);

async function copyDirectoryRecursive(
  src: string,
  dest: string,
  options?: { sourceSnapshot?: boolean },
): Promise<void> {
  await fs.mkdir(dest, { recursive: true });

  const entries = await fs.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    if (
      (options?.sourceSnapshot &&
        (SOURCE_EXCLUDED_DIRS.has(entry.name) || entry.name === '.env' || entry.name.startsWith('.env.'))) ||
      (!options?.sourceSnapshot &&
        (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.codeart'))
    ) {
      continue;
    }

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      await copyDirectoryRecursive(srcPath, destPath, options);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

/**
 * Copies a release into the private runtime directory of a full-stack app.
 *
 * Unlike the static artifact copy, the runtime copy keeps the server code and
 * its dependencies, but still refuses every secret-like file.
 */
async function copyRuntimeRelease(
  src: string,
  dest: string,
  options?: { includeNodeModules?: boolean },
): Promise<void> {
  await fs.mkdir(dest, { recursive: true });

  const entries = await fs.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    if (
      entry.name === '.env' ||
      entry.name.startsWith('.env.') ||
      entry.name === '.git' ||
      entry.name === '.codeart' ||
      (!options?.includeNodeModules && entry.name === 'node_modules') ||
      /(?:^|\.)(?:pem|key|p12|pfx)$/i.test(entry.name)
    ) {
      continue;
    }

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      await copyRuntimeRelease(srcPath, destPath, options);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function copyValidatedStaticArtifacts(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });

  const entries = await fs.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    if (
      entry.isSymbolicLink() ||
      entry.name === '.env' ||
      entry.name.startsWith('.env.') ||
      entry.name === PUBLISH_DATABASE_REFERENCE_FILE
    ) {
      continue;
    }

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      await copyValidatedStaticArtifacts(srcPath, destPath);
    } else if (entry.isFile() && PUBLISHABLE_STATIC_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function safeReplaceDir(src: string, dest: string): Promise<void> {
  await fs.rm(dest, { recursive: true, force: true }).catch(() => undefined);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await fs.rename(src, dest);
      return;
    } catch (err: any) {
      if (attempt < 2 && (err?.code === 'EPERM' || err?.code === 'EBUSY')) {
        await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
        continue;
      }

      if (err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EXDEV') {
        await copyDirectoryRecursive(src, dest);
        await fs.rm(src, { recursive: true, force: true }).catch(() => undefined);

        return;
      }

      throw err;
    }
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function getWorkspaceDeployment(input: {
  ownerKey: string;
  workspaceId: string;
  requestOrigin?: string;
  env?: RuntimeEnv;
}): Promise<PublishedDeploymentRecord | null> {
  const publishBaseDomain = getPublishBaseDomain(input.env);

  if (isDatabaseConfigured(input.env)) {
    const db = await ensureDatabaseReady(input.env);

    const res = await db.query<{
      id: string;
      owner_key: string;
      user_id: string | null;
      workspace_id: string;
      slug: string;
      custom_domain: string | null;
      domain_verification_token: string | null;
      domain_status: DomainStatus;
      deploy_mode: 'static' | 'fullstack';
      build_dir: string;
      status: 'building' | 'live' | 'failed' | 'stopped';
      version: number;
      last_build_log: string | null;
      published_at: string;
      updated_at: string;
      database_instance_id: string | null;
      runtime_port: number | null;
      health_status: 'pending' | 'healthy' | 'failed';
    }>(`SELECT * FROM published_deployments WHERE owner_key = $1 AND workspace_id = $2 LIMIT 1`, [
      input.ownerKey,
      input.workspaceId,
    ]);

    const row = res.rows[0];

    if (row) {
      return {
        id: row.id,
        ownerKey: row.owner_key,
        userId: row.user_id,
        workspaceId: row.workspace_id,
        slug: row.slug,
        customDomain: row.custom_domain,
        domainVerificationToken: row.domain_verification_token,
        domainStatus: row.domain_status,
        deployMode: row.deploy_mode,
        buildDir: row.build_dir,
        status: row.status,
        version: row.version,
        lastBuildLog: row.last_build_log || '',
        publicUrl: buildPublicDeployUrl({
          slug: row.slug,
          customDomain: row.custom_domain,
          domainStatus: row.domain_status,
          requestOrigin: input.requestOrigin,
          publishBaseDomain,
        }),
        publishedAt: String(row.published_at),
        updatedAt: String(row.updated_at),
        databaseInstanceId: row.database_instance_id ?? null,
        runtimePort: row.runtime_port ?? null,
        healthStatus: row.health_status ?? 'pending',
      };
    }
  }

  const registry = await readFileRegistry(input.env);

  const found = Object.values(registry).find(
    (r) => r.ownerKey === input.ownerKey && r.workspaceId === input.workspaceId,
  );

  if (!found) {
    return null;
  }

  return {
    ...found,
    publicUrl: buildPublicDeployUrl({
      slug: found.slug,
      customDomain: found.customDomain,
      domainStatus: found.domainStatus,
      requestOrigin: input.requestOrigin,
      publishBaseDomain,
    }),
  };
}

/**
 * Phase 8 — the runtime environment of a full-stack release.
 *
 * The values are produced on the server, from the vault, and are written into a
 * server-side file that is never served. The published app reaches its own
 * project database through the isolated runtime bridge, and the credential it
 * carries is bound to the instance of **its own** project.
 */
async function buildFullstackRuntimeEnv(input: {
  instance: ProjectDatabaseInstance;
  env?: RuntimeEnv;
  db?: DbExecutor;
}): Promise<Record<string, string>> {
  const dsn = await buildInstanceRuntimeDsn({
    instance: input.instance,
    env: input.env,
    db: input.db,
  });

  const db = input.db ?? (await ensureDatabaseReady(input.env));
  const registry = new ProjectDatabaseRegistry(db, input.env);
  const secrets = await registry.readSecrets(input.instance.id);

  if (!secrets) {
    throw new PublishDatabaseError(
      'database_unavailable',
      'انتشار نسخه جدید مسدود شد: اطلاعات دسترسی دیتابیس داخلی در دسترس نیست.',
    );
  }

  return {
    DATABASE_URL: dsn,
    CODEART_DB_PROJECT_ID: input.instance.id,
    CODEART_DB_PROJECT_TOKEN: secrets.runtimeToken,
    CODEART_DB_REST_URL: '/api/project-db/rest',
    VITE_CODEART_DB_REST_URL: '/api/project-db/rest',
    VITE_CODEART_DB_PROJECT_ID: input.instance.id,
  };
}

export async function publishWorkspaceApp(input: {
  ownerKey: string;
  userId?: string | null;
  workspaceId: string;
  requestedSlug?: string;
  filesSnapshot?: Array<{ relativePath: string; content: string }>;
  requestOrigin?: string;
  env?: RuntimeEnv;
  buildExecutor?: PublishBuildExecutor;
  healthCheck?: (stagedDir: string) => Promise<boolean>;

  /*
   * Phase 8 — the explicit publish contract.
   *
   * `static` publishes a static artifact and never touches a database.
   * `fullstack` publishes a release that runs in its own runtime and is bound to
   * the isolated database of the same project.
   */
  deployMode?: DeployMode;
  runtimeLauncher?: FullstackRuntimeLauncher;
}): Promise<PublishedDeploymentRecord> {
  const existing = await getWorkspaceDeployment({
    ownerKey: input.ownerKey,
    workspaceId: input.workspaceId,
    requestOrigin: input.requestOrigin,
    env: input.env,
  });

  const deployMode: DeployMode = input.deployMode ?? existing?.deployMode ?? 'static';
  const isFullstack = deployMode === 'fullstack';

  const slug = existing?.slug || normalizeDeploySlug(input.requestedSlug || input.workspaceId, input.workspaceId);

  // Strict cross-tenant slug ownership guard BEFORE touching any disk files or registry
  const preCheckRegistry = await readFileRegistry(input.env);
  const existingBySlug = preCheckRegistry[slug];

  if (existingBySlug && existingBySlug.ownerKey !== input.ownerKey) {
    throw new Error(`شناسه آدرس «${slug}» قبلاً توسط کاربر دیگری ثبت شده است. لطفاً نام دیگری انتخاب کنید.`);
  }

  if (isDatabaseConfigured(input.env)) {
    const db = await ensureDatabaseReady(input.env);

    const conflict = await db.query<{ owner_key: string; workspace_id: string }>(
      `SELECT owner_key, workspace_id FROM published_deployments WHERE slug = $1 LIMIT 1`,
      [slug],
    );

    if (conflict.rows[0] && conflict.rows[0].owner_key !== input.ownerKey) {
      throw new Error(`شناسه آدرس «${slug}» قبلاً توسط کاربر دیگری ثبت شده است. لطفاً نام دیگری انتخاب کنید.`);
    }
  }

  const workspaceDir = getWorkspaceHostDir(input.ownerKey, input.workspaceId, input.env);
  await fs.mkdir(workspaceDir, { recursive: true });

  const publishRoot = getPublishRootDir(input.env);
  const buildRoot = path.join(publishRoot, '_builds');
  const snapshotDir = path.join(buildRoot, `${slug}-${randomUUID()}`);
  await fs.mkdir(buildRoot, { recursive: true });
  await copyDirectoryRecursive(workspaceDir, snapshotDir, { sourceSnapshot: true });

  /*
   * Phase 8 — resolve the isolated database of this project before anything is
   * built. A full-stack release fails closed when the project has no usable
   * database, so a broken database can never reach the live directory.
   */
  let deployDatabase: Awaited<ReturnType<typeof resolvePublishDatabase>> = null;

  if (isFullstack) {
    try {
      deployDatabase = await resolvePublishDatabase({
        ownerKey: input.ownerKey,
        workspaceId: input.workspaceId,
        env: input.env,
      });
    } catch (error) {
      throw new PublishDatabaseError(
        'database_unavailable',
        `انتشار نسخه جدید مسدود شد: دیتابیس داخلی پروژه در دسترس نیست. ${error instanceof Error ? error.message : ''}`.trim(),
      );
    }

    if (!deployDatabase) {
      throw new PublishDatabaseError(
        'database_unavailable',
        'انتشار نسخه جدید مسدود شد: پروژه دیتابیس داخلی اختصاصی ندارد.',
      );
    }

    assertReleaseNotBlocked(deployDatabase.instance);
  }

  if (Array.isArray(input.filesSnapshot)) {
    for (const file of input.filesSnapshot) {
      const cleanRel = file.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');

      if (!cleanRel || cleanRel.includes('..') || cleanRel.startsWith('node_modules/') || cleanRel.startsWith('.env')) {
        continue;
      }

      const full = path.resolve(snapshotDir, cleanRel);

      if (!full.startsWith(path.resolve(snapshotDir) + path.sep)) {
        continue;
      }

      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, file.content, 'utf8');
    }
  }

  /*
   * Phase 8 — the build snapshot receives a credential **reference** only.
   * The reference carries identifiers and opaque handles; the password and the
   * runtime token never leave the server-side vault.
   */
  if (deployDatabase) {
    await fs.writeFile(
      path.join(snapshotDir, PUBLISH_DATABASE_REFERENCE_FILE),
      `${JSON.stringify(toSnapshotReference(deployDatabase.reference), null, 2)}\n`,
      'utf8',
    );
  }

  let buildLog = '';
  let sourceOutputDir = snapshotDir;

  const pkgPath = path.join(snapshotDir, 'package.json');

  try {
    if (await pathExists(pkgPath)) {
      const pkgRaw = await fs.readFile(pkgPath, 'utf8').catch(() => '{}');
      const pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
      const executor = input.buildExecutor || new DockerPublishBuildExecutor();

      const configuredTimeout = Number(
        input.env?.CODEART_PUBLISH_BUILD_TIMEOUT_MS || process.env.CODEART_PUBLISH_BUILD_TIMEOUT_MS,
      );

      const buildTimeoutMs = Number.isFinite(configuredTimeout)
        ? Math.min(10 * 60_000, Math.max(1_000, configuredTimeout))
        : 120_000;

      const installCommand = (await pathExists(path.join(snapshotDir, 'package-lock.json')))
        ? ['npm', 'ci', '--no-audit', '--no-fund']
        : ['npm', 'install', '--no-audit', '--no-fund'];

      const installRes = await executor.run(snapshotDir, installCommand, buildTimeoutMs, input.env);
      buildLog += `$ ${installCommand.join(' ')}\n${installRes.log}\n`;

      if (installRes.exitCode !== 0) {
        throw new Error(`نصب وابستگی‌ها ناموفق بود:\n${installRes.log.slice(-800)}`);
      }

      if (pkg.scripts?.build) {
        const buildRes = await executor.run(snapshotDir, ['npm', 'run', 'build'], buildTimeoutMs, input.env);
        buildLog += `$ npm run build\n${buildRes.log}\n`;

        if (buildRes.exitCode !== 0) {
          throw new Error(`بیلد پروژه برای انتشار ناموفق بود:\n${buildRes.log.slice(-1000)}`);
        }
      }

      const candidates = [
        path.join(snapshotDir, 'dist'),
        path.join(snapshotDir, 'build', 'client'),
        path.join(snapshotDir, 'build'),
        path.join(snapshotDir, 'out'),
      ];

      for (const candidate of candidates) {
        if (await pathExists(path.join(candidate, 'index.html'))) {
          sourceOutputDir = candidate;
          break;
        }
      }

      if (sourceOutputDir === snapshotDir) {
        throw new Error('بیلد پروژه خروجی استاتیک پشتیبانی‌شده شامل index.html تولید نکرد.');
      }
    }

    /*
     * Phase 8 — the release gate of a full-stack release.
     *
     * The isolated database of the project must answer a connectivity probe, its
     * migration ledger must be clean and its primary flow must work. A failure
     * blocks the release here, before anything is swapped, so the previous live
     * release stays untouched.
     */
    let databaseHealth: Awaited<ReturnType<typeof runDeployDatabaseHealthCheck>> | null = null;

    if (deployDatabase) {
      databaseHealth = await runDeployDatabaseHealthCheck({
        instance: deployDatabase.instance,
        env: input.env,
      });

      if (!databaseHealth.ok) {
        throw new PublishDatabaseError(
          databaseHealth.code || 'database_unavailable',
          `انتشار نسخه جدید مسدود شد: ${databaseHealth.message}`,
        );
      }
    }

    const targetDir = path.join(publishRoot, slug);
    const prevBackupDir = `${targetDir}.prev`;
    const stagingDir = `${targetDir}.staging-${Date.now()}`;

    await fs.mkdir(publishRoot, { recursive: true });
    await copyValidatedStaticArtifacts(sourceOutputDir, stagingDir);

    if (!(await pathExists(path.join(stagingDir, 'index.html')))) {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      throw new Error('خروجی انتشار باید شامل index.html معتبر باشد.');
    }

    await validateStagedRelease(stagingDir);

    if (input.healthCheck && !(await input.healthCheck(stagingDir))) {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      throw new Error('بررسی سلامت release ناموفق بود و نسخه قبلی حفظ شد.');
    }

    const artifactManifest = await buildArtifactManifest(stagingDir);
    const releaseId = `${slug}-v${(existing?.version ?? 0) + 1}-${artifactManifest.sha256.slice(0, 12)}`;
    const immutableDir = path.join(publishRoot, '_releases', releaseId);
    await fs.mkdir(path.dirname(immutableDir), { recursive: true });
    await copyDirectoryRecursive(stagingDir, immutableDir);

    /*
     * Phase 8 — a full-stack release runs in its own runtime, in its own
     * directory, with its own environment, bound to the isolated database of
     * its own project.
     */
    let runtimePort: number | null = null;
    let runtimePid: number | null = null;
    let runtimeEntry: string | null = null;
    let runtimeManifest: { files: string[]; sha256: string } | null = null;

    if (isFullstack && deployDatabase) {
      const runtimeRoot = path.join(getFullstackRuntimeDir(input.env), slug);
      const runtimeReleaseDir = path.join(runtimeRoot, releaseId);

      await fs.rm(runtimeReleaseDir, { recursive: true, force: true }).catch(() => undefined);
      await fs.mkdir(runtimeRoot, { recursive: true });
      await copyRuntimeRelease(snapshotDir, runtimeReleaseDir, { includeNodeModules: true });

      runtimeManifest = await buildRuntimeArtifactManifest(runtimeReleaseDir);
      runtimeEntry = await resolveFullstackServerEntry(runtimeReleaseDir);

      if (!runtimeEntry) {
        await fs.rm(runtimeReleaseDir, { recursive: true, force: true }).catch(() => undefined);
        throw new PublishDatabaseError(
          'runtime_entry_missing',
          'انتشار full-stack مسدود شد: در خروجی پروژه هیچ فایل سرور قابل اجرایی پیدا نشد.',
        );
      }

      const runtimeEnv = await buildFullstackRuntimeEnv({
        instance: deployDatabase.instance,
        env: input.env,
      });

      await writeFullstackRuntimeEnvFile(slug, runtimeEnv, input.env);

      const previousDescriptor = await readFullstackRuntimeDescriptor(slug, input.env);

      if (previousDescriptor?.pid) {
        const launcher = input.runtimeLauncher ?? new NodeFullstackRuntimeLauncher();
        await launcher.stop({ pid: previousDescriptor.pid }).catch(() => undefined);
      }

      const launcher = input.runtimeLauncher ?? new NodeFullstackRuntimeLauncher();
      runtimePort = resolveFullstackRuntimePort(slug, input.env);

      const launch = await launcher.start({
        slug,
        releaseDir: runtimeReleaseDir,
        entry: runtimeEntry,
        port: runtimePort,
        runtimeEnv,
        timeoutMs: 30_000,
      });

      runtimePort = launch.port;
      runtimePid = launch.pid;

      await writeFullstackRuntimeDescriptor(
        {
          slug,
          releaseId,
          releaseDir: runtimeReleaseDir,
          entry: runtimeEntry,
          port: runtimePort,
          instanceId: deployDatabase.instance.id,
          projectId: deployDatabase.instance.projectId,
          status: 'running',
          pid: runtimePid,
          startedAt: new Date().toISOString(),
          stoppedAt: null,
        },
        input.env,
      );
    }

    // Preserve previous live release in `.prev` for safe rollback before atomic swap
    if (await pathExists(targetDir)) {
      await safeReplaceDir(targetDir, prevBackupDir);
    }

    try {
      await safeReplaceDir(stagingDir, targetDir);
    } catch (error) {
      if (await pathExists(prevBackupDir)) {
        await safeReplaceDir(prevBackupDir, targetDir).catch(() => undefined);
      }

      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }

    const nowIso = new Date().toISOString();
    const nextVersion = (existing?.version ?? 0) + 1;
    const publishBaseDomain = getPublishBaseDomain(input.env);

    const record: PublishedDeploymentRecord = {
      id: existing?.id || randomUUID(),
      ownerKey: input.ownerKey,
      userId: input.userId ?? existing?.userId ?? null,
      workspaceId: input.workspaceId,
      slug,
      customDomain: existing?.customDomain ?? null,
      domainVerificationToken: existing?.domainVerificationToken ?? null,
      domainStatus: existing?.domainStatus ?? 'none',
      deployMode,
      buildDir: targetDir,
      status: 'live',
      version: nextVersion,
      lastBuildLog: buildLog.trim() || 'انتشار فایل‌های استاتیک با موفقیت انجام شد.',
      publicUrl: buildPublicDeployUrl({
        slug,
        customDomain: existing?.customDomain,
        domainStatus: existing?.domainStatus,
        requestOrigin: input.requestOrigin,
        publishBaseDomain,
      }),
      publishedAt: nowIso,
      updatedAt: nowIso,
      releaseId,
      sourceRevision: runtimeManifest?.sha256 ?? artifactManifest.sha256,
      artifactManifest: runtimeManifest ?? artifactManifest,
      databaseInstanceId: deployDatabase?.instance.id ?? existing?.databaseInstanceId ?? null,
      runtimePort,
      healthStatus: databaseHealth ? (databaseHealth.ok ? 'healthy' : 'failed') : 'pending',
    };

    const registry = await readFileRegistry(input.env);
    registry[slug] = record;
    await writeFileRegistry(registry, input.env);
    await writeReleaseHistory(slug, [...(await readReleaseHistory(slug, input.env)), record], input.env);

    if (isDatabaseConfigured(input.env)) {
      const db = await ensureDatabaseReady(input.env);
      await db.query(
        `INSERT INTO published_deployments (
         id, owner_key, user_id, workspace_id, slug, custom_domain, domain_verification_token,
         domain_status, deploy_mode, build_dir, status, version, last_build_log,
         database_instance_id, runtime_port, health_status, health_detail,
         published_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW(),NOW())
       ON CONFLICT (owner_key, workspace_id) DO UPDATE SET
         slug = EXCLUDED.slug,
         build_dir = EXCLUDED.build_dir,
         status = 'live',
         version = EXCLUDED.version,
         last_build_log = EXCLUDED.last_build_log,
         deploy_mode = EXCLUDED.deploy_mode,
         database_instance_id = EXCLUDED.database_instance_id,
         runtime_port = EXCLUDED.runtime_port,
         health_status = EXCLUDED.health_status,
         health_detail = EXCLUDED.health_detail,
         published_at = NOW(),
         updated_at = NOW()`,
        [
          record.id,
          record.ownerKey,
          record.userId,
          record.workspaceId,
          record.slug,
          record.customDomain,
          record.domainVerificationToken,
          record.domainStatus,
          record.deployMode,
          record.buildDir,
          record.status,
          record.version,
          record.lastBuildLog,
          record.databaseInstanceId ?? null,
          record.runtimePort ?? null,
          record.healthStatus ?? 'pending',
          JSON.stringify(databaseHealth ?? {}),
        ],
      );

      /*
       * Phase 8 — every release is recorded, so the health verdict of a
       * release survives the deployment itself.
       */
      await db.query(
        `INSERT INTO published_deployment_releases (
         id, deployment_id, version, release_dir, source_revision, artifact_manifest,
         deploy_mode, database_instance_id, health_status, health_detail
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (deployment_id, version) DO UPDATE SET
         release_dir = EXCLUDED.release_dir,
         source_revision = EXCLUDED.source_revision,
         artifact_manifest = EXCLUDED.artifact_manifest,
         deploy_mode = EXCLUDED.deploy_mode,
         database_instance_id = EXCLUDED.database_instance_id,
         health_status = EXCLUDED.health_status,
         health_detail = EXCLUDED.health_detail`,
        [
          randomUUID(),
          record.id,
          record.version,
          immutableDir,
          record.sourceRevision ?? null,
          JSON.stringify(record.artifactManifest ?? {}),
          record.deployMode,
          record.databaseInstanceId ?? null,
          record.healthStatus ?? 'pending',
          JSON.stringify(databaseHealth ?? {}),
        ],
      );
    }

    return record;
  } finally {
    await fs.rm(snapshotDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function attachAndVerifyCustomDomain(input: {
  ownerKey: string;
  workspaceId: string;
  customDomain: string;
  verifyNow?: boolean;
  requestOrigin?: string;
  env?: RuntimeEnv;
}): Promise<{ deployment: PublishedDeploymentRecord; verified: boolean; dnsMessageFa: string }> {
  const normalized = normalizeCustomDomain(input.customDomain);

  if (!normalized) {
    throw new Error('فرمت دامنه اختصاصی نامعتبر است (مثال: app.example.com).');
  }

  const existing = await getWorkspaceDeployment({
    ownerKey: input.ownerKey,
    workspaceId: input.workspaceId,
    requestOrigin: input.requestOrigin,
    env: input.env,
  });

  if (!existing) {
    throw new Error('ابتدا پروژه را منتشر کنید، سپس دامنه اختصاصی متصل کنید.');
  }

  // Strict cross-tenant custom domain ownership guard
  const domainRegistry = await readFileRegistry(input.env);

  const domainConflict = Object.values(domainRegistry).find(
    (r) => r.customDomain?.toLowerCase() === normalized && r.ownerKey !== input.ownerKey,
  );

  if (domainConflict) {
    throw new Error(`دامنه ${normalized} قبلاً به پروژه دیگری متصل شده است.`);
  }

  if (isDatabaseConfigured(input.env)) {
    const db = await ensureDatabaseReady(input.env);

    const conflict = await db.query<{ owner_key: string }>(
      `SELECT owner_key FROM published_deployments WHERE LOWER(custom_domain) = LOWER($1) LIMIT 1`,
      [normalized],
    );

    if (conflict.rows[0] && conflict.rows[0].owner_key !== input.ownerKey) {
      throw new Error(`دامنه ${normalized} قبلاً به پروژه دیگری متصل شده است.`);
    }
  }

  const token =
    existing.customDomain === normalized && existing.domainVerificationToken
      ? existing.domainVerificationToken
      : `codeart-verify=${createHash('sha256').update(`${existing.slug}:${normalized}:${existing.id}`).digest('hex').slice(0, 24)}`;

  let domainStatus: DomainStatus = 'pending_dns';
  let verified = false;
  let dnsMessageFa = `رکورد TXT را برای _codeart-verify.${normalized} و رکورد CNAME را ثبت کرده و سپس دکمه بررسی DNS را بزنید.`;

  if (input.verifyNow) {
    const baseDomain = getPublishBaseDomain(input.env);

    let txtMatched = false;
    let cnameMatched = false;

    try {
      const txtRecords = await dns.resolveTxt(`_codeart-verify.${normalized}`);
      txtMatched = txtRecords.some((chunks) => chunks.join('').includes(token));
    } catch {
      txtMatched = false;
    }

    if (baseDomain) {
      try {
        const cnames = await dns.resolveCname(normalized);
        cnameMatched = cnames.some((c) => c.toLowerCase().replace(/\.$/, '').endsWith(baseDomain));
      } catch {
        cnameMatched = false;
      }
    }

    if (txtMatched) {
      verified = true;
      domainStatus = 'ssl_active';
      dnsMessageFa = cnameMatched
        ? `مالکیت و اتصال DNS دامنه ${normalized} با موفقیت تأیید شد و گواهی SSL خودکار فعال است.`
        : `مالکیت دامنه ${normalized} (رکورد TXT) تأیید شد. برای فعال‌سازی ترافیک، مطمئن شوید رکورد CNAME نیز به سرور متصل است.`;
    } else {
      domainStatus = 'pending_dns';
      dnsMessageFa = `رکورد مالکیت TXT برای _codeart-verify.${normalized} هنوز شناسایی نشد. پس از ثبت TXT و CNAME چند دقیقه صبر کرده و دوباره بررسی کنید.`;
    }
  }

  const publishBaseDomain = getPublishBaseDomain(input.env);

  const updated: PublishedDeploymentRecord = {
    ...existing,
    customDomain: normalized,
    domainVerificationToken: token,
    domainStatus,
    publicUrl: buildPublicDeployUrl({
      slug: existing.slug,
      customDomain: normalized,
      domainStatus,
      requestOrigin: input.requestOrigin,
      publishBaseDomain,
    }),
    updatedAt: new Date().toISOString(),
  };

  const registry = await readFileRegistry(input.env);
  registry[updated.slug] = updated;
  await writeFileRegistry(registry, input.env);

  if (isDatabaseConfigured(input.env)) {
    const db = await ensureDatabaseReady(input.env);
    await db.query(
      `UPDATE published_deployments
       SET custom_domain = $3, domain_verification_token = $4, domain_status = $5, updated_at = NOW()
       WHERE owner_key = $1 AND workspace_id = $2`,
      [input.ownerKey, input.workspaceId, normalized, token, domainStatus],
    );
  }

  return { deployment: updated, verified, dnsMessageFa };
}

export async function rollbackWorkspaceApp(input: {
  ownerKey: string;
  workspaceId: string;
  requestOrigin?: string;
  env?: RuntimeEnv;
}): Promise<PublishedDeploymentRecord> {
  const existing = await getWorkspaceDeployment({
    ownerKey: input.ownerKey,
    workspaceId: input.workspaceId,
    requestOrigin: input.requestOrigin,
    env: input.env,
  });

  if (!existing) {
    throw new Error('انتشار فعالی برای بازگردانی یافت نشد.');
  }

  const prevBackupDir = `${existing.buildDir}.prev`;

  const history = await readReleaseHistory(existing.slug, input.env);
  const previous = history.filter((release) => release.version < existing.version).at(-1);

  if (previous?.releaseId) {
    const immutableDir = path.join(getPublishRootDir(input.env), '_releases', previous.releaseId);

    if (await pathExists(immutableDir)) {
      const stagingDir = `${existing.buildDir}.rollback-${Date.now()}`;
      await copyDirectoryRecursive(immutableDir, stagingDir);
      await safeReplaceDir(existing.buildDir, `${existing.buildDir}.rollback-old`).catch(() => undefined);
      await safeReplaceDir(stagingDir, existing.buildDir);

      const updated: PublishedDeploymentRecord = {
        ...previous,
        id: existing.id,
        ownerKey: existing.ownerKey,
        userId: existing.userId,
        workspaceId: existing.workspaceId,
        customDomain: existing.customDomain,
        domainVerificationToken: existing.domainVerificationToken,
        domainStatus: existing.domainStatus,
        status: 'live',
        buildDir: existing.buildDir,
        publicUrl: existing.publicUrl,
        lastBuildLog: `بازگردانی به نسخه ${previous.version} با موفقیت انجام شد.`,
        updatedAt: new Date().toISOString(),
      };

      const registry = await readFileRegistry(input.env);
      registry[updated.slug] = updated;
      await writeFileRegistry(registry, input.env);

      if (isDatabaseConfigured(input.env)) {
        const db = await ensureDatabaseReady(input.env);
        await db.query(
          `UPDATE published_deployments SET version = $3, build_dir = $4, last_build_log = $5, updated_at = NOW() WHERE owner_key = $1 AND workspace_id = $2`,
          [input.ownerKey, input.workspaceId, updated.version, updated.buildDir, updated.lastBuildLog],
        );
      }

      return updated;
    }
  }

  if (!(await pathExists(prevBackupDir))) {
    throw new Error('نسخه قبلی برای بازگردانی موجود نیست.');
  }

  const swapTmp = `${existing.buildDir}.swap-${Date.now()}`;
  await safeReplaceDir(existing.buildDir, swapTmp);
  await safeReplaceDir(prevBackupDir, existing.buildDir);
  await safeReplaceDir(swapTmp, prevBackupDir).catch(() => undefined);

  const nextVersion = Math.max(1, existing.version - 1);

  const updated: PublishedDeploymentRecord = {
    ...existing,
    version: nextVersion,
    status: 'live',
    lastBuildLog: `بازگردانی به نسخه ${nextVersion} با موفقیت انجام شد.`,
    updatedAt: new Date().toISOString(),
  };

  const registry = await readFileRegistry(input.env);
  registry[updated.slug] = updated;
  await writeFileRegistry(registry, input.env);

  if (isDatabaseConfigured(input.env)) {
    const db = await ensureDatabaseReady(input.env);
    await db.query(
      `UPDATE published_deployments SET version = $3, last_build_log = $4, updated_at = NOW()
       WHERE owner_key = $1 AND workspace_id = $2`,
      [input.ownerKey, input.workspaceId, nextVersion, updated.lastBuildLog],
    );
  }

  return updated;
}

export async function unpublishWorkspaceApp(input: {
  ownerKey: string;
  workspaceId: string;
  env?: RuntimeEnv;
}): Promise<boolean> {
  const existing = await getWorkspaceDeployment({
    ownerKey: input.ownerKey,
    workspaceId: input.workspaceId,
    env: input.env,
  });

  if (!existing) {
    return false;
  }

  await fs.rm(existing.buildDir, { recursive: true, force: true }).catch(() => undefined);

  const registry = await readFileRegistry(input.env);
  delete registry[existing.slug];
  await writeFileRegistry(registry, input.env);

  if (isDatabaseConfigured(input.env)) {
    const db = await ensureDatabaseReady(input.env);
    await db.query(`DELETE FROM published_deployments WHERE owner_key = $1 AND workspace_id = $2`, [
      input.ownerKey,
      input.workspaceId,
    ]);
  }

  return true;
}

/**
 * Standard Caddy / ACME On-Demand TLS verification endpoint logic.
 * Returns true ONLY for valid published subdomains or verified custom domains.
 */
export async function checkDomainForOnDemandTls(rawDomain: string, env?: RuntimeEnv): Promise<boolean> {
  const domain = normalizeCustomDomain(rawDomain);

  if (!domain) {
    return false;
  }

  const baseDomain = getPublishBaseDomain(env);
  const registry = await readFileRegistry(env);

  if (baseDomain && domain.endsWith(`.${baseDomain}`)) {
    const slug = domain.slice(0, -(baseDomain.length + 1));

    if (slug && registry[slug]?.status === 'live') {
      return true;
    }
  }

  if (
    Object.values(registry).some(
      (r) =>
        r.status === 'live' &&
        r.customDomain?.toLowerCase() === domain &&
        (r.domainStatus === 'verified' || r.domainStatus === 'ssl_active'),
    )
  ) {
    return true;
  }

  if (isDatabaseConfigured(env)) {
    const db = await ensureDatabaseReady(env);

    const res = await db.query<{ id: string }>(
      `SELECT id FROM published_deployments
       WHERE status = 'live' AND (
         (custom_domain = $1 AND domain_status IN ('verified', 'ssl_active'))
         OR ($2::text IS NOT NULL AND slug = $2)
       ) LIMIT 1`,
      [domain, baseDomain && domain.endsWith(`.${baseDomain}`) ? domain.slice(0, -(baseDomain.length + 1)) : null],
    );

    return res.rows.length > 0;
  }

  return false;
}
