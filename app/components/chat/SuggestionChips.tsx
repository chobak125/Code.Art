import type { NextStepSuggestion } from '~/routes/api.suggestions';

interface SuggestionChipsProps {
  suggestions: NextStepSuggestion[];
  loading?: boolean;
  onSelectPrompt: (prompt: string) => void;
}

const CATEGORY_ICON: Record<NextStepSuggestion['category'], string> = {
  feature: 'i-ph:sparkle-duotone text-indigo-400',
  data: 'i-ph:globe-duotone text-sky-400',
  ux: 'i-ph:palette-duotone text-emerald-400',
  database: 'i-ph:database-duotone text-amber-400',
};

export function SuggestionChips({ suggestions, loading, onSelectPrompt }: SuggestionChipsProps) {
  if (!loading && suggestions.length === 0) {
    return null;
  }

  return (
    <div dir="rtl" className="mx-auto mb-2.5 w-full max-w-chat px-1">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-bolt-elements-textSecondary">
        <span className="i-ph:magic-wand-duotone text-sm text-bolt-elements-item-contentAccent" />
        <span>پیشنهادهای هوشمند قدم بعدی (با کلیک وارد کادر چت می‌شود):</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {loading && suggestions.length === 0
          ? [1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-7 w-40 animate-pulse rounded-full border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2"
              />
            ))
          : suggestions.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.prompt}
                onClick={() => onSelectPrompt(item.prompt)}
                className="group inline-flex items-center gap-1.5 rounded-full border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/90 px-3 py-1 text-xs font-medium text-bolt-elements-textPrimary transition-all hover:border-bolt-elements-item-contentAccent hover:bg-bolt-elements-item-backgroundAccent hover:text-bolt-elements-item-contentAccent"
              >
                <span className={CATEGORY_ICON[item.category] || CATEGORY_ICON.feature} />
                <span>{item.label}</span>
              </button>
            ))}
      </div>
    </div>
  );
}
