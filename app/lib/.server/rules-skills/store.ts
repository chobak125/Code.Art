import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ensureDatabaseReady, isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import { resolveRuntimeEnvVar, sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';
import { toRuleSkillSlug, type RuleSkillItem, type RuleSkillKind, type RuleSkillScope } from '~/lib/rules-skills/types';

function getLocalRulesFile(ownerKey: string, env?: RuntimeEnv): string {
  const customRoot = resolveRuntimeEnvVar('CODEART_RULES_DIR', env)?.trim();
  const baseDir = path.resolve(customRoot || path.join(process.cwd(), 'data', 'rules-skills'));
  const safeOwner = sanitizeIdSegment(ownerKey, 'local');

  return path.join(baseDir, `${safeOwner}.json`);
}

async function readLocalList(ownerKey: string, env?: RuntimeEnv): Promise<RuleSkillItem[]> {
  const filePath = getLocalRulesFile(ownerKey, env);

  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);

    return Array.isArray(parsed) ? (parsed as RuleSkillItem[]) : [];
  } catch {
    return [];
  }
}

async function writeLocalList(ownerKey: string, items: RuleSkillItem[], env?: RuntimeEnv): Promise<void> {
  const filePath = getLocalRulesFile(ownerKey, env);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(items, null, 2), 'utf8');
}

interface DbRuleRow {
  id: string;
  owner_key: string;
  kind: RuleSkillKind;
  scope: RuleSkillScope;
  project_id: string | null;
  name: string;
  slug: string;
  description: string;
  content: string;
  enabled: boolean;
  always_apply: boolean;
  created_at: string | Date;
  updated_at: string | Date;
}

function rowToItem(row: DbRuleRow): RuleSkillItem {
  return {
    id: String(row.id),
    kind: row.kind,
    scope: row.scope,
    projectId: row.project_id ?? null,
    name: row.name,
    slug: row.slug,
    description: row.description || '',
    content: row.content,
    enabled: Boolean(row.enabled),
    alwaysApply: Boolean(row.always_apply),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

export async function listRulesAndSkills(
  ownerKey: string,
  projectId?: string | null,
  env?: RuntimeEnv,
): Promise<RuleSkillItem[]> {
  if (!isDatabaseConfigured(env)) {
    const all = await readLocalList(ownerKey, env);

    if (!projectId) {
      return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }

    return all
      .filter((item) => item.scope === 'account' || (item.projectId || 'default') === projectId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  const db = await ensureDatabaseReady(env);

  if (!projectId) {
    const res = await db.query<DbRuleRow>(
      `SELECT id, owner_key, kind, scope, project_id, name, slug, description, content, enabled, always_apply, created_at, updated_at
       FROM user_rules_skills
       WHERE owner_key = $1
       ORDER BY updated_at DESC`,
      [ownerKey],
    );

    return res.rows.map(rowToItem);
  }

  const res = await db.query<DbRuleRow>(
    `SELECT id, owner_key, kind, scope, project_id, name, slug, description, content, enabled, always_apply, created_at, updated_at
     FROM user_rules_skills
     WHERE owner_key = $1 AND (scope = 'account' OR COALESCE(project_id, 'default') = $2)
     ORDER BY updated_at DESC`,
    [ownerKey, projectId],
  );

  return res.rows.map(rowToItem);
}

export interface UpsertRuleSkillInput {
  id?: string;
  kind: RuleSkillKind;
  scope: RuleSkillScope;
  projectId?: string | null;
  name: string;
  slug?: string;
  description?: string;
  content: string;
  enabled?: boolean;
  alwaysApply?: boolean;
}

export async function upsertRuleOrSkill(
  ownerKey: string,
  input: UpsertRuleSkillInput,
  env?: RuntimeEnv,
): Promise<RuleSkillItem> {
  const id = input.id && /^[0-9a-f-]{32,36}$/i.test(input.id) ? input.id : randomUUID();
  const normalizedProjectId = input.scope === 'account' ? null : input.projectId?.trim() || 'default';
  const cleanName = input.name.trim();
  const cleanSlug = toRuleSkillSlug(input.slug?.trim() || cleanName);
  const now = new Date().toISOString();

  if (!isDatabaseConfigured(env)) {
    const items = await readLocalList(ownerKey, env);
    const idx = items.findIndex((i) => i.id === id);

    const record: RuleSkillItem = {
      id,
      kind: input.kind,
      scope: input.scope,
      projectId: normalizedProjectId,
      name: cleanName,
      slug: cleanSlug,
      description: (input.description ?? '').trim(),
      content: input.content.trim(),
      enabled: input.enabled ?? true,
      alwaysApply: input.alwaysApply ?? input.kind === 'rule',
      createdAt: idx >= 0 ? items[idx].createdAt : now,
      updatedAt: now,
    };

    if (idx >= 0) {
      items[idx] = record;
    } else {
      items.unshift(record);
    }

    await writeLocalList(ownerKey, items, env);

    return record;
  }

  const db = await ensureDatabaseReady(env);

  const existing = await db.query<{ id: string }>(
    `SELECT id FROM user_rules_skills WHERE id = $1 AND owner_key = $2 LIMIT 1`,
    [id, ownerKey],
  );

  if (existing.rows.length > 0) {
    const updated = await db.query<DbRuleRow>(
      `UPDATE user_rules_skills
       SET kind = $3,
           scope = $4,
           project_id = $5,
           name = $6,
           slug = $7,
           description = $8,
           content = $9,
           enabled = $10,
           always_apply = $11,
           updated_at = NOW()
       WHERE id = $1 AND owner_key = $2
       RETURNING id, owner_key, kind, scope, project_id, name, slug, description, content, enabled, always_apply, created_at, updated_at`,
      [
        id,
        ownerKey,
        input.kind,
        input.scope,
        normalizedProjectId,
        cleanName,
        cleanSlug,
        (input.description ?? '').trim(),
        input.content.trim(),
        input.enabled ?? true,
        input.alwaysApply ?? input.kind === 'rule',
      ],
    );

    return rowToItem(updated.rows[0]);
  }

  const inserted = await db.query<DbRuleRow>(
    `INSERT INTO user_rules_skills (
       id, owner_key, kind, scope, project_id, name, slug, description, content, enabled, always_apply
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id, owner_key, kind, scope, project_id, name, slug, description, content, enabled, always_apply, created_at, updated_at`,
    [
      id,
      ownerKey,
      input.kind,
      input.scope,
      normalizedProjectId,
      cleanName,
      cleanSlug,
      (input.description ?? '').trim(),
      input.content.trim(),
      input.enabled ?? true,
      input.alwaysApply ?? input.kind === 'rule',
    ],
  );

  return rowToItem(inserted.rows[0]);
}

export async function deleteRuleOrSkill(ownerKey: string, id: string, env?: RuntimeEnv): Promise<boolean> {
  if (!isDatabaseConfigured(env)) {
    const items = await readLocalList(ownerKey, env);
    const next = items.filter((item) => item.id !== id);

    if (next.length === items.length) {
      return false;
    }

    await writeLocalList(ownerKey, next, env);

    return true;
  }

  const db = await ensureDatabaseReady(env);
  const res = await db.query(`DELETE FROM user_rules_skills WHERE id = $1 AND owner_key = $2`, [id, ownerKey]);

  return (res.rowCount ?? 0) > 0;
}
