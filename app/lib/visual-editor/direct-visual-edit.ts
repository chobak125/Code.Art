export interface VisualEditPatch {
  property: string;
  value: string;
}

export interface DirectVisualEditTarget {
  tagName: string;
  className?: string;
  originalText?: string;
  sourceLoc?: string;
}

export interface DirectVisualEditResult {
  ok: boolean;
  filePath?: string;
  previousContent?: string;
  nextContent?: string;
  summaryFa: string;
}

const TAILWIND_CONFLICT_GROUPS: RegExp[] = [
  /^bg-(?:\[|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black|transparent|primary|secondary|muted|accent|card|background)/,
  /^text-(?:\[#|\[rgb|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black|primary|secondary|muted|foreground)/,
  /^text-(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|\[[0-9])/,
  /^text-(?:left|center|right|justify|start|end)$/,
  /^font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[[0-9])/,
  /^p-\S+$/,
  /^m-\S+$/,
  /^rounded(?:-\S+)?$/,
  /^w-\S+$/,
  /^h-\S+$/,
];

function cssPropertyToTailwindClass(property: string, rawValue: string): string | null {
  const val = rawValue.trim();

  if (!val) {
    return null;
  }

  const compact = val.replace(/\s+/g, '_');

  switch (property) {
    case 'color':
      return `text-[${compact}]`;
    case 'background-color':
      return `bg-[${compact}]`;
    case 'font-size':
      return `text-[${compact}]`;
    case 'font-weight':
      if (val === '700' || val === 'bold') {
        return 'font-bold';
      }

      if (val === '600') {
        return 'font-semibold';
      }

      if (val === '500') {
        return 'font-medium';
      }

      if (val === '400' || val === 'normal') {
        return 'font-normal';
      }

      return `font-[${compact}]`;
    case 'text-align':
      if (['left', 'center', 'right', 'justify', 'start', 'end'].includes(val)) {
        return `text-${val}`;
      }

      return null;
    case 'padding':
      return `p-[${compact}]`;
    case 'margin':
      return `m-[${compact}]`;
    case 'border-radius':
      return `rounded-[${compact}]`;
    case 'width':
      return `w-[${compact}]`;
    case 'height':
      return `h-[${compact}]`;
    default:
      return null;
  }
}

export function mergeTailwindClasses(existing: string, incomingClasses: string[]): string {
  const tokens = existing
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const nextClass of incomingClasses) {
    const matchingGroup = TAILWIND_CONFLICT_GROUPS.find((re) => re.test(nextClass));

    if (matchingGroup) {
      for (let i = tokens.length - 1; i >= 0; i--) {
        if (matchingGroup.test(tokens[i])) {
          tokens.splice(i, 1);
        }
      }
    }

    if (!tokens.includes(nextClass)) {
      tokens.push(nextClass);
    }
  }

  return tokens.join(' ');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mutateOpeningTagClassName(openingTag: string, incomingClasses: string[]): string {
  if (incomingClasses.length === 0) {
    return openingTag;
  }

  // 1. Standard string literal: className="..." or className='...'
  const classAttrRegex = /\bclassName\s*=\s*(?:"([^"]*)"|'([^']*)')/;
  const match = classAttrRegex.exec(openingTag);

  if (match) {
    const existing = match[1] ?? match[2] ?? '';
    const merged = mergeTailwindClasses(existing, incomingClasses);

    return openingTag.replace(classAttrRegex, `className="${merged}"`);
  }

  // 2. shadcn/ui `className={cn(...)}` or `className={clsx(...)}`
  const cnExprRegex = /\bclassName\s*=\s*\{\s*(cn|clsx|twMerge|classNames)\s*\(([\s\S]*?)\)\s*\}/;
  const cnMatch = cnExprRegex.exec(openingTag);

  if (cnMatch) {
    const fnName = cnMatch[1];
    const innerArgs = cnMatch[2].trim();
    const extraLiteral = JSON.stringify(incomingClasses.join(' '));
    const nextArgs = innerArgs ? `${innerArgs}, ${extraLiteral}` : extraLiteral;

    return openingTag.replace(cnExprRegex, `className={${fnName}(${nextArgs})}`);
  }

  // 3. Template literal: className={`...`}
  const tplRegex = /\bclassName\s*=\s*\{\s*`([\s\S]*?)`\s*\}/;
  const tplMatch = tplRegex.exec(openingTag);

  if (tplMatch) {
    const existingTpl = tplMatch[1].trim();
    const suffix = incomingClasses.join(' ');

    return openingTag.replace(tplRegex, `className={\`${existingTpl ? `${existingTpl} ` : ''}${suffix}\`}`);
  }

  // 4. Generic expression: className={expr}
  const genericExprRegex = /\bclassName\s*=\s*\{([^}]+)\}/;
  const genericMatch = genericExprRegex.exec(openingTag);

  if (genericMatch) {
    return openingTag.replace(
      genericExprRegex,
      `className={\`\${${genericMatch[1].trim()}} ${incomingClasses.join(' ')}\`}`,
    );
  }

  const selfCloseIdx = openingTag.lastIndexOf('/>');

  if (selfCloseIdx >= 0) {
    return `${openingTag.slice(0, selfCloseIdx)} className="${incomingClasses.join(' ')}" />`;
  }

  const closeIdx = openingTag.lastIndexOf('>');

  if (closeIdx >= 0) {
    return `${openingTag.slice(0, closeIdx)} className="${incomingClasses.join(' ')}">`;
  }

  return openingTag;
}

function applyEditsAtOffset(
  source: string,
  tagStartIndex: number,
  tagName: string,
  edits: VisualEditPatch[],
  originalText?: string,
): string | null {
  // Find end of opening tag `>` (accounting for quoted strings and `{...}` expressions)
  let i = tagStartIndex;
  let braceDepth = 0;
  let quote: '"' | "'" | '`' | null = null;
  let openingTagEnd = -1;

  while (i < source.length) {
    const ch = source[i];

    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }

      if (ch === quote) {
        quote = null;
      }
    } else if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (ch === '>' && braceDepth === 0) {
      openingTagEnd = i;
      break;
    }

    i++;
  }

  if (openingTagEnd === -1) {
    return null;
  }

  const openingTag = source.slice(tagStartIndex, openingTagEnd + 1);

  const tailwindClasses = edits
    .filter((e) => e.property !== 'textContent')
    .map((e) => cssPropertyToTailwindClass(e.property, e.value))
    .filter((c): c is string => Boolean(c));

  const nextOpeningTag = mutateOpeningTagClassName(openingTag, tailwindClasses);

  let nextSource = `${source.slice(0, tagStartIndex)}${nextOpeningTag}${source.slice(openingTagEnd + 1)}`;

  const textEdit = edits.find((e) => e.property === 'textContent');

  if (textEdit && !nextOpeningTag.endsWith('/>')) {
    const afterOpen = tagStartIndex + nextOpeningTag.length;
    const closeTagRegex = new RegExp(`</${escapeRegExp(tagName)}\\s*>`, 'i');
    const tail = nextSource.slice(afterOpen);
    const closeMatch = closeTagRegex.exec(tail);

    if (closeMatch) {
      const inner = tail.slice(0, closeMatch.index);

      if (originalText && inner.includes(originalText.trim())) {
        const replacedInner = inner.replace(originalText.trim(), textEdit.value);
        nextSource = `${nextSource.slice(0, afterOpen)}${replacedInner}${tail.slice(closeMatch.index)}`;
      } else if (!/[<{}]/.test(inner)) {
        nextSource = `${nextSource.slice(0, afterOpen)}${textEdit.value}${tail.slice(closeMatch.index)}`;
      }
    }
  }

  return nextSource !== source ? nextSource : null;
}

function lineColToOffset(source: string, line: number, col: number): number {
  const lines = source.split('\n');

  if (line < 1 || line > lines.length) {
    return -1;
  }

  let offset = 0;

  for (let i = 0; i < line - 1; i++) {
    offset += lines[i].length + 1;
  }

  return offset + Math.max(0, col - 1);
}

/**
 * Directly mutates the project's JSX/TSX source file for visual edits (0 LLM tokens, 0 credits).
 * Uses `data-ca-loc="src/...:line:col"` when available, and falls back to high-confidence tag+text/class matching.
 */
export function applyDirectVisualEditsToFiles(
  files: Record<string, string>,
  target: DirectVisualEditTarget,
  edits: VisualEditPatch[],
): DirectVisualEditResult {
  if (!edits.length) {
    return { ok: false, summaryFa: 'تغییری برای اعمال وجود ندارد.' };
  }

  const tagLower = target.tagName.toLowerCase();

  // 1. Exact source-location match via `data-ca-loc="src/App.tsx:42:8"`
  if (target.sourceLoc) {
    const locMatch = /^(.+):(\d+):(\d+)$/.exec(target.sourceLoc.trim());

    if (locMatch) {
      const rawRel = locMatch[1].replace(/\\/g, '/').replace(/^\/+/, '');
      const lineNum = Number(locMatch[2]);
      const colNum = Number(locMatch[3]);

      const matchedEntry = Object.entries(files).find(([fp]) => {
        const norm = fp.replace(/\\/g, '/');
        return norm === rawRel || norm.endsWith(`/${rawRel}`);
      });

      if (matchedEntry) {
        const [filePath, content] = matchedEntry;
        const baseOffset = lineColToOffset(content, lineNum, colNum);

        if (baseOffset >= 0) {
          const searchWindowStart = Math.max(0, baseOffset - 12);
          const tagIdx = content.indexOf(`<${tagLower}`, searchWindowStart);
          const exactIdx = tagIdx >= 0 && tagIdx - baseOffset < 40 ? tagIdx : content.indexOf('<', searchWindowStart);

          if (exactIdx >= 0) {
            const mutated = applyEditsAtOffset(content, exactIdx, tagLower, edits, target.originalText);

            if (mutated) {
              return {
                ok: true,
                filePath,
                previousContent: content,
                nextContent: mutated,
                summaryFa: `تغییرات مستقیماً روی ${filePath.replace(/^\/home\/project\//, '')} اعمال شد (۰ کردیت).`,
              };
            }
          }
        }
      }
    }
  }

  // 2. Smart fallback: search src/**/*.{tsx,jsx} by exact tag + originalText or className tokens
  const candidateFiles = Object.entries(files).filter(
    ([fp]) => /\.(?:tsx|jsx)$/i.test(fp) && !fp.includes('node_modules'),
  );

  const cleanOrigText = (target.originalText ?? '').trim();

  const classTokens = (target.className ?? '')
    .split(/\s+/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 3 && !c.startsWith('inspector-'))
    .slice(0, 6);

  let bestMatch: { filePath: string; content: string; tagStart: number; score: number } | null = null;

  const openTagRegex = new RegExp(`<${escapeRegExp(tagLower)}(?=[\\s>/])`, 'gi');

  for (const [filePath, content] of candidateFiles) {
    let m: RegExpExecArray | null;
    openTagRegex.lastIndex = 0;

    while ((m = openTagRegex.exec(content)) !== null) {
      const start = m.index;
      const snippet = content.slice(start, Math.min(content.length, start + 500));

      let score = 0;

      if (cleanOrigText.length >= 2 && snippet.includes(cleanOrigText)) {
        score += 10;
      }

      for (const token of classTokens) {
        if (snippet.includes(token)) {
          score += 2;
        }
      }

      if (score >= 4 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { filePath, content, tagStart: start, score };
      }
    }
  }

  if (bestMatch) {
    const mutated = applyEditsAtOffset(bestMatch.content, bestMatch.tagStart, tagLower, edits, target.originalText);

    if (mutated) {
      return {
        ok: true,
        filePath: bestMatch.filePath,
        previousContent: bestMatch.content,
        nextContent: mutated,
        summaryFa: `تغییرات مستقیماً روی ${bestMatch.filePath.replace(/^\/home\/project\//, '')} اعمال شد (۰ کردیت).`,
      };
    }
  }

  return {
    ok: false,
    summaryFa:
      'مکان دقیق این المان در سورس پیدا نشد؛ می‌توانید با ارسال پیام در چت از CodeArt بخواهید تغییر را اعمال کند.',
  };
}
