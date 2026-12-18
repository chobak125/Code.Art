import type { DesignDirection } from '~/lib/orchestrator/design-direction';

export type StaticAuditCode =
  | 'ts-suppression'
  | 'unwired-control'
  | 'placeholder-text'
  | 'monolithic-app'
  | 'off-token-color'
  | 'inline-style-override'
  | 'reimplemented-ui-primitive'
  | 'identity-not-applied';

export interface StaticAuditIssue {
  code: StaticAuditCode;
  severity: 'error' | 'warning';
  filePath: string;
  line?: number;
  message: string;
}

export interface StaticAuditResult {
  passed: boolean;
  issues: StaticAuditIssue[];
}

/**
 * Context that turns the generic quality gate into a **design adherence** gate.
 *
 * `direction` is the identity CodeArt locked for the project and injected into
 * every build prompt. Without enforcement the model is free to drift back to
 * raw hex values, one-off inline styles and re-implemented primitives. Those
 * component-level stylistic drifts are reported as **warnings** so the build
 * still completes in a single pass (fast, Lovable-like) instead of triggering a
 * full silent rewrite of every screen. Only a token layer that never received
 * the locked palette (`identity-not-applied`) stays a blocking error, because it
 * is a cheap single-file fix that otherwise leaves the generic scaffold look.
 */
export interface DesignAdherenceContext {
  /** The locked project identity whose token layer must be obeyed. */
  direction: DesignDirection;

  /**
   * Paths written during the current turn. Design rules run only on these files
   * so an already-shipped project is never retroactively rewritten by a small
   * edit. `undefined` means "every app source file is in scope".
   */
  scopePaths?: string[];
}

const BANNED_PLACEHOLDER_PATTERNS: RegExp[] = [
  /در نسخه بعدی فعال می[\u200c\s]?شود/,
  /در نسخه بعدی اضافه می[\u200c\s]?شود/,
  /به[\u200c\s]?زودی فعال می[\u200c\s]?شود/,
  /\bcoming soon\b/i,
  /\bnot implemented yet\b/i,
  /TODO:\s*implement/i,
];

const TS_SUPPRESSION_REGEX = /\/\/\s*@ts-(?:nocheck|ignore|expect-error)\b/;

/** shadcn-style primitives are library-owned code and are exempt from design rules. */
const UI_PRIMITIVE_DIR = 'src/components/ui/';

/**
 * The token layer itself: the CSS custom-property block of the global
 * stylesheet, plus an optional JS theme module. Defining palette values here is
 * the *required* pattern, not a violation.
 */
const TOKEN_LAYER_FILES = new Set(['src/index.css', 'src/app.css', 'src/globals.css', 'src/styles/globals.css']);
const TOKEN_LAYER_JS = /^src\/(?:lib\/theme\.ts(?:x)?|theme\/.+|styles\/.+)$/;

/** Everything above this size is skipped by the design scanner (never a real source file). */
const MAX_SCANNED_FILE_CHARS = 400_000;

/**
 * Documented opt-out for a genuinely necessary literal, e.g. a chart series
 * palette that must be read from JS. The marker has to carry a reason so it
 * cannot silently become dead code.
 */
const DESIGN_EXCEPTION_MARKER = /(?:\/\/|\/\*|\*)\s*codeart-keep-color:\s*\S.*?(?:\*\/)?$/;

const NAMED_CSS_COLORS =
  '(?:aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen)';

/** Color literals that bypass the token layer. Every pattern is global and reset before use. */
const OFF_TOKEN_COLOR_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /["'`]#[0-9a-fA-F]{3,8}["'`]/g, label: 'hard-coded hex color literal' },
  {
    pattern:
      /(?:bg|text|border|from|via|to|fill|stroke|ring|shadow|outline|divide|decoration|accent|caret)-\[(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\()[^\]]*\]/g,
    label: 'Tailwind arbitrary color value',
  },
  { pattern: /\brgba?\(\s*(?:#[0-9a-fA-F]{3,8}|\d)/g, label: 'hard-coded rgb()/rgba() color' },
  { pattern: /\bhsla?\(\s*\d/g, label: 'hard-coded hsl()/hsla() color' },
  {
    pattern: new RegExp(
      `(?:color|background(?:-color)?|border(?:-color)?|outline-color|fill|stroke|text-decoration-color|caret-color|accent-color|box-shadow)\\s*[:=]\\s*["']${NAMED_CSS_COLORS}["']`,
      'gi',
    ),
    label: 'named CSS color',
  },
];

/** Design properties that must come from tokens/utility classes, never a static inline literal. */
const INLINE_STYLE_PROPS =
  '(?:color|background|backgroundColor|border|borderColor|borderRadius|boxShadow|padding|paddingTop|paddingRight|paddingBottom|paddingLeft|margin|marginTop|marginRight|marginBottom|marginLeft|fontSize|fontFamily|fontWeight|lineHeight|letterSpacing|gap|rowGap|columnGap)';
const INLINE_STYLE_LITERAL = new RegExp(
  `\\b${INLINE_STYLE_PROPS}\\s*:\\s*(?:["'][^"']*["']|-?\\d+(?:\\.\\d+)?(?:px|rem|em|%)?|\\d+)`,
  'i',
);

/** Native tags that must be consumed through the project's own primitives. */
const PRIMITIVE_TAG_MAP: Record<string, string> = {
  button: 'button',
  input: 'input',
  textarea: 'textarea',
  select: 'select',
  table: 'table',
  dialog: 'dialog',
};

/**
 * Native `<input>` types that stay native on purpose: the design system has no
 * counterpart for them, and they are never a design decision. The exemption is
 * scoped to `input` so a raw `<button type="submit">` still has to go through
 * the shipped primitive, which accepts the same attribute.
 */
const NATIVE_INPUT_TYPE_EXEMPTIONS = /type\s*=\s*["'](?:hidden|file|reset|submit|color|range|checkbox|radio)["']/;

/**
 * Stock CodeArt scaffold values. If the token layer still carries them, the
 * locked identity was never applied and the project renders the generic
 * shadcn-blue look no matter how clean the components are.
 */
const STOCK_TOKEN_SIGNATURES: Array<{ variable: string; pattern: RegExp }> = [
  { variable: '--primary', pattern: /--primary\s*:\s*221\.2\s+83\.2%/ },
  { variable: '--background', pattern: /--background\s*:\s*210\s+40%\s+98%/ },
];

function buildLineIndex(content: string): number[] {
  const offsets = [0];

  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) {
      offsets.push(i + 1);
    }
  }

  return offsets;
}

function lineForIndex(offsets: number[], index: number): number {
  let low = 0;
  let high = offsets.length - 1;

  while (low < high) {
    const mid = (low + high + 1) >> 1;

    if (offsets[mid] <= index) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  return low + 1;
}

function sliceLine(content: string, offsets: number[], line: number): string {
  const start = offsets[line - 1] ?? 0;
  const end = line < offsets.length ? offsets[line] - 1 : content.length;

  return content.slice(start, end);
}

/** A documented opt-out must sit on the offending line or the line right above it. */
function hasDesignException(content: string, offsets: number[], line: number): boolean {
  for (const candidate of [line, line - 1]) {
    if (candidate < 1) {
      continue;
    }

    if (DESIGN_EXCEPTION_MARKER.test(sliceLine(content, offsets, candidate))) {
      return true;
    }
  }

  return false;
}

function isTokenLayer(path: string): boolean {
  return TOKEN_LAYER_FILES.has(path) || TOKEN_LAYER_JS.test(path);
}

/** Name of the CSS token block the offending value should have used. */
function tokenHint(path: string): string {
  return path.endsWith('.css')
    ? 'reference a CSS custom property (var(--…)) instead of a literal value'
    : 'use a semantic Tailwind token class (bg-background / text-primary / border-border) or var(--…)';
}

/** Primitive component names that actually exist in this workspace. */
export function collectUiPrimitiveNames(files: Iterable<string>): Set<string> {
  const names = new Set<string>();

  for (const rawPath of files) {
    const path = rawPath.replace(/^\/home\/project\//, '').replace(/\\/g, '/');
    const match = /^src\/components\/ui\/([a-z0-9-]+)\.(?:tsx|jsx)$/.exec(path);

    if (match) {
      names.add(match[1]);
    }
  }

  return names;
}

/**
 * Scans generated React/TypeScript source files for CodeArt quality gate violations:
 * - `@ts-nocheck` / `@ts-ignore`
 * - Unwired `<button>` / `<Switch>` interactive controls
 * - Placeholder/coming-soon toast strings
 * - Monolithic `App.tsx` dumps without modular child components
 * - Hard-coded colors outside the locked token layer (`off-token-color`)
 * - One-off inline styles bypassing the design system (`inline-style-override`)
 * - Native controls re-implemented while a primitive exists (`reimplemented-ui-primitive`)
 */
export function runStaticCodeAudit(
  files: Record<string, string>,
  adherence?: DesignAdherenceContext,
): StaticAuditResult {
  const issues: StaticAuditIssue[] = [];

  const normalizedEntries = Object.entries(files).map(
    ([rawPath, content]) => [rawPath.replace(/^\/home\/project\//, '').replace(/\\/g, '/'), content] as const,
  );

  const isDesignScoped = (path: string): boolean => {
    if (!adherence || adherence.scopePaths === undefined) {
      return true;
    }

    return adherence.scopePaths.some((raw) => raw.replace(/^\/home\/project\//, '').replace(/\\/g, '/') === path);
  };

  const designSourceFiles = normalizedEntries.filter(
    ([path]) =>
      /^src\/.+\.(?:tsx|jsx|ts|js|css)$/.test(path) &&
      !path.startsWith(UI_PRIMITIVE_DIR) &&
      !path.endsWith('.spec.ts') &&
      !path.endsWith('.spec.tsx') &&
      !path.endsWith('.test.ts') &&
      !path.endsWith('.test.tsx') &&
      !isTokenLayer(path) &&
      isDesignScoped(path),
  );

  const primitiveNames = adherence ? collectUiPrimitiveNames(normalizedEntries.map(([path]) => path)) : undefined;

  const sourceFiles = normalizedEntries.filter(
    ([path]) =>
      /^src\/.+\.(?:ts|tsx|js|jsx)$/.test(path) &&
      !path.startsWith(UI_PRIMITIVE_DIR) &&
      !path.endsWith('.spec.ts') &&
      !path.endsWith('.spec.tsx') &&
      !path.endsWith('.test.ts') &&
      !path.endsWith('.test.tsx'),
  );

  const customComponentFiles = sourceFiles.filter(
    ([path]) => path.startsWith('src/components/') && !path.endsWith('theme-provider.tsx'),
  );

  for (const [filePath, content] of sourceFiles) {
    // 1. TypeScript suppression check
    const tsMatch = TS_SUPPRESSION_REGEX.exec(content);

    if (tsMatch) {
      const offsets = buildLineIndex(content);
      issues.push({
        code: 'ts-suppression',
        severity: 'error',
        filePath,
        line: lineForIndex(offsets, tsMatch.index),
        message: `Forbidden TypeScript suppression (${tsMatch[0].trim()}) found in ${filePath}. Fix the underlying types instead.`,
      });
    }

    // 2. Placeholder / fake feature strings
    for (const pattern of BANNED_PLACEHOLDER_PATTERNS) {
      const match = pattern.exec(content);

      if (match) {
        const offsets = buildLineIndex(content);
        issues.push({
          code: 'placeholder-text',
          severity: 'error',
          filePath,
          line: lineForIndex(offsets, match.index),
          message: `Placeholder message "${match[0]}" found in ${filePath}. Implement the real feature instead of showing a fake notice.`,
        });
      }
    }

    // 3. Unwired <button ...> or <Switch ...> tags in JSX/TSX
    if (filePath.endsWith('.tsx') || filePath.endsWith('.jsx')) {
      const buttonTagRegex = /<(button|Switch)\b([^>]*)>/g;

      let match: RegExpExecArray | null;

      while ((match = buttonTagRegex.exec(content)) !== null) {
        const tag = match[1];
        const attrs = match[2] ?? '';

        const hasHandler =
          /\bonClick\s*=/.test(attrs) ||
          /\bonCheckedChange\s*=/.test(attrs) ||
          /\bonChange\s*=/.test(attrs) ||
          /\btype\s*=\s*["']submit["']/.test(attrs) ||
          /\bdisabled\b/.test(attrs) ||
          /\basChild\b/.test(attrs) ||
          /\{\.\.\./.test(attrs);

        if (!hasHandler) {
          const offsets = buildLineIndex(content);
          issues.push({
            code: 'unwired-control',
            severity: 'error',
            filePath,
            line: lineForIndex(offsets, match.index),
            message: `Unwired <${tag}> control in ${filePath} (line ${lineForIndex(offsets, match.index)}) has no click/change handler or submit action.`,
          });
        }
      }
    }

    // 4. Monolithic App.tsx check
    if (filePath === 'src/App.tsx') {
      const lineCount = content.split(/\r?\n/).length;

      if (lineCount > 250 && customComponentFiles.length === 0) {
        issues.push({
          code: 'monolithic-app',
          severity: 'warning',
          filePath,
          message: `src/App.tsx has ${lineCount} lines with no modular components under src/components/. Split into clean domain components.`,
        });
      }
    }
  }

  if (adherence) {
    // 8. identity-not-applied: the locked palette never reached the token layer.
    const tokenFiles = normalizedEntries.filter(
      ([path]) => path.endsWith('.css') && TOKEN_LAYER_FILES.has(path) && isDesignScoped(path),
    );

    for (const [tokenFilePath, tokenContent] of tokenFiles) {
      const stock = STOCK_TOKEN_SIGNATURES.map((entry) => ({
        ...entry,
        match: entry.pattern.exec(tokenContent),
      })).filter((entry) => entry.match !== null);

      if (stock.length > 0) {
        const first = stock[0];
        issues.push({
          code: 'identity-not-applied',
          severity: 'error',
          filePath: tokenFilePath,
          line: lineForIndex(buildLineIndex(tokenContent), first.match?.index ?? 0),
          message: `${tokenFilePath} still ships the scaffold values ${stock
            .map((entry) => entry.variable)
            .join(
              ', ',
            )}. The locked identity "${adherence.direction.palette.name}" (${adherence.direction.palette.mood}) must be written into :root/.dark as H S% L% triples and every screen must consume it.`,
        });
      }
    }

    for (const [filePath, content] of designSourceFiles) {
      if (content.length > MAX_SCANNED_FILE_CHARS) {
        continue;
      }

      const offsets = buildLineIndex(content);
      const seenLines = new Set<number>();

      // 5. off-token-color: any color literal outside the token layer.
      for (const { pattern, label } of OFF_TOKEN_COLOR_PATTERNS) {
        pattern.lastIndex = 0;

        let match: RegExpExecArray | null;

        while ((match = pattern.exec(content)) !== null) {
          const line = lineForIndex(offsets, match.index);

          if (seenLines.has(line) || hasDesignException(content, offsets, line)) {
            continue;
          }

          seenLines.add(line);
          issues.push({
            code: 'off-token-color',
            severity: 'warning',
            filePath,
            line,
            message: `${label} "${match[0].slice(0, 48)}" at ${filePath}:${line} bypasses the locked design tokens. The palette is defined once in src/index.css; ${tokenHint(filePath)}. The project identity is "${adherence.direction.palette.name}" — move the value into the token layer or drop it.`,
          });
        }
      }

      // 6. inline-style-override: static design values written inline instead of as tokens.
      if (filePath.endsWith('.tsx') || filePath.endsWith('.jsx')) {
        const styleBlockRegex = /style=\{\{([\s\S]*?)\}\}/g;

        let blockMatch: RegExpExecArray | null;

        while ((blockMatch = styleBlockRegex.exec(content)) !== null) {
          const line = lineForIndex(offsets, blockMatch.index);

          if (seenLines.has(line) || hasDesignException(content, offsets, line)) {
            continue;
          }

          const literal = INLINE_STYLE_LITERAL.exec(blockMatch[1] ?? '');

          if (literal) {
            seenLines.add(line);
            issues.push({
              code: 'inline-style-override',
              severity: 'warning',
              filePath,
              line,
              message: `Inline style override ${literal[0].slice(0, 48)} at ${filePath}:${line} hard-codes a design decision outside the system. Use a Tailwind token utility (or the design tokens) so the locked identity keeps control.`,
            });
          }
        }
      }

      // 7. reimplemented-ui-primitive: native control while the project already ships a primitive.
      if (primitiveNames && primitiveNames.size > 0 && !filePath.endsWith('.ts') && !filePath.endsWith('.js')) {
        const tagRegex = /<([a-z][a-z0-9-]*)\b([^>]*)>/g;

        let tagMatch: RegExpExecArray | null;

        while ((tagMatch = tagRegex.exec(content)) !== null) {
          const tag = tagMatch[1];
          const attrs = tagMatch[2] ?? '';
          const primitive = PRIMITIVE_TAG_MAP[tag];

          if (!primitive || !primitiveNames.has(primitive)) {
            continue;
          }

          if (tag === 'input' && NATIVE_INPUT_TYPE_EXEMPTIONS.test(attrs)) {
            continue;
          }

          const line = lineForIndex(offsets, tagMatch.index);

          if (seenLines.has(line) || hasDesignException(content, offsets, line)) {
            continue;
          }

          seenLines.add(line);
          issues.push({
            code: 'reimplemented-ui-primitive',
            severity: 'warning',
            filePath,
            line,
            message: `Native <${tag}> at ${filePath}:${line} re-implements the design-system primitive <${primitive
              .split('-')
              .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
              .join(
                '',
              )} /> from @/components/ui/${primitive}. Import and use the primitive so tokens, focus states and variants stay consistent.`,
          });
        }
      }
    }
  }

  const hasErrors = issues.some((issue) => issue.severity === 'error');

  return {
    passed: !hasErrors,
    issues,
  };
}

export function formatStaticAuditForAutoHeal(result: StaticAuditResult): string {
  /*
   * Only blocking findings reach the repair turn. Component-level design
   * adherence is advisory (warning) and is deliberately excluded so a heal
   * round never rewrites every screen for stylistic purism.
   */
  const blocking = result.issues.filter((issue) => issue.severity === 'error');

  if (blocking.length === 0) {
    return '';
  }

  const lines = [
    'CodeArt Static Quality Gate detected issues that must be fixed:',
    ...blocking.map(
      (issue, idx) =>
        `${idx + 1}. [${issue.severity.toUpperCase()} / ${issue.code}] ${issue.filePath}${issue.line ? `:${issue.line}` : ''} — ${issue.message}`,
    ),
  ];

  const structuralCodes: StaticAuditCode[] = [
    'ts-suppression',
    'unwired-control',
    'placeholder-text',
    'monolithic-app',
  ];

  const hasDesignIssue = blocking.some((issue) => !structuralCodes.includes(issue.code));

  if (hasDesignIssue) {
    lines.push(
      '',
      'Design adherence rules (mandatory):',
      '- Define the locked palette once in the token layer (src/index.css `:root` / `.dark`) as H S% L% triples, then consume it through semantic Tailwind classes or var(--…).',
      '- Restrict edits to the files referenced above; do not refactor or restyle untouched screens.',
    );
  }

  return lines.join('\n');
}
