import { useEffect, useState, useMemo } from 'react';
import { useSelectorMenu } from './useSelectorMenu';
import { formatUsdCost, resolveModelUsdPricing } from '~/lib/billing/cost-format';
import {
  AUTO_MODEL_ID,
  getStoredModelRouterOverrides,
  selectLightAndStrongModels,
  setStoredModelRouterOverrides,
  type ModelRouterOverrides,
} from '~/lib/modules/llm/model-router';
import type { ModelInfo } from '~/lib/modules/llm/types';
import { LOCAL_PROVIDERS } from '~/lib/stores/settings';
import type { ProviderInfo } from '~/types/model';
import { classNames } from '~/utils/classNames';

// Fuzzy search utilities
const levenshteinDistance = (str1: string, str2: string): number => {
  const matrix = [];

  for (let i = 0; i <= str2.length; i++) {
    matrix[i] = [i];
  }

  for (let j = 0; j <= str1.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= str2.length; i++) {
    for (let j = 1; j <= str1.length; j++) {
      if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
      }
    }
  }

  return matrix[str2.length][str1.length];
};

const fuzzyMatch = (query: string, text: string): { score: number; matches: boolean } => {
  if (!query) {
    return { score: 0, matches: true };
  }

  if (!text) {
    return { score: 0, matches: false };
  }

  const queryLower = query.toLowerCase();
  const textLower = text.toLowerCase();

  // Exact substring match gets highest score
  if (textLower.includes(queryLower)) {
    return { score: 100 - (textLower.indexOf(queryLower) / textLower.length) * 20, matches: true };
  }

  // Fuzzy match with reasonable threshold
  const distance = levenshteinDistance(queryLower, textLower);
  const maxLen = Math.max(queryLower.length, textLower.length);
  const similarity = 1 - distance / maxLen;

  return {
    score: similarity > 0.6 ? similarity * 80 : 0,
    matches: similarity > 0.6,
  };
};

const highlightText = (text: string, query: string) => {
  if (!query) {
    return text;
  }

  const regex = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');

  return text.split(regex).map((part, index) =>
    index % 2 === 1 ? (
      <mark className="bg-yellow-200 dark:bg-yellow-800 text-current" key={index}>
        {part}
      </mark>
    ) : (
      part
    ),
  );
};

const formatContextSize = (tokens: number): string => {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(1)}M`;
  }

  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(0)}K`;
  }

  return tokens.toString();
};

interface ModelSelectorProps {
  model?: string;
  setModel?: (model: string) => void;
  provider?: ProviderInfo;
  setProvider?: (provider: ProviderInfo) => void;
  modelList: ModelInfo[];
  providerList: ProviderInfo[];
  apiKeys: Record<string, string>;
  modelLoading?: string;
}

// Helper function to determine if a model is likely free
const isModelLikelyFree = (model: ModelInfo, providerName?: string): boolean => {
  if (providerName === 'OpenRouter') {
    return model.isFree ?? (model.name.endsWith(':free') || model.name === 'openrouter/free');
  }

  // Models with "free" in the name or label
  if (model.name.toLowerCase().includes('free') || model.label.toLowerCase().includes('free')) {
    return true;
  }

  return false;
};

export const ModelSelector = ({
  model,
  setModel,
  provider,
  setProvider,
  modelList,
  providerList,
  modelLoading,
}: ModelSelectorProps) => {
  const [showFreeModelsOnly, setShowFreeModelsOnly] = useState(false);

  const [routerOverrides, setRouterOverrides] = useState<ModelRouterOverrides>(() =>
    getStoredModelRouterOverrides(provider?.name),
  );

  useEffect(() => {
    setRouterOverrides(getStoredModelRouterOverrides(provider?.name));
  }, [provider?.name]);

  const modelMenu = useSelectorMenu(showFreeModelsOnly);
  const providerMenu = useSelectorMenu();

  type ConnectionStatus = 'unknown' | 'connected' | 'disconnected';

  const [localProviderStatus, setLocalProviderStatus] = useState<Record<string, ConnectionStatus>>({});

  // Check connectivity of local providers when provider list changes
  useEffect(() => {
    const checkLocalProviders = async () => {
      const statuses: Record<string, 'connected' | 'disconnected'> = {};

      for (const p of providerList) {
        if (!LOCAL_PROVIDERS.includes(p.name)) {
          continue;
        }

        // If the provider has models loaded, it's connected
        const hasModels = modelList.some((m) => m.provider === p.name);

        statuses[p.name] = hasModels ? 'connected' : 'disconnected';
      }

      setLocalProviderStatus(statuses);
    };

    checkLocalProviders();
  }, [providerList, modelList]);

  const providerModelsForRouting = useMemo(
    () => [...modelList].filter((e) => e.provider === provider?.name && e.name && e.name !== AUTO_MODEL_ID),
    [modelList, provider?.name],
  );

  const activeRouterPair = useMemo(
    () => selectLightAndStrongModels(providerModelsForRouting, routerOverrides),
    [providerModelsForRouting, routerOverrides],
  );

  const filteredModels = useMemo(() => {
    const providerModels = providerModelsForRouting;
    const pair = activeRouterPair;

    const autoOption: ModelInfo | null =
      provider?.name && providerModels.length >= 2
        ? {
            name: AUTO_MODEL_ID,
            label: `خودکار (هوشمند: ${pair.light ?? 'سبک'} / ${pair.strong ?? 'قوی'})`,
            provider: provider.name,
            maxTokenAllowed: Math.max(...providerModels.map((m) => m.maxTokenAllowed || 128000)),
          }
        : null;

    const baseModels = autoOption ? [autoOption, ...providerModels] : providerModels;

    return baseModels
      .filter((model) => {
        if (model.name === AUTO_MODEL_ID) {
          return true;
        }

        // Apply free models filter
        if (showFreeModelsOnly && !isModelLikelyFree(model, provider?.name)) {
          return false;
        }

        return true;
      })
      .map((model) => {
        // Calculate search scores for fuzzy matching
        const labelMatch = fuzzyMatch(modelMenu.debouncedQuery, model.label);
        const nameMatch = fuzzyMatch(modelMenu.debouncedQuery, model.name);
        const contextMatch = fuzzyMatch(modelMenu.debouncedQuery, formatContextSize(model.maxTokenAllowed));

        const bestScore = Math.max(labelMatch.score, nameMatch.score, contextMatch.score);
        const matches = labelMatch.matches || nameMatch.matches || contextMatch.matches || !modelMenu.debouncedQuery; // Show all if no query

        return {
          ...model,
          searchScore: model.name === AUTO_MODEL_ID && !modelMenu.debouncedQuery ? 1000 : bestScore,
          searchMatches: matches,
        };
      })
      .filter((model) => model.searchMatches)
      .sort((a, b) => {
        if (a.name === AUTO_MODEL_ID && !modelMenu.debouncedQuery) {
          return -1;
        }

        if (b.name === AUTO_MODEL_ID && !modelMenu.debouncedQuery) {
          return 1;
        }

        // Sort by search score (highest first), then by label
        if (modelMenu.debouncedQuery) {
          return b.searchScore - a.searchScore;
        }

        return a.label.localeCompare(b.label);
      });
  }, [providerModelsForRouting, activeRouterPair, provider?.name, showFreeModelsOnly, modelMenu.debouncedQuery]);

  const filteredProviders = useMemo(() => {
    if (!providerMenu.debouncedQuery) {
      return providerList;
    }

    return providerList
      .map((provider) => {
        const match = fuzzyMatch(providerMenu.debouncedQuery, provider.name);
        return {
          ...provider,
          searchScore: match.score,
          searchMatches: match.matches,
        };
      })
      .filter((provider) => provider.searchMatches)
      .sort((a, b) => b.searchScore - a.searchScore);
  }, [providerList, providerMenu.debouncedQuery]);

  // Reset free models filter when provider changes
  useEffect(() => {
    setShowFreeModelsOnly(false);
  }, [provider?.name]);

  const selectProvider = (selectedProvider: ProviderInfo) => {
    if (setProvider) {
      setProvider(selectedProvider);

      const firstModel = modelList.find((m) => m.provider === selectedProvider.name);

      if (firstModel && setModel) {
        setModel(firstModel.name);
      }
    }
  };

  useEffect(() => {
    if (providerList.length === 0) {
      return;
    }

    if (provider && !providerList.some((p) => p.name === provider.name)) {
      const firstEnabledProvider = providerList[0];
      setProvider?.(firstEnabledProvider);

      const firstModel = modelList.find((m) => m.provider === firstEnabledProvider.name);

      if (firstModel) {
        setModel?.(firstModel.name);
      }
    }
  }, [providerList, provider, setProvider, modelList, setModel]);

  if (providerList.length === 0) {
    return (
      <div className="mb-2 p-4 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-prompt-background text-bolt-elements-textPrimary">
        <p className="text-center">
          در حال حاضر هیچ سرویس‌دهنده هوش مصنوعی فعالی وجود ندارد. لطفاً از بخش تنظیمات حداقل یک سرویس‌دهنده را فعال
          کنید.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 w-full max-w-full overflow-visible">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
        {/* Provider Combobox */}
        <div
          className="relative flex w-full min-w-0"
          onKeyDown={(e) => providerMenu.handleKeyDown(e, filteredProviders, selectProvider)}
          ref={providerMenu.menuRef}
        >
          <div
            className={classNames(
              'w-full p-2 rounded-lg border border-bolt-elements-borderColor',
              'bg-bolt-elements-background-depth-2 text-bolt-elements-textPrimary',
              'focus-within:outline-none focus-within:ring-2 focus-within:ring-bolt-elements-focus',
              'transition-all cursor-pointer',
              providerMenu.isOpen ? 'ring-2 ring-bolt-elements-focus' : undefined,
            )}
            onClick={() => providerMenu.setIsOpen(!providerMenu.isOpen)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                providerMenu.setIsOpen(!providerMenu.isOpen);
              }
            }}
            role="combobox"
            aria-expanded={providerMenu.isOpen}
            aria-controls="provider-listbox"
            aria-haspopup="listbox"
            tabIndex={0}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 truncate">
                {provider?.name && LOCAL_PROVIDERS.includes(provider.name) && (
                  <span
                    className={classNames(
                      'inline-block w-2 h-2 rounded-full flex-shrink-0',
                      localProviderStatus[provider.name] === 'connected'
                        ? 'bg-green-500'
                        : localProviderStatus[provider.name] === 'disconnected'
                          ? 'bg-red-400'
                          : 'bg-bolt-elements-textTertiary',
                    )}
                    title={
                      localProviderStatus[provider.name] === 'connected'
                        ? `${provider.name} متصل است`
                        : localProviderStatus[provider.name] === 'disconnected'
                          ? `${provider.name} در دسترس نیست`
                          : 'در حال بررسی...'
                    }
                  />
                )}
                {provider?.name === 'CodexCLI' ? 'Codex CLI (اکانت ChatGPT)' : provider?.name || 'انتخاب سرویس‌دهنده'}
              </div>
              <div
                className={classNames(
                  'i-ph:caret-down w-4 h-4 text-bolt-elements-textSecondary opacity-75',
                  providerMenu.isOpen ? 'rotate-180' : undefined,
                )}
              />
            </div>
          </div>

          {providerMenu.isOpen && (
            <div
              className="absolute z-20 w-full mt-1 py-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 shadow-lg"
              role="listbox"
              id="provider-listbox"
            >
              <div className="px-2 pb-2">
                <div className="relative">
                  <input
                    ref={providerMenu.searchInputRef}
                    type="text"
                    value={providerMenu.query}
                    onChange={(e) => providerMenu.setQuery(e.target.value)}
                    placeholder="جستجوی سرویس‌دهنده... (⌘K برای پاک کردن)"
                    className={classNames(
                      'w-full ps-8 pe-8 py-1.5 rounded-md text-sm',
                      'bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor',
                      'text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary',
                      'focus:outline-none focus:ring-2 focus:ring-bolt-elements-focus',
                      'transition-all',
                    )}
                    onClick={(e) => e.stopPropagation()}
                    role="searchbox"
                    aria-label="جستجوی سرویس‌دهنده"
                  />
                  <div className="absolute start-2.5 top-1/2 -translate-y-1/2">
                    <span className="i-ph:magnifying-glass text-bolt-elements-textTertiary" />
                  </div>
                  {providerMenu.query && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        providerMenu.clearSearch();
                      }}
                      className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-bolt-elements-background-depth-3 transition-colors"
                      aria-label="پاک کردن جستجو"
                    >
                      <span className="i-ph:x text-bolt-elements-textTertiary text-xs" />
                    </button>
                  )}
                </div>
              </div>

              <div
                className={classNames(
                  'max-h-60 overflow-y-auto',
                  'sm:scrollbar-none',
                  '[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar]:h-2',
                  '[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor',
                  '[&::-webkit-scrollbar-thumb]:hover:bg-bolt-elements-borderColorHover',
                  '[&::-webkit-scrollbar-thumb]:rounded-full',
                  '[&::-webkit-scrollbar-track]:bg-bolt-elements-background-depth-2',
                  '[&::-webkit-scrollbar-track]:rounded-full',
                  'sm:[&::-webkit-scrollbar]:w-1.5 sm:[&::-webkit-scrollbar]:h-1.5',
                  'sm:hover:[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor/50',
                  'sm:hover:[&::-webkit-scrollbar-thumb:hover]:bg-bolt-elements-borderColor',
                  'sm:[&::-webkit-scrollbar-track]:bg-transparent',
                )}
              >
                {filteredProviders.length === 0 ? (
                  <div className="px-3 py-3 text-sm">
                    <div className="text-bolt-elements-textTertiary mb-1">
                      {providerMenu.debouncedQuery
                        ? `سرویس‌دهنده‌ای با عبارت «${providerMenu.debouncedQuery}» پیدا نشد`
                        : 'سرویس‌دهنده‌ای یافت نشد'}
                    </div>
                    {providerMenu.debouncedQuery && (
                      <div className="text-xs text-bolt-elements-textTertiary">
                        نام سرویس‌دهنده‌هایی مثل OpenAI، Anthropic یا Google را جستجو کنید
                      </div>
                    )}
                  </div>
                ) : (
                  filteredProviders.map((providerOption, index) => (
                    <div
                      ref={(el) => {
                        providerMenu.optionsRef.current[index] = el;
                      }}
                      key={providerOption.name}
                      role="option"
                      aria-selected={provider?.name === providerOption.name}
                      className={classNames(
                        'px-3 py-2 text-sm cursor-pointer',
                        'hover:bg-bolt-elements-background-depth-3',
                        'text-bolt-elements-textPrimary',
                        'outline-none',
                        provider?.name === providerOption.name || providerMenu.focusedIndex === index
                          ? 'bg-bolt-elements-background-depth-3'
                          : undefined,
                        providerMenu.focusedIndex === index ? 'ring-1 ring-inset ring-bolt-elements-focus' : undefined,
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectProvider(providerOption);
                        providerMenu.closeAndReset();
                      }}
                      tabIndex={providerMenu.focusedIndex === index ? 0 : -1}
                    >
                      <div className="flex items-center gap-2">
                        {LOCAL_PROVIDERS.includes(providerOption.name) && (
                          <span
                            className={classNames(
                              'inline-block w-2 h-2 rounded-full flex-shrink-0',
                              localProviderStatus[providerOption.name] === 'connected'
                                ? 'bg-green-500'
                                : localProviderStatus[providerOption.name] === 'disconnected'
                                  ? 'bg-red-400'
                                  : 'bg-bolt-elements-textTertiary',
                            )}
                          />
                        )}
                        <span>
                          {providerOption.name === 'CodexCLI'
                            ? 'Codex CLI (اکانت ChatGPT)'
                            : highlightText(providerOption.name, providerMenu.debouncedQuery)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Model Combobox */}
        <div
          className="relative flex w-full min-w-0"
          onKeyDown={(e) => modelMenu.handleKeyDown(e, filteredModels, (m) => setModel?.(m.name))}
          ref={modelMenu.menuRef}
        >
          <div
            className={classNames(
              'w-full p-2 rounded-lg border border-bolt-elements-borderColor',
              'bg-bolt-elements-background-depth-2 text-bolt-elements-textPrimary',
              'focus-within:outline-none focus-within:ring-2 focus-within:ring-bolt-elements-focus',
              'transition-all cursor-pointer',
              modelMenu.isOpen ? 'ring-2 ring-bolt-elements-focus' : undefined,
            )}
            onClick={() => modelMenu.setIsOpen(!modelMenu.isOpen)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                modelMenu.setIsOpen(!modelMenu.isOpen);
              }
            }}
            role="combobox"
            aria-expanded={modelMenu.isOpen}
            aria-controls="model-listbox"
            aria-haspopup="listbox"
            tabIndex={0}
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="truncate text-sm">
                {model === AUTO_MODEL_ID
                  ? `خودکار (${activeRouterPair.light ?? 'سبک'} / ${activeRouterPair.strong ?? 'قوی'})`
                  : modelList.find((m) => m.name === model)?.label || 'انتخاب مدل'}
              </div>
              <div
                className={classNames(
                  'i-ph:caret-down w-4 h-4 text-bolt-elements-textSecondary opacity-75',
                  modelMenu.isOpen ? 'rotate-180' : undefined,
                )}
              />
            </div>
          </div>

          {modelMenu.isOpen && (
            <div
              className="absolute z-10 w-full mt-1 py-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 shadow-lg"
              role="listbox"
              id="model-listbox"
            >
              <div className="px-2 pb-2 space-y-2">
                {/* Free Models Filter Toggle - Only show for OpenRouter */}
                {provider?.name === 'OpenRouter' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowFreeModelsOnly(!showFreeModelsOnly);
                      }}
                      aria-pressed={showFreeModelsOnly}
                      className={classNames(
                        'flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-all',
                        'hover:bg-bolt-elements-background-depth-3',
                        showFreeModelsOnly
                          ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                          : 'bg-bolt-elements-background-depth-3 text-bolt-elements-textSecondary border border-bolt-elements-borderColor',
                      )}
                    >
                      <span className="i-ph:gift text-xs" />
                      فقط مدل‌های رایگان
                    </button>
                    {showFreeModelsOnly && (
                      <span className="text-xs text-bolt-elements-textTertiary">
                        {filteredModels.length} مدل رایگان
                      </span>
                    )}
                  </div>
                )}

                {/* Search Result Count */}
                {modelMenu.debouncedQuery && filteredModels.length > 0 && (
                  <div className="text-xs text-bolt-elements-textTertiary px-1">
                    {filteredModels.length} مدل یافت شد
                    {filteredModels.length > 5 && ' (بهترین تطابق‌ها)'}
                  </div>
                )}

                {/* Search Input */}
                <div className="relative">
                  <input
                    ref={modelMenu.searchInputRef}
                    type="text"
                    value={modelMenu.query}
                    onChange={(e) => modelMenu.setQuery(e.target.value)}
                    placeholder="جستجوی مدل... (⌘K برای پاک کردن)"
                    className={classNames(
                      'w-full ps-8 pe-8 py-1.5 rounded-md text-sm',
                      'bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor',
                      'text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary',
                      'focus:outline-none focus:ring-2 focus:ring-bolt-elements-focus',
                      'transition-all',
                    )}
                    onClick={(e) => e.stopPropagation()}
                    role="searchbox"
                    aria-label="جستجوی مدل"
                  />
                  <div className="absolute start-2.5 top-1/2 -translate-y-1/2">
                    <span className="i-ph:magnifying-glass text-bolt-elements-textTertiary" />
                  </div>
                  {modelMenu.query && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        modelMenu.clearSearch();
                      }}
                      className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-bolt-elements-background-depth-3 transition-colors"
                      aria-label="پاک کردن جستجو"
                    >
                      <span className="i-ph:x text-bolt-elements-textTertiary text-xs" />
                    </button>
                  )}
                </div>
              </div>

              <div
                className={classNames(
                  'max-h-60 overflow-y-auto',
                  'sm:scrollbar-none',
                  '[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar]:h-2',
                  '[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor',
                  '[&::-webkit-scrollbar-thumb]:hover:bg-bolt-elements-borderColorHover',
                  '[&::-webkit-scrollbar-thumb]:rounded-full',
                  '[&::-webkit-scrollbar-track]:bg-bolt-elements-background-depth-2',
                  '[&::-webkit-scrollbar-track]:rounded-full',
                  'sm:[&::-webkit-scrollbar]:w-1.5 sm:[&::-webkit-scrollbar]:h-1.5',
                  'sm:hover:[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor/50',
                  'sm:hover:[&::-webkit-scrollbar-thumb:hover]:bg-bolt-elements-borderColor',
                  'sm:[&::-webkit-scrollbar-track]:bg-transparent',
                )}
              >
                {modelLoading === 'all' || modelLoading === provider?.name ? (
                  <div className="px-3 py-3 text-sm">
                    <div className="flex items-center gap-2 text-bolt-elements-textTertiary">
                      <span className="i-ph:spinner animate-spin" />
                      در حال بارگذاری مدل‌ها...
                    </div>
                  </div>
                ) : filteredModels.length === 0 ? (
                  <div className="px-3 py-3 text-sm">
                    <div className="text-bolt-elements-textTertiary mb-1">
                      {modelMenu.debouncedQuery
                        ? `مدلی با عبارت «${modelMenu.debouncedQuery}» یافت نشد${showFreeModelsOnly ? ' (فقط رایگان)' : ''}`
                        : showFreeModelsOnly
                          ? 'مدل رایگانی موجود نیست'
                          : provider?.name && LOCAL_PROVIDERS.includes(provider.name)
                            ? `مدلی پیدا نشد — آیا ${provider.name} در حال اجرا است؟`
                            : 'مدلی در دسترس نیست'}
                    </div>
                    {!modelMenu.debouncedQuery && provider?.name && LOCAL_PROVIDERS.includes(provider.name) && (
                      <div className="text-xs text-bolt-elements-textTertiary mt-1">
                        مطمئن شوید {provider.name} در حال اجرا است و حداقل یک مدل بارگذاری شده دارد.
                        {provider.name === 'Ollama' && ' مثال: ollama pull llama3.2'}
                        {provider.name === 'LMStudio' && ' ابتدا یک مدل در LM Studio لود کنید.'}
                      </div>
                    )}
                    {modelMenu.debouncedQuery && (
                      <div className="text-xs text-bolt-elements-textTertiary">
                        می‌توانید نام مدل یا اندازه کانتکست (مثل 128k یا 1M) را جستجو کنید
                      </div>
                    )}
                    {showFreeModelsOnly && !modelMenu.debouncedQuery && (
                      <div className="text-xs text-bolt-elements-textTertiary">
                        برای مشاهده همه مدل‌ها، فیلتر «فقط مدل‌های رایگان» را خاموش کنید
                      </div>
                    )}
                  </div>
                ) : (
                  filteredModels.map((modelOption, index) => (
                    <div
                      ref={(el) => {
                        modelMenu.optionsRef.current[index] = el;
                      }}
                      key={modelOption.name}
                      role="option"
                      aria-selected={model === modelOption.name}
                      className={classNames(
                        'px-3 py-2 text-sm cursor-pointer',
                        'hover:bg-bolt-elements-background-depth-3',
                        'text-bolt-elements-textPrimary',
                        'outline-none',
                        model === modelOption.name || modelMenu.focusedIndex === index
                          ? 'bg-bolt-elements-background-depth-3'
                          : undefined,
                        modelMenu.focusedIndex === index ? 'ring-1 ring-inset ring-bolt-elements-focus' : undefined,
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        setModel?.(modelOption.name);
                        modelMenu.closeAndReset();
                      }}
                      tabIndex={modelMenu.focusedIndex === index ? 0 : -1}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex-1 min-w-0">
                          <div className="truncate">
                            <span>{highlightText(modelOption.label, modelMenu.debouncedQuery)}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mt-0.5">
                            <span className="text-xs text-bolt-elements-textTertiary">
                              {formatContextSize(modelOption.maxTokenAllowed)} توکن
                            </span>
                            {(() => {
                              if (isModelLikelyFree(modelOption, provider?.name)) {
                                return null;
                              }

                              const resolvedPricing = resolveModelUsdPricing(
                                provider?.name || modelOption.provider,
                                modelOption.name,
                                modelOption.pricing,
                              );

                              if (!resolvedPricing) {
                                return null;
                              }

                              return (
                                <span
                                  dir="ltr"
                                  title={`تعرفه تخمینی هر ۱ میلیون توکن: ورودی ${formatUsdCost(resolvedPricing.promptPerMillionUsd)} • خروجی ${formatUsdCost(resolvedPricing.completionPerMillionUsd)}`}
                                  className="text-[11px] font-mono text-emerald-400/90"
                                >
                                  {formatUsdCost(resolvedPricing.promptPerMillionUsd)}/
                                  {formatUsdCost(resolvedPricing.completionPerMillionUsd)} /1M
                                </span>
                              );
                            })()}
                            {modelMenu.debouncedQuery && (modelOption as any).searchScore > 70 && (
                              <span className="text-xs text-green-500 font-medium">
                                {(modelOption as any).searchScore.toFixed(0)}٪ تطابق
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 ms-2">
                          {isModelLikelyFree(modelOption, provider?.name) && (
                            <span className="i-ph:gift text-xs text-purple-400" title="مدل رایگان" />
                          )}
                          {model === modelOption.name && (
                            <span className="i-ph:check text-xs text-green-500" title="انتخاب‌شده" />
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {model === AUTO_MODEL_ID && provider?.name && providerModelsForRouting.length >= 2 && (
        <div
          dir="rtl"
          className="flex flex-wrap items-center justify-between gap-2 w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/80 px-3 py-1.5 text-[11px] text-bolt-elements-textSecondary"
        >
          <label className="flex items-center gap-1">
            <span>مدل سبک:</span>
            <select
              aria-label="مدل سبک"
              value={activeRouterPair.light || ''}
              onChange={(e) => {
                const next = { ...routerOverrides, lightModel: e.target.value };
                setRouterOverrides(next);
                setStoredModelRouterOverrides(provider.name, next);
              }}
              className="rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-1.5 py-0.5 text-[11px] text-bolt-elements-textPrimary"
            >
              {providerModelsForRouting.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            <span>مدل قوی:</span>
            <select
              aria-label="مدل قوی"
              value={activeRouterPair.strong || ''}
              onChange={(e) => {
                const next = { ...routerOverrides, strongModel: e.target.value };
                setRouterOverrides(next);
                setStoredModelRouterOverrides(provider.name, next);
              }}
              className="rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-1.5 py-0.5 text-[11px] text-bolt-elements-textPrimary"
            >
              {providerModelsForRouting.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
};
