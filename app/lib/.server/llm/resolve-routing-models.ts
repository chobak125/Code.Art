import type { LLMManager } from '~/lib/modules/llm/manager';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { IProviderSetting } from '~/types/model';

/**
 * Resolves the available model list for a provider before Auto Model Routing.
 * Uses fast static models first, and falls back to `updateModelList` for dynamic providers
 * (OpenRouter, Ollama, LMStudio, OpenAI-Like, etc.) so `model: 'auto'` works universally.
 */
export async function resolveProviderModelsForRouting(
  manager: LLMManager,
  providerName: string,
  options?: {
    apiKeys?: Record<string, string>;
    providerSettings?: Record<string, IProviderSetting>;
    serverEnv?: Record<string, string | undefined>;
  },
): Promise<ModelInfo[]> {
  const staticModels = manager.getStaticModelList().filter((m) => m.provider === providerName);

  if (staticModels.length > 0) {
    return staticModels;
  }

  try {
    const dynamicModels = await manager.updateModelList({
      apiKeys: options?.apiKeys ?? {},
      providerSettings: options?.providerSettings ?? {},
      serverEnv: options?.serverEnv as any,
    });

    return dynamicModels.filter((m) => m.provider === providerName);
  } catch {
    return [];
  }
}
