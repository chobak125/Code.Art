import { describe, expect, it } from 'vitest';
import { readModelCatalog } from './model-catalog';

/**
 * Phase 15 — the guard behind a chat-shell crash.
 *
 * `/api/models` answers an error body when the provider is rate limited or the
 * session expired. Every one of those bodies used to reach a `[...modelList]`
 * spread, and a throw inside a state updater unmounts the whole composer.
 */
describe('readModelCatalog', () => {
  it('accepts the success payload', () => {
    const models = [{ name: 'gpt-5', provider: 'OpenAI', maxTokenAllowed: 128_000 }];

    expect(readModelCatalog({ modelList: models })).toEqual(models);
  });

  it('accepts an empty catalog as a real answer', () => {
    expect(readModelCatalog({ modelList: [] })).toEqual([]);
  });

  it('rejects the error bodies the endpoints actually return', () => {
    expect(readModelCatalog({ error: true, message: 'too many requests' })).toBeNull();
    expect(readModelCatalog({ error: true, code: 'unauthorized' })).toBeNull();
    expect(readModelCatalog({})).toBeNull();
    expect(readModelCatalog({ modelList: null })).toBeNull();
    expect(readModelCatalog({ modelList: 'gpt-5,gpt-4' })).toBeNull();
  });

  it('rejects non-object payloads instead of throwing', () => {
    expect(readModelCatalog(undefined)).toBeNull();
    expect(readModelCatalog(null)).toBeNull();
    expect(readModelCatalog('')).toBeNull();
    expect(readModelCatalog('<html>gateway timeout</html>')).toBeNull();
    expect(readModelCatalog(429)).toBeNull();
  });
});
