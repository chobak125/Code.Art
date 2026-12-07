export interface StaticAuditIssue {
  code: 'ts-suppression' | 'unwired-control' | 'placeholder-text' | 'monolithic-app';
  severity: 'error' | 'warning';
  filePath: string;
  line?: number;
  message: string;
}

export interface StaticAuditResult {
  passed: boolean;
  issues: StaticAuditIssue[];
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

function getLineNumber(content: string, index: number): number {
  let line = 1;

  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
    }
  }

  return line;
}

/**
 * Scans generated React/TypeScript source files for CodeArt quality gate violations:
 * - `@ts-nocheck` / `@ts-ignore`
 * - Unwired `<button>` / `<Switch>` interactive controls
 * - Placeholder/coming-soon toast strings
 * - Monolithic `App.tsx` dumps without modular child components
 */
export function runStaticCodeAudit(files: Record<string, string>): StaticAuditResult {
  const issues: StaticAuditIssue[] = [];

  const normalizedEntries = Object.entries(files).map(
    ([rawPath, content]) => [rawPath.replace(/^\/home\/project\//, '').replace(/\\/g, '/'), content] as const,
  );

  const sourceFiles = normalizedEntries.filter(
    ([path]) =>
      /^src\/.+\.(?:ts|tsx|js|jsx)$/.test(path) &&
      !path.startsWith('src/components/ui/') &&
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
      issues.push({
        code: 'ts-suppression',
        severity: 'error',
        filePath,
        line: getLineNumber(content, tsMatch.index),
        message: `Forbidden TypeScript suppression (${tsMatch[0].trim()}) found in ${filePath}. Fix the underlying types instead.`,
      });
    }

    // 2. Placeholder / fake feature strings
    for (const pattern of BANNED_PLACEHOLDER_PATTERNS) {
      const match = pattern.exec(content);

      if (match) {
        issues.push({
          code: 'placeholder-text',
          severity: 'error',
          filePath,
          line: getLineNumber(content, match.index),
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
          issues.push({
            code: 'unwired-control',
            severity: 'error',
            filePath,
            line: getLineNumber(content, match.index),
            message: `Unwired <${tag}> control in ${filePath} (line ${getLineNumber(content, match.index)}) has no click/change handler or submit action.`,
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

  const hasErrors = issues.some((issue) => issue.severity === 'error');

  return {
    passed: !hasErrors,
    issues,
  };
}

export function formatStaticAuditForAutoHeal(result: StaticAuditResult): string {
  if (result.issues.length === 0) {
    return '';
  }

  const lines = [
    'CodeArt Static Quality Gate detected issues that must be fixed:',
    ...result.issues.map(
      (issue, idx) =>
        `${idx + 1}. [${issue.severity.toUpperCase()} / ${issue.code}] ${issue.filePath}${issue.line ? `:${issue.line}` : ''} — ${issue.message}`,
    ),
  ];

  return lines.join('\n');
}
