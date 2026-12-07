import { useStore } from '@nanostores/react';
import { useEffect, useMemo, useState } from 'react';
import { rulesSkillsStore } from '~/lib/stores/rulesSkills';
import { workbenchStore } from '~/lib/stores/workbench';

interface MentionItem {
  id: string;
  kind: 'skill' | 'rule' | 'file';
  label: string;
  subtitle?: string;
  insertText: string;
}

interface PromptMentionPopoverProps {
  input: string;
  onSelect: (nextInput: string) => void;
  onOpenRulesModal: () => void;
}

/**
 * Detects an active trailing `/query` (skills/rules) or `@query` (files & skills)
 * inside the chat textarea and renders a sleek Lovable-style floating autocomplete popover.
 */
export function PromptMentionPopover({ input, onSelect, onOpenRulesModal }: PromptMentionPopoverProps) {
  const rulesState = useStore(rulesSkillsStore);
  const filesMap = useStore(workbenchStore.files);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const triggerMatch = useMemo(() => {
    const match = input.match(/(?:^|\s)([/@])([^\s/@]*)$/);

    if (!match) {
      return null;
    }

    return {
      symbol: match[1] as '/' | '@',
      query: (match[2] || '').toLowerCase(),
      tokenStart: (match.index ?? 0) + (match[0].startsWith(' ') || match[0].startsWith('\n') ? 1 : 0),
    };
  }, [input]);

  const items = useMemo<MentionItem[]>(() => {
    if (!triggerMatch) {
      return [];
    }

    const q = triggerMatch.query;
    const result: MentionItem[] = [];

    if (triggerMatch.symbol === '/') {
      for (const item of rulesState.items) {
        if (!item.enabled) {
          continue;
        }

        const matches =
          !q ||
          item.name.toLowerCase().includes(q) ||
          item.slug.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q);

        if (matches) {
          result.push({
            id: item.id,
            kind: item.kind,
            label: item.name,
            subtitle: `/${item.slug}`,
            insertText: `/${item.slug} `,
          });
        }
      }
    } else {
      // `@` mentions: project files first, then skills
      const filePaths = Object.entries(filesMap)
        .filter(([, entry]) => entry?.type === 'file')
        .map(([p]) => p.replace(/^\/home\/project\//, '').replace(/^\/+/, ''))
        .filter((p) => !p.startsWith('node_modules/') && !p.startsWith('.git/'))
        .sort();

      for (const relPath of filePaths) {
        if (!q || relPath.toLowerCase().includes(q)) {
          result.push({
            id: `file-${relPath}`,
            kind: 'file',
            label: relPath,
            insertText: `@${relPath} `,
          });
        }

        if (result.length >= 8) {
          break;
        }
      }

      for (const item of rulesState.items) {
        if (!item.enabled) {
          continue;
        }

        if (!q || item.name.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q)) {
          result.push({
            id: `skill-${item.id}`,
            kind: item.kind,
            label: item.name,
            subtitle: `@${item.slug}`,
            insertText: `@${item.slug} `,
          });
        }

        if (result.length >= 10) {
          break;
        }
      }
    }

    return result.slice(0, 8);
  }, [triggerMatch, rulesState.items, filesMap]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [triggerMatch?.symbol, triggerMatch?.query]);

  if (!triggerMatch || (items.length === 0 && triggerMatch.symbol === '@')) {
    return null;
  }

  const applyItem = (item: MentionItem) => {
    const before = input.slice(0, triggerMatch.tokenStart);
    onSelect(`${before}${item.insertText}`);
  };

  return (
    <div
      dir="rtl"
      className="absolute bottom-full mb-1.5 start-0 end-0 z-50 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/95 p-1.5 shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between px-2 py-1 text-[11px] text-bolt-elements-textTertiary">
        <span>{triggerMatch.symbol === '/' ? 'مهارت‌ها و قوانین فعال (/)' : 'فایل‌های پروژه و مهارت‌ها (@)'}</span>
        <button
          type="button"
          onClick={onOpenRulesModal}
          className="text-bolt-elements-item-contentAccent hover:underline"
        >
          تنظیمات مهارت‌ها
        </button>
      </div>
      <div className="max-h-52 overflow-y-auto space-y-0.5">
        {items.length === 0 ? (
          <div className="px-2.5 py-2 text-xs text-bolt-elements-textSecondary">موردی یافت نشد.</div>
        ) : (
          items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setSelectedIndex(idx)}
              onClick={() => applyItem(item)}
              className={
                idx === selectedIndex
                  ? 'flex w-full items-center justify-between gap-2 rounded-lg bg-bolt-elements-item-backgroundAccent px-2.5 py-1.5 text-xs text-bolt-elements-item-contentAccent'
                  : 'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3/70'
              }
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={
                    item.kind === 'file'
                      ? 'i-ph:file-code-duotone text-sm text-sky-400 shrink-0'
                      : item.kind === 'skill'
                        ? 'i-ph:sparkle-duotone text-sm text-indigo-400 shrink-0'
                        : 'i-ph:shield-check-duotone text-sm text-emerald-400 shrink-0'
                  }
                />
                <span className="truncate font-medium">{item.label}</span>
              </div>
              {item.subtitle && (
                <span dir="ltr" className="shrink-0 font-mono text-[10px] text-bolt-elements-textTertiary">
                  {item.subtitle}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
