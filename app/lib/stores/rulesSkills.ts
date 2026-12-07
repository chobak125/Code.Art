import { atom } from 'nanostores';
import {
  BUILTIN_RULE_SKILL_TEMPLATES,
  toRuleSkillSlug,
  type RuleSkillItem,
  type RuleSkillKind,
  type RuleSkillScope,
  type RuleSkillTemplate,
} from '~/lib/rules-skills/types';

export interface RulesSkillsState {
  loaded: boolean;
  loading: boolean;
  generating: boolean;
  activeProjectId: string;
  items: RuleSkillItem[];
}

const LOCAL_STORAGE_KEY = 'codeart_rules_skills_v1';

const DEFAULT_SEED_KEYS = ['adaptive-visual-identity-skill', 'living-motion-ui-skill', 'smart-discovery-clarify-skill'];

export function buildDefaultEditableSkills(): RuleSkillItem[] {
  const now = new Date().toISOString();

  return BUILTIN_RULE_SKILL_TEMPLATES.filter((t) => DEFAULT_SEED_KEYS.includes(t.key)).map((t) => ({
    id: `builtin-${t.key}`,
    kind: t.kind,
    scope: 'account',
    projectId: null,
    name: t.name,
    slug: toRuleSkillSlug(t.name),
    description: t.description,
    content: t.content,
    enabled: true,
    alwaysApply: t.alwaysApply,
    createdAt: now,
    updatedAt: now,
  }));
}

export function isSmartDiscoverySkillEnabled(items: RuleSkillItem[]): boolean {
  const match = items.find(
    (item) => item.id === 'builtin-smart-discovery-clarify-skill' || item.name.includes('شفاف‌سازی هوشمند'),
  );

  return match ? match.enabled : true;
}

function readLocalCache(): RuleSkillItem[] {
  if (typeof window === 'undefined') {
    return buildDefaultEditableSkills();
  }

  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);

    if (!raw) {
      return buildDefaultEditableSkills();
    }

    const parsed = JSON.parse(raw);

    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as RuleSkillItem[]) : buildDefaultEditableSkills();
  } catch {
    return buildDefaultEditableSkills();
  }
}

function writeLocalCache(items: RuleSkillItem[]): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* ignore quota errors */
  }
}

export const rulesSkillsStore = atom<RulesSkillsState>({
  loaded: false,
  loading: false,
  generating: false,
  activeProjectId: 'default',
  items: readLocalCache(),
});

export function setRulesActiveProjectId(projectId?: string): void {
  const clean = (projectId || 'default').trim() || 'default';

  if (rulesSkillsStore.get().activeProjectId !== clean) {
    rulesSkillsStore.set({ ...rulesSkillsStore.get(), activeProjectId: clean });
  }
}

export async function fetchRulesAndSkills(projectId?: string): Promise<RuleSkillItem[]> {
  const targetProject = (projectId || rulesSkillsStore.get().activeProjectId || 'default').trim() || 'default';
  rulesSkillsStore.set({ ...rulesSkillsStore.get(), loading: true, activeProjectId: targetProject });

  try {
    const res = await fetch(`/api/rules-skills?projectId=${encodeURIComponent(targetProject)}`, {
      credentials: 'same-origin',
    });

    if (!res.ok) {
      const cached = readLocalCache();
      rulesSkillsStore.set({ ...rulesSkillsStore.get(), loaded: true, loading: false, items: cached });

      return cached;
    }

    const data = (await res.json()) as { items?: RuleSkillItem[] };
    const rawServerItems = Array.isArray(data.items) ? data.items : [];
    const serverItems = rawServerItems.length > 0 ? rawServerItems : readLocalCache();
    writeLocalCache(serverItems);
    rulesSkillsStore.set({
      ...rulesSkillsStore.get(),
      loaded: true,
      loading: false,
      items: serverItems,
    });

    return serverItems;
  } catch {
    const cached = readLocalCache();
    rulesSkillsStore.set({ ...rulesSkillsStore.get(), loaded: true, loading: false, items: cached });

    return cached;
  }
}

export interface SaveRuleSkillPayload {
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

export async function saveRuleOrSkill(payload: SaveRuleSkillPayload): Promise<RuleSkillItem> {
  const state = rulesSkillsStore.get();

  const resolvedProjectId =
    payload.scope === 'account' ? null : payload.projectId || state.activeProjectId || 'default';

  try {
    const res = await fetch('/api/rules-skills', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, projectId: resolvedProjectId }),
    });

    const data = (await res.json()) as { item?: RuleSkillItem; error?: boolean; message?: string };

    if (!res.ok || !data.item) {
      throw new Error(data.message || 'ذخیره‌سازی ناموفق بود.');
    }

    const saved = data.item;
    const prev = state.items.filter((i) => i.id !== saved.id);
    const nextItems = [saved, ...prev];
    writeLocalCache(nextItems);
    rulesSkillsStore.set({ ...rulesSkillsStore.get(), items: nextItems });

    return saved;
  } catch (err) {
    // Fallback local persistence only if offline/unavailable and server returned network error
    if (err instanceof TypeError) {
      const now = new Date().toISOString();

      const localItem: RuleSkillItem = {
        id: payload.id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: payload.kind,
        scope: payload.scope,
        projectId: resolvedProjectId,
        name: payload.name.trim(),
        slug: toRuleSkillSlug(payload.slug || payload.name),
        description: (payload.description || '').trim(),
        content: payload.content.trim(),
        enabled: payload.enabled ?? true,
        alwaysApply: payload.alwaysApply ?? payload.kind === 'rule',
        createdAt: now,
        updatedAt: now,
      };

      const nextItems = [localItem, ...state.items.filter((i) => i.id !== localItem.id)];
      writeLocalCache(nextItems);
      rulesSkillsStore.set({ ...rulesSkillsStore.get(), items: nextItems });

      return localItem;
    }

    throw err;
  }
}

export async function toggleRuleOrSkill(item: RuleSkillItem): Promise<RuleSkillItem> {
  return saveRuleOrSkill({
    id: item.id,
    kind: item.kind,
    scope: item.scope,
    projectId: item.projectId,
    name: item.name,
    slug: item.slug,
    description: item.description,
    content: item.content,
    enabled: !item.enabled,
    alwaysApply: item.alwaysApply,
  });
}

export async function moveRuleOrSkillScope(item: RuleSkillItem, targetScope: RuleSkillScope): Promise<RuleSkillItem> {
  return saveRuleOrSkill({
    id: item.id,
    kind: item.kind,
    scope: targetScope,
    projectId: targetScope === 'account' ? null : rulesSkillsStore.get().activeProjectId || 'default',
    name: item.name,
    slug: item.slug,
    description: item.description,
    content: item.content,
    enabled: item.enabled,
    alwaysApply: item.alwaysApply,
  });
}

export async function deleteRuleOrSkill(id: string): Promise<void> {
  await fetch(`/api/rules-skills?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  }).catch(() => undefined);

  const nextItems = rulesSkillsStore.get().items.filter((i) => i.id !== id);
  writeLocalCache(nextItems);
  rulesSkillsStore.set({ ...rulesSkillsStore.get(), items: nextItems });
}

export async function addBuiltinRuleOrSkillTemplate(
  template: RuleSkillTemplate,
  scope: RuleSkillScope,
): Promise<RuleSkillItem> {
  return saveRuleOrSkill({
    kind: template.kind,
    scope,
    name: template.name,
    description: template.description,
    content: template.content,
    enabled: true,
    alwaysApply: template.alwaysApply,
  });
}

export async function generateRuleOrSkillDraftWithAI(input: {
  kind: RuleSkillKind;
  scope: RuleSkillScope;
  goal: string;
  provider: string;
  model: string;
}): Promise<{ name: string; description: string; content: string; alwaysApply: boolean }> {
  rulesSkillsStore.set({ ...rulesSkillsStore.get(), generating: true });

  try {
    const res = await fetch('/api/rules-skills/generate', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      draft?: { name: string; description: string; content: string; alwaysApply: boolean };
      message?: string;
    };

    if (!res.ok || !data.draft) {
      throw new Error(data.message || 'تولید با هوش مصنوعی ناموفق بود.');
    }

    return data.draft;
  } finally {
    rulesSkillsStore.set({ ...rulesSkillsStore.get(), generating: false });
  }
}

export { BUILTIN_RULE_SKILL_TEMPLATES };
