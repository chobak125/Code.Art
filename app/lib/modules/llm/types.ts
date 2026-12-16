import type { LanguageModel } from 'ai';
import type { IProviderSetting } from '~/types/model';

export interface ModelInfo {
  name: string;
  label: string;
  provider: string;
  isFree?: boolean;

  /** Maximum context window size (input tokens) - how many tokens the model can process */
  maxTokenAllowed: number;

  /** Maximum completion/output tokens - how many tokens the model can generate. If not specified, falls back to provider defaults */
  maxCompletionTokens?: number;

  /** Optional per-1M token pricing in USD (populated by OpenRouter / OpenAI-compatible gateways) */
  pricing?: {
    promptPerMillionUsd: number;
    completionPerMillionUsd: number;
  };
}

export interface ProviderMetadata {
  name: string;
  staticModels: ModelInfo[];
  config: ProviderConfig;
  getApiKeyLink?: string;
  labelForGetApiKey?: string;
  icon?: string;
}

/**
 * The single argument shape accepted by every provider's `getModelInstance`.
 *
 * Before Phase 11 each provider declared its own inline options type. They
 * disagreed on two points that mattered:
 *
 *  - `serverEnv` was **required** `Env` in most providers but **optional** in
 *    the base class and in `Ollama`/`LMStudio`. A caller holding a plain
 *    `Record<string, string>` therefore did not type-check against the base
 *    contract, and the runtime behaviour differed from the declared type.
 *  - `serverEnv` was typed as the Cloudflare `Env` interface in most
 *    providers, but every provider actually treats it as a plain record.
 *
 * The type now states what the code always did: an optional plain record.
 */
export interface ProviderModelInstanceOptions {
  model: string;
  serverEnv?: Record<string, string>;
  apiKeys?: Record<string, string>;
  providerSettings?: Record<string, IProviderSetting>;
}

export interface ProviderInfo extends ProviderMetadata {
  getDynamicModels?: (
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv?: Record<string, string>,
  ) => Promise<ModelInfo[]>;
  getModelInstance: (options: ProviderModelInstanceOptions) => LanguageModel;
}
export interface ProviderConfig {
  baseUrlKey?: string;
  baseUrl?: string;
  apiTokenKey?: string;
}
