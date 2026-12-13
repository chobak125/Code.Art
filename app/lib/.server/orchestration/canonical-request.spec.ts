import { describe, expect, it } from 'vitest';
import { isCanonicalRequest, normalizeCanonicalRequest } from './canonical-request';

describe('normalizeCanonicalRequest', () => {
  it('keeps new message text untouched and routes from the envelope', () => {
    const request = normalizeCanonicalRequest({
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'Explain [Model: literal] and [Provider: literal]' }] }],
      canonicalRequest: {
        version: 1,
        model: 'gpt-6-sol',
        provider: 'OpenRouter',
        mode: 'discuss',
        projectId: 'project-a',
        workspaceId: 'workspace-a',
      },
    });

    expect(request.model).toBe('gpt-6-sol');
    expect(request.provider).toBe('OpenRouter');
    expect(request.prompt).toContain('[Model: literal]');
    expect(request.conversation[0].parts?.[0]).toMatchObject({
      text: 'Explain [Model: literal] and [Provider: literal]',
    });
    expect(isCanonicalRequest(request)).toBe(true);
  });

  it('migrates legacy metadata only when it is the exact message prefix', () => {
    const request = normalizeCanonicalRequest({
      messages: [
        {
          role: 'user',
          content: '[Model: legacy-model]\n\n[Provider: LegacyProvider]\n\nBuild this',
          parts: [{ type: 'text', text: '[Model: legacy-model]\n\n[Provider: LegacyProvider]\n\nBuild this' }],
        },
      ],
    });

    expect(request.model).toBe('legacy-model');
    expect(request.provider).toBe('LegacyProvider');
    expect(request.prompt).toBe('Build this');
    expect((request.conversation[0] as any).content).toBe('Build this');
  });

  it('does not interpret a marker in ordinary text as routing metadata', () => {
    const request = normalizeCanonicalRequest({
      messages: [{ role: 'user', content: 'Keep [Model: ordinary text] exactly as written' }],
    });

    expect(request.model).not.toBe('ordinary text');
    expect(request.prompt).toBe('Keep [Model: ordinary text] exactly as written');
  });
});
