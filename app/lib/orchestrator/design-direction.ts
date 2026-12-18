import { renderDomainBlueprint } from '~/lib/templates/domain-blueprints';
import { detectProjectDomain, DOMAIN_META, type ProjectDomain } from '~/lib/templates/domain-starter-library';

/**
 * Per-project design direction — the mechanism that keeps CodeArt output from
 * collapsing into the same look on every build.
 *
 * A curated identity (layout, typography, palette, shape, background, motion,
 * density) is generated deterministically from the prompt and the project key,
 * then LOCKED for the project so follow-up turns stay visually consistent.
 * The rendered block is injected into every build prompt through the shared
 * canonical serializer, so API and Codex CLI obey the exact same direction.
 */

export interface DesignPalette {
  name: string;
  mood: string;
  colors: {
    background: string;
    surface: string;
    primary: string;
    accent: string;
    text: string;
    muted: string;
  };
}

export interface DesignDirection {
  version: 1;
  domain: ProjectDomain;
  layout: { id: string; directive: string };
  typography: { id: string; directive: string };
  palette: DesignPalette;
  shape: { cornerRadius: 'sharp' | 'soft' | 'round'; elevation: string };
  background: { id: string; directive: string };
  motion: { id: string; directive: string };
  density: 'compact' | 'balanced' | 'airy';
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/*  Curated identity dimensions                                        */
/* ------------------------------------------------------------------ */

interface Option<T> {
  id: string;
  directive: string;

  /** Which project domains pull this option most often. */
  affinity: ProjectDomain[];
  value?: T;
}

const LAYOUT_OPTIONS: Option<void>[] = [
  {
    id: 'bento-grid',
    directive:
      'Use a bento-style card grid with deliberately varied tile spans (one hero tile spanning 2+ cells); avoid uniform 3-column card rows.',
    affinity: ['landing_page', 'saas_dashboard', 'portfolio', 'ecommerce'],
  },
  {
    id: 'sidebar-console',
    directive:
      'Use a persistent sidebar navigation with a dense content canvas; the sidebar is the brand anchor, not decoration.',
    affinity: ['saas_dashboard', 'internal_tool', 'booking_app'],
  },
  {
    id: 'editorial',
    directive:
      'Use an editorial/magazine layout: asymmetric text blocks, strong pull quotes, generous margins, deliberate horizontal rhythm.',
    affinity: ['content_platform', 'portfolio', 'landing_page'],
  },
  {
    id: 'split-screen',
    directive: 'Use a two-pane split layout (context list + detail work area) as the primary structure.',
    affinity: ['internal_tool', 'booking_app', 'ecommerce'],
  },
  {
    id: 'hero-story',
    directive:
      'Use a full-bleed opening statement followed by alternating story sections (visual left/right swapped), not stacked identical cards.',
    affinity: ['landing_page', 'portfolio'],
  },
  {
    id: 'card-stream',
    directive: 'Use a rich vertical card stream with media-forward cards, varying heights and inline actions.',
    affinity: ['ecommerce', 'content_platform'],
  },
  {
    id: 'dashboard-matrix',
    directive: 'Use a KPI strip over a chart/table matrix; every panel earns its position with live numbers.',
    affinity: ['saas_dashboard', 'internal_tool'],
  },
  {
    id: 'centered-canvas',
    directive:
      'Use a single centered column with oversized type, generous whitespace and step-by-step vertical rhythm.',
    affinity: ['booking_app', 'landing_page', 'general'],
  },
];

const TYPOGRAPHY_OPTIONS: Option<void>[] = [
  {
    id: 'geometric-bold',
    directive:
      'Headings: heavy geometric sans (font-weight 800, tight letter-spacing). Body: regular weight of the same family. Max ratio between heading and body sizes must stay dramatic (>= 2.2x for hero).',
    affinity: ['saas_dashboard', 'internal_tool', 'ecommerce'],
  },
  {
    id: 'contrast-serif',
    directive:
      'Headings: elegant high-contrast serif or light display face. Body: humanist sans. This pairing gives an editorial premium feel.',
    affinity: ['portfolio', 'landing_page', 'content_platform'],
  },
  {
    id: 'mono-accent',
    directive:
      'Use a monospaced accent face for labels, numbers and metadata (uppercase, tracked out) against a calm sans body.',
    affinity: ['saas_dashboard', 'internal_tool', 'booking_app'],
  },
  {
    id: 'oversized',
    directive:
      'Use oversized display headlines (clamp from 2.5rem to 4.5rem) with compact 14-15px body copy; hierarchy comes from scale, not weight.',
    affinity: ['landing_page', 'portfolio', 'general'],
  },
  {
    id: 'refined-scale',
    directive: 'Use a classic 1.25 modular scale, medium-weight headings, 1.7 line-height; quiet and professional.',
    affinity: ['content_platform', 'ecommerce', 'general'],
  },
  {
    id: 'rounded-friendly',
    directive:
      'Use a rounded, friendly display face for headings with generous x-height; pairing signal for consumer products.',
    affinity: ['booking_app', 'ecommerce', 'content_platform'],
  },
];

const PALETTE_OPTIONS: DesignPalette[] = [
  {
    name: 'midnight-emerald',
    mood: 'trustworthy fintech',
    colors: {
      background: '#0b1220',
      surface: '#131c2e',
      primary: '#10b981',
      accent: '#34d399',
      text: '#e6edf7',
      muted: '#8ba0b9',
    },
  },
  {
    name: 'warm-terracotta',
    mood: 'earthy editorial',
    colors: {
      background: '#faf6f1',
      surface: '#ffffff',
      primary: '#c2410c',
      accent: '#f59e0b',
      text: '#2b1d16',
      muted: '#8a7466',
    },
  },
  {
    name: 'arctic-indigo',
    mood: 'clean B2B tech',
    colors: {
      background: '#f8fafc',
      surface: '#ffffff',
      primary: '#4f46e5',
      accent: '#0891b2',
      text: '#0f172a',
      muted: '#64748b',
    },
  },
  {
    name: 'noir-gold',
    mood: 'premium luxury',
    colors: {
      background: '#0c0a09',
      surface: '#1c1917',
      primary: '#d4a24c',
      accent: '#fbbf24',
      text: '#f5f0e8',
      muted: '#a8a29e',
    },
  },
  {
    name: 'forest-sage',
    mood: 'natural wellness',
    colors: {
      background: '#f4f7f4',
      surface: '#ffffff',
      primary: '#166534',
      accent: '#65a30d',
      text: '#14211a',
      muted: '#5f7166',
    },
  },
  {
    name: 'berry-cream',
    mood: 'playful consumer',
    colors: {
      background: '#fff8f5',
      surface: '#ffffff',
      primary: '#be185d',
      accent: '#7c3aed',
      text: '#2d0f24',
      muted: '#8a6a78',
    },
  },
  {
    name: 'slate-citrus',
    mood: 'energetic pro tool',
    colors: {
      background: '#101418',
      surface: '#1a2027',
      primary: '#f97316',
      accent: '#facc15',
      text: '#eef2f6',
      muted: '#94a3b8',
    },
  },
  {
    name: 'ocean-deep',
    mood: 'data and depth',
    colors: {
      background: '#04212e',
      surface: '#0a3446',
      primary: '#38bdf8',
      accent: '#2dd4bf',
      text: '#e0f2fe',
      muted: '#7ba7bd',
    },
  },
  {
    name: 'paper-mono',
    mood: 'minimal monochrome',
    colors: {
      background: '#fafafa',
      surface: '#ffffff',
      primary: '#18181b',
      accent: '#52525b',
      text: '#111113',
      muted: '#71717a',
    },
  },
  {
    name: 'desert-rose',
    mood: 'bold consumer',
    colors: {
      background: '#fdf5f3',
      surface: '#ffffff',
      primary: '#9f1239',
      accent: '#e11d48',
      text: '#3f1420',
      muted: '#9c6b74',
    },
  },
];

const PALETTE_AFFINITY: Record<string, string[]> = {
  saas_dashboard: ['midnight-emerald', 'arctic-indigo', 'ocean-deep', 'slate-citrus'],
  ecommerce: ['warm-terracotta', 'berry-cream', 'desert-rose', 'arctic-indigo'],
  landing_page: ['noir-gold', 'arctic-indigo', 'slate-citrus', 'berry-cream'],
  portfolio: ['paper-mono', 'editorial-none', 'noir-gold', 'forest-sage'],
  internal_tool: ['slate-citrus', 'midnight-emerald', 'paper-mono', 'ocean-deep'],
  booking_app: ['forest-sage', 'warm-terracotta', 'berry-cream', 'ocean-deep'],
  content_platform: ['paper-mono', 'warm-terracotta', 'editorial-none', 'noir-gold'],
  general: ['arctic-indigo', 'midnight-emerald', 'paper-mono', 'forest-sage'],
};

const BACKGROUND_OPTIONS: Option<void>[] = [
  {
    id: 'layered-depth',
    directive:
      'Flat layered depth: background vs surface contrast carries hierarchy; no gradients beyond one subtle hero wash.',
    affinity: ['saas_dashboard', 'internal_tool'],
  },
  {
    id: 'single-hue-wash',
    directive:
      'One very subtle hue-tinted gradient (max 8% opacity) behind the hero/primary area only; the rest stays clean.',
    affinity: ['landing_page', 'portfolio', 'booking_app'],
  },
  {
    id: 'solid-blocks',
    directive: 'Solid confident color blocks to separate sections (primary or surface color at full strength).',
    affinity: ['ecommerce', 'landing_page', 'content_platform'],
  },
  {
    id: 'texture-quiet',
    directive: 'Quiet texture: hairline grid or dot pattern at <= 4% opacity on large empty areas only.',
    affinity: ['general', 'internal_tool', 'saas_dashboard'],
  },
];

const MOTION_OPTIONS: Option<void>[] = [
  {
    id: 'restrained',
    directive:
      'Restrained motion: 150-200ms ease transitions on state changes only; no decorative entrance animations.',
    affinity: ['internal_tool', 'saas_dashboard'],
  },
  {
    id: 'soft-spring',
    directive:
      'Soft spring entrances: fade+rise with <= 40ms stagger on lists/cards, layoutId for tab indicators (framer-motion is installed).',
    affinity: ['landing_page', 'portfolio', 'booking_app', 'ecommerce', 'content_platform', 'general'],
  },
  {
    id: 'micro-interact',
    directive:
      'Micro-interactions priority: hover lift on cards, active scale on buttons, animated number transitions on metrics.',
    affinity: ['ecommerce', 'saas_dashboard', 'landing_page'],
  },
];

const DENSITIES: Array<{ value: 'compact' | 'balanced' | 'airy'; affinity: ProjectDomain[] }> = [
  { value: 'compact', affinity: ['internal_tool', 'saas_dashboard'] },
  { value: 'balanced', affinity: ['ecommerce', 'content_platform', 'general', 'booking_app'] },
  { value: 'airy', affinity: ['landing_page', 'portfolio'] },
];

const SHAPE_BY_INDEX: Array<{ cornerRadius: 'sharp' | 'soft' | 'round'; elevation: string }> = [
  {
    cornerRadius: 'soft',
    elevation: 'elevation through 1px borders + soft shadows (shadow-sm/md), never heavy drop shadows',
  },
  {
    cornerRadius: 'round',
    elevation: 'generous rounding (rounded-2xl cards) with color-block depth instead of shadows',
  },
  {
    cornerRadius: 'sharp',
    elevation: 'sharp corners with strong 2px borders and offset "printed" shadows for a crafted look',
  },
];

/* ------------------------------------------------------------------ */
/*  Deterministic selection                                            */
/* ------------------------------------------------------------------ */

/** FNV-1a 32-bit hash — small, fast, stable across engines. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;

  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}

function normalizedPrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .replace(/[\u200c\u200f\u200e]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
}

function pick<T>(salt: string, seed: number, items: T[], affinity?: T[]): T {
  /*
   * Affinity-first selection: hash the salt into the affinity list first so
   * same-domain projects still diversify, but weakly; a secondary roll lets
   * unexpected-but-valid combinations appear occasionally.
   */
  const pool = affinity && affinity.length > 0 && seed % 5 !== 4 ? affinity : items;
  const index = fnv1a(salt + ':' + seed) % pool.length;

  return pool[index];
}

export interface GenerateDesignDirectionInput {
  prompt: string;
  domain?: ProjectDomain;

  /** Extra entropy so two identical prompts in different projects can differ. */
  seed?: string;

  /** Hex colors the user already chose (discovery swatches / design scheme). */
  userPaletteHexes?: string[];
}

export function generateDesignDirection(input: GenerateDesignDirectionInput): DesignDirection {
  const domain = input.domain ?? detectProjectDomain(input.prompt);
  const seed = fnv1a(normalizedPrompt(input.prompt) + '|' + domain + '|' + (input.seed ?? ''));

  const layoutId = pick(
    'layout',
    seed,
    LAYOUT_OPTIONS.map((l) => l.id),
    LAYOUT_OPTIONS.filter((l) => l.affinity.includes(domain)).map((l) => l.id),
  );

  const layoutOption = LAYOUT_OPTIONS.find((l) => l.id === layoutId) ?? LAYOUT_OPTIONS[0];

  const typographyId = pick(
    'type',
    seed + 11,
    TYPOGRAPHY_OPTIONS.map((t) => t.id),
    TYPOGRAPHY_OPTIONS.filter((t) => t.affinity.includes(domain)).map((t) => t.id),
  );

  const typographyOption = TYPOGRAPHY_OPTIONS.find((t) => t.id === typographyId) ?? TYPOGRAPHY_OPTIONS[0];

  const paletteNames = PALETTE_OPTIONS.map((p) => p.name);

  const preferredPalettes = (PALETTE_AFFINITY[domain] ?? PALETTE_AFFINITY.general).filter((n) =>
    paletteNames.includes(n),
  );
  const palette = pick(
    'palette',
    seed + 23,
    PALETTE_OPTIONS,
    PALETTE_OPTIONS.filter((p) => preferredPalettes.includes(p.name)),
  );

  const backgroundId = pick(
    'bg',
    seed + 37,
    BACKGROUND_OPTIONS.map((b) => b.id),
    BACKGROUND_OPTIONS.filter((b) => b.affinity.includes(domain)).map((b) => b.id),
  );

  const backgroundOption = BACKGROUND_OPTIONS.find((b) => b.id === backgroundId) ?? BACKGROUND_OPTIONS[0];

  const motionId = pick(
    'motion',
    seed + 53,
    MOTION_OPTIONS.map((m) => m.id),
    MOTION_OPTIONS.filter((m) => m.affinity.includes(domain)).map((m) => m.id),
  );

  const motionOption = MOTION_OPTIONS.find((m) => m.id === motionId) ?? MOTION_OPTIONS[0];

  const density = pick(
    'density',
    seed + 71,
    DENSITIES,
    DENSITIES.filter((d) => d.affinity.includes(domain)),
  );

  const shape = SHAPE_BY_INDEX[fnv1a('shape:' + seed) % SHAPE_BY_INDEX.length];

  const userHexes = (input.userPaletteHexes ?? []).filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c)).slice(0, 3);
  const paletteColors = { ...palette.colors };

  if (userHexes.length > 0) {
    /*
     * The user's explicit visual answers always win: map the chosen swatches
     * onto primary/accent and keep the generated neutrals around them.
     */
    paletteColors.primary = userHexes[0];
    paletteColors.accent = userHexes[1] ?? userHexes[0];
  }

  return {
    version: 1,
    domain,
    layout: { id: layoutOption.id, directive: layoutOption.directive },
    typography: { id: typographyOption.id, directive: typographyOption.directive },
    palette: { ...palette, colors: paletteColors },
    shape,
    background: { id: backgroundOption.id, directive: backgroundOption.directive },
    motion: { id: motionOption.id, directive: motionOption.directive },
    density: density.value,
    createdAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/*  Prompt rendering                                                   */
/* ------------------------------------------------------------------ */

/**
 * Convert a palette hex into the `H S% L%` triple form the seeded Tailwind
 * config expects (`hsl(var(--primary))`). Writing a hex straight into a
 * variable produces an invalid color and silently drops the whole theme, so the
 * block has to hand the model the exact form the token layer requires.
 */
export function hexToHslTriple(hex: string): string | undefined {
  const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());

  if (!match) {
    return undefined;
  }

  const digits = match[1];

  const expanded =
    digits.length === 3
      ? digits
          .split('')
          .map((c) => c + c)
          .join('')
      : digits;

  const r = parseInt(expanded.slice(0, 2), 16) / 255;
  const g = parseInt(expanded.slice(2, 4), 16) / 255;
  const b = parseInt(expanded.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);

    if (max === r) {
      h = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
    } else if (max === g) {
      h = ((b - r) / delta + 2) * 60;
    } else {
      h = ((r - g) / delta + 4) * 60;
    }
  }

  const round = (value: number, places = 1) => Number(value.toFixed(places));

  return `${round(h)} ${round(s * 100)}% ${round(l * 100)}%`;
}

/** The role each palette color plays inside the seeded token layer. */
const TOKEN_ROLE_MAP: Array<[key: keyof DesignPalette['colors'], variable: string]> = [
  ['background', '--background'],
  ['surface', '--card'],
  ['primary', '--primary'],
  ['accent', '--accent'],
  ['text', '--foreground'],
  ['muted', '--muted-foreground'],
];

/**
 * Prompt budget for the whole injected identity block.
 *
 * The block carries the locked identity *and* the domain blueprint, and it is
 * sent on every build turn of every engine, so its size is a real cost. The
 * blueprint has its own ceiling (`DOMAIN_BLUEPRINT_MAX_CHARS`), which is what
 * keeps this total reachable; the suites assert both bounds instead of trusting
 * a magic number in one test.
 */
export const DESIGN_DIRECTION_BLOCK_MAX_CHARS = 6_000;

export function renderDesignDirectionBlock(direction: DesignDirection): string {
  const meta = DOMAIN_META[direction.domain];
  const c = direction.palette.colors;

  const tokenLines = TOKEN_ROLE_MAP.map(([key, variable]) => {
    const triple = hexToHslTriple(c[key]);

    return triple ? `${variable}: ${triple};` : null;
  }).filter((line): line is string => Boolean(line));

  return [
    '<design_direction locked="true">',
    'MANDATORY VISUAL IDENTITY for this project — generated by CodeArt. Follow it exactly; do NOT dilute it or fall back to generic defaults (system-blue/violet, plain white cards, stock dashboard chrome).',
    `Domain: ${meta.labelEn}.`,
    renderDomainBlueprint(direction.domain),
    `Layout: [${direction.layout.id}] ${direction.layout.directive}`,
    `Typography: [${direction.typography.id}] ${direction.typography.directive}`,
    `Palette (${direction.palette.name} — ${direction.palette.mood}): background ${c.background}, surface ${c.surface}, primary ${c.primary}, accent ${c.accent}, text ${c.text}, muted ${c.muted}.`,
    `Token layer: in the global stylesheet's :root (and .dark) replace the scaffold values with exactly these, using the H S% L% triple form because the seeded tailwind.config wraps every color in hsl(var(--…)) — writing a hex into a variable breaks the entire theme:\n    ${tokenLines.join('\n    ')}`,
    'Then consume the tokens everywhere through the semantic Tailwind classes (bg-background, text-foreground, border-border, bg-primary…). Hard-coded colors outside the token layer are discouraged: CodeArt runs an automated design-adherence gate after this turn that flags deviations, and an untouched scaffold palette is corrected automatically.',
    `Shape & depth: corners ${direction.shape.cornerRadius}; ${direction.shape.elevation}.`,
    `Background treatment: [${direction.background.id}] ${direction.background.directive}`,
    `Motion: [${direction.motion.id}] ${direction.motion.directive}`,
    `Spacing density: ${direction.density}.`,
    'RULES:',
    '- This identity is LOCKED for the project: every new screen, component and follow-up turn must keep using it.',
    '- If the user explicitly requests a different visual direction, the user wins for the parts they named; everything else stays locked.',
    '- The identity must read as designed for THIS domain — if a dimension conflicts with an explicit user decision, resolve in the user\u2019s favor and adapt only that dimension.',
    '- The blueprint above describes structure and behavior, not content: derive entities, copy and data from the user request and never seed invented sample records the user did not ask for.',
    '</design_direction>',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/*  Project-level lock (localStorage)                                  */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = 'codeart.designDirection.v1';

interface StoredDirection {
  direction: DesignDirection;
  sourcePromptLength: number;
}

function readStore(): Record<string, StoredDirection> {
  if (typeof localStorage === 'undefined') {
    return {};
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as Record<string, StoredDirection>;

    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store: Record<string, StoredDirection>): void {
  if (typeof localStorage === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* Private mode / quota: design direction degrades to per-turn generation. */
  }
}

export interface ResolveDesignDirectionInput {
  projectKey: string;
  prompt: string;
  userPaletteHexes?: string[];
}

/**
 * Resolve the design direction for a project: first build generates and locks
 * it, later turns reuse the locked identity. A direction created from a very
 * short prompt is upgraded once when a detailed prompt arrives (the first
 * generation had little information to work with).
 */
export function resolveDesignDirectionForProject(input: ResolveDesignDirectionInput): DesignDirection {
  const store = readStore();
  const entry = store[input.projectKey];
  const promptLength = input.prompt.trim().length;

  if (entry && entry.direction?.version === 1) {
    const weakSource = entry.sourcePromptLength < 60 && promptLength >= 60;

    if (!weakSource) {
      return entry.direction;
    }
  }

  const direction = generateDesignDirection({
    prompt: input.prompt,
    seed: input.projectKey,
    userPaletteHexes: input.userPaletteHexes,
  });

  store[input.projectKey] = { direction, sourcePromptLength: promptLength };
  writeStore(store);

  return direction;
}

/** Forget the locked identity for a project (used by explicit user reset). */
export function resetDesignDirection(projectKey: string): void {
  const store = readStore();

  delete store[projectKey];
  writeStore(store);
}

/**
 * Move a locked identity to a new project key.
 *
 * A brand-new chat has no id yet, so its identity is first stored under the
 * isolated workspace key; as soon as the chat is persisted it gains a real id.
 * Without this hand-over, every project would re-roll its identity at that
 * moment — or, worse, share the `default` key with every other unsaved project.
 */
export function migrateDesignDirection(fromKey: string, toKey: string): void {
  if (!fromKey || !toKey || fromKey === toKey) {
    return;
  }

  const store = readStore();
  const entry = store[fromKey];

  if (!entry || store[toKey]) {
    return;
  }

  store[toKey] = entry;
  delete store[fromKey];
  writeStore(store);
}

/**
 * Read the locked identity without ever generating a new one. Used by
 * synthetic turns (auto-heal, fix-error) so they keep the project's visual
 * direction even after a page reload, while never locking an identity from
 * stack-trace or error-text prompts.
 */
export function peekDesignDirection(projectKey: string): DesignDirection | undefined {
  const entry = readStore()[projectKey];

  return entry && entry.direction?.version === 1 ? entry.direction : undefined;
}

/**
 * Extract hex swatches the user clicked during discovery (answers embedded in
 * the enriched prompt) so explicit design choices override the generated ones.
 */
export function extractUserPaletteHexes(prompt: string): string[] {
  const hexes = prompt.match(/#[0-9a-fA-F]{6}\b/g);

  return hexes ? Array.from(new Set(hexes.map((h) => h.toLowerCase()))).slice(0, 3) : [];
}
