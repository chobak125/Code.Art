import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { BaseProvider } from '~/lib/modules/llm/base-provider';
import { PROVIDER_METADATA } from '~/lib/modules/llm/provider-metadata';
import type { ProviderModelInstanceOptions } from '~/lib/modules/llm/types';

export default class PerplexityProvider extends BaseProvider {
  constructor() {
    super(PROVIDER_METADATA.Perplexity);
  }

  getModelInstance(options: ProviderModelInstanceOptions): LanguageModel {
    const { model, serverEnv, apiKeys, providerSettings } = options;

    const { apiKey } = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: providerSettings?.[this.name],
      serverEnv: serverEnv as any,
      defaultBaseUrlKey: '',
      defaultApiTokenKey: 'PERPLEXITY_API_KEY',
    });

    if (!apiKey) {
      throw new Error(`Missing API key for ${this.name} provider`);
    }

    const perplexity = createOpenAI({
      baseURL: this.config.baseUrl,
      apiKey,
    });

    return perplexity.chat(model);
  }
}
