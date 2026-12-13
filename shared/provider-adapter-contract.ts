import type { ExecutionContractVersion, ExecutionEngine } from './execution-product-contract';

export const PROVIDER_ADAPTER_CONTRACT_VERSION = 1 as const;

export type ProviderTransport = 'ai-sdk' | 'codex-cli';
export type ProviderCapability =
  | 'text'
  | 'streaming'
  | 'reasoning-summary'
  | 'tools'
  | 'workspace-read'
  | 'workspace-write'
  | 'images'
  | 'usage';

export interface ProviderAdapterContract {
  version: typeof PROVIDER_ADAPTER_CONTRACT_VERSION;
  executionContractVersion: ExecutionContractVersion;
  provider: string;
  model: string;
  engine: ExecutionEngine;
  transport: ProviderTransport;
  capabilities: ProviderCapability[];
  limits: {
    maxPromptTokens?: number;
    maxCompletionTokens?: number;
    maxTotalTokens?: number;
    timeoutMs: number;
  };
}

export function isProviderAdapterContract(value: unknown): value is ProviderAdapterContract {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const contract = value as Partial<ProviderAdapterContract>;
  const limits = contract.limits as ProviderAdapterContract['limits'] | undefined;

  return (
    contract.version === PROVIDER_ADAPTER_CONTRACT_VERSION &&
    (contract.executionContractVersion === 1 || contract.executionContractVersion === 2) &&
    typeof contract.provider === 'string' &&
    contract.provider.length > 0 &&
    typeof contract.model === 'string' &&
    contract.model.length > 0 &&
    (contract.engine === 'api' || contract.engine === 'web-codex' || contract.engine === 'desktop-codex') &&
    (contract.transport === 'ai-sdk' || contract.transport === 'codex-cli') &&
    Array.isArray(contract.capabilities) &&
    contract.capabilities.every((capability) => typeof capability === 'string') &&
    !!limits &&
    Number.isFinite(limits.timeoutMs) &&
    limits.timeoutMs > 0
  );
}

export function createProviderAdapterContract(input: {
  provider: string;
  model: string;
  engine: ExecutionEngine;
  transport: ProviderTransport;
  capabilities: ProviderCapability[];
  timeoutMs: number;
  maxPromptTokens?: number;
  maxCompletionTokens?: number;
  maxTotalTokens?: number;
}): ProviderAdapterContract {
  return {
    version: PROVIDER_ADAPTER_CONTRACT_VERSION,
    executionContractVersion: 2,
    provider: input.provider,
    model: input.model,
    engine: input.engine,
    transport: input.transport,
    capabilities: [...new Set(input.capabilities)],
    limits: {
      ...(input.maxPromptTokens ? { maxPromptTokens: input.maxPromptTokens } : {}),
      ...(input.maxCompletionTokens ? { maxCompletionTokens: input.maxCompletionTokens } : {}),
      ...(input.maxTotalTokens ? { maxTotalTokens: input.maxTotalTokens } : {}),
      timeoutMs: input.timeoutMs,
    },
  };
}
