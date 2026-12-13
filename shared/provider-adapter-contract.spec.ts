import { describe, expect, it } from 'vitest';
import {
  createProviderAdapterContract,
  isProviderAdapterContract,
  type ProviderAdapterContract,
} from './provider-adapter-contract';

describe('provider adapter contract', () => {
  it.each([
    ['api', 'OpenAI', 'gpt-5.3', 'ai-sdk'],
    ['web-codex', 'CodexCLI', 'codex-auto', 'codex-cli'],
    ['desktop-codex', 'CodexCLI', 'codex-auto', 'codex-cli'],
  ] as const)('validates the shared provider shape for %s', (engine, provider, model, transport) => {
    const contract = createProviderAdapterContract({
      engine,
      provider,
      model,
      transport,
      capabilities: ['text', 'streaming', 'usage'],
      timeoutMs: 45_000,
    });

    expect(contract.executionContractVersion).toBe(2);
    expect(isProviderAdapterContract(contract)).toBe(true);
  });

  it('rejects a contract with no bounded timeout', () => {
    const invalid = {
      version: 1,
      executionContractVersion: 2,
      provider: 'OpenAI',
      model: 'gpt-5.3',
      engine: 'api',
      transport: 'ai-sdk',
      capabilities: ['text'],
      limits: { timeoutMs: 0 },
    } satisfies Omit<ProviderAdapterContract, 'limits'> & { limits: { timeoutMs: number } };

    expect(isProviderAdapterContract(invalid)).toBe(false);
  });
});
