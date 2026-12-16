import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Phase 11 — route-level contract assertions.
 *
 * These are source-level contract tests. They exist because the behaviours
 * they pin are structural (a route must not opt out of rate limiting, must
 * not report a failure as "no clarification", must not leak a credential)
 * rather than reachable through a deterministic unit seam.
 */

const read = (path: string) => readFileSync(path, 'utf8');

describe('Phase 11 route contracts', () => {
  describe('rate limiting', () => {
    it('never lets an auxiliary route opt out of rate limiting', () => {
      const routes = ['app/routes/api.plan.ts', 'app/routes/api.clarify.ts', 'app/routes/api.suggestions.ts'];

      for (const route of routes) {
        // Only an actual option may not opt out; a mention in a comment may.
        expect(read(route)).not.toMatch(/^\s*rateLimit:\s*false,?\s*$/m);
      }
    });

    it('applies an owner-scoped budget in the Plan route', () => {
      const source = read('app/routes/api.plan.ts');

      expect(source).toContain('checkScopedRateLimit');
      expect(source).toContain("endpoint: '/api/plan'");
      expect(source).toContain('rateLimitResponse');
    });

    it('applies an owner-scoped budget in the Clarify route', () => {
      const source = read('app/routes/api.clarify.ts');

      expect(source).toContain('checkScopedRateLimit');
      expect(source).toContain("endpoint: '/api/clarify'");
    });

    it('applies an owner-scoped budget in the Suggestions route', () => {
      const source = read('app/routes/api.suggestions.ts');

      expect(source).toContain('checkScopedRateLimit');
      expect(source).toContain("endpoint: '/api/suggestions'");
    });

    it('keeps the IP budget in the security wrapper', () => {
      const source = read('app/lib/security.ts');

      expect(source).toContain('checkIpRateLimit');
      expect(source).toContain('rateLimitResponse');
    });
  });

  describe('auth enforcement', () => {
    it('enforces requireAuth instead of only declaring it', () => {
      const source = read('app/lib/security.ts');

      expect(source).toContain('options.requireAuth === true');
      expect(source).toContain('getSessionFromRequest');
      expect(source).toContain("code: 'unauthorized'");
    });
  });

  describe('error envelope', () => {
    const routes = [
      'app/routes/api.plan.ts',
      'app/routes/api.clarify.ts',
      'app/routes/api.suggestions.ts',
      'app/routes/api.models.ts',
      'app/routes/api.mcp-check.ts',
      'app/routes/api.mcp-update-config.ts',
    ];

    it('uses the canonical error envelope', () => {
      for (const route of routes) {
        expect(read(route)).toContain('canonicalErrorResponse');
      }
    });

    it('never returns a bare `{ error }` body from the auxiliary routes', () => {
      for (const route of routes) {
        expect(read(route)).not.toMatch(/Response\.json\(\{\s*error:\s*'/);
      }
    });

    it('distinguishes a clarification failure from "no clarification needed"', () => {
      const source = read('app/routes/api.clarify.ts');

      // The sentinel may only be returned as a successful "nothing to ask".
      expect(source).toContain('NO_CLARIFICATION');

      // A failure must produce a canonical error, not the sentinel.
      expect(source).toContain("code: 'upstream_error'");
      expect(source).toContain('classifyError');
    });

    it('reports a clarify failure with a non-2xx status', () => {
      const source = read('app/routes/api.clarify.ts');

      expect(source).not.toMatch(/Response\.json\(NO_CLARIFICATION,\s*\{\s*status:\s*400\s*\}\)/);
      expect(source).not.toMatch(/Response\.json\(NO_CLARIFICATION,\s*\{\s*status:\s*200\s*\}\)/);
    });

    it('surfaces a clarify failure in the client instead of silently proceeding', () => {
      const source = read('app/components/chat/Chat.client.tsx');

      expect(source).toContain('clarifyFailure');
      expect(source).toContain('toast.error(clarifyFailure.message)');
    });
  });

  describe('provider diagnostics and secrets', () => {
    it('does not serialize the provider error object into the log', () => {
      const source = read('app/routes/api.chat.ts');

      expect(source).not.toMatch(/JSON\.stringify\(err,\s*Object\.getOwnPropertyNames/);
      expect(source).not.toContain('Streaming provider error details');
    });

    it('does not log the API key in the provider modules', () => {
      const providers = [
        'app/lib/modules/llm/providers/together.ts',
        'app/lib/modules/llm/providers/github.ts',
        'app/lib/modules/llm/providers/hyperbolic.ts',
      ];

      for (const provider of providers) {
        const source = read(provider);

        expect(source).not.toMatch(/console\.log\(\{\s*baseUrl,\s*apiKey\s*\}\)/);
        expect(source).not.toMatch(/console\.log\([^)]*apiKey[^)]*\)/);
      }
    });

    it('never puts a credential into the provider cache key', () => {
      const source = read('app/routes/api.models.ts');

      // The key uses a hash fingerprint, never the raw credential.
      expect(source).toContain('hashCredential');
      expect(source).not.toMatch(/apiKeys:\s*apiKeys\b/);
    });
  });

  describe('provider metadata', () => {
    it('declares a base URL for every provider that used to hard-code one', () => {
      const metadata = read('app/lib/modules/llm/provider-metadata.ts');

      for (const provider of [
        'Anthropic',
        'Cerebras',
        'Deepseek',
        'Fireworks',
        'Github',
        'Groq',
        'HuggingFace',
        'Hyperbolic',
        'Moonshot',
        'OpenAI',
        'OpenRouter',
        'Perplexity',
        'Together',
        'xAI',
      ]) {
        const index = metadata.indexOf(`  ${provider}: {`);
        expect(index, `provider ${provider} must exist`).toBeGreaterThan(-1);

        const configIndex = metadata.indexOf('    config: {', index);
        const configBlock = metadata.slice(configIndex, configIndex + 400);

        expect(configBlock, `provider ${provider} must declare a baseUrl`).toContain('baseUrl:');
      }
    });

    it('keeps a single getModelInstance signature for every provider', () => {
      const providers = [
        'anthropic',
        'amazon-bedrock',
        'cerebras',
        'cohere',
        'deepseek',
        'fireworks',
        'github',
        'google',
        'groq',
        'huggingface',
        'hyperbolic',
        'lmstudio',
        'mistral',
        'moonshot',
        'ollama',
        'open-router',
        'openai',
        'openai-like',
        'perplexity',
        'together',
        'xai',
        'z-ai',
      ];

      for (const provider of providers) {
        const source = read(`app/lib/modules/llm/providers/${provider}.ts`);

        expect(source, `${provider} must use the shared signature`).toContain(
          'getModelInstance(options: ProviderModelInstanceOptions)',
        );
        expect(source, `${provider} must not declare its own options type`).not.toMatch(
          /getModelInstance[(:][^\n]*\n\s*model: string;/,
        );
      }
    });
  });

  describe('dead code', () => {
    it('does not keep the unused provider glob comment', () => {
      expect(read('app/lib/modules/llm/manager.ts')).not.toContain('import.meta.glob');
    });
  });

  describe('MCP policy', () => {
    it('validates the remote MCP endpoint against the policy', () => {
      const source = read('app/lib/services/mcpService.ts');

      expect(source).toContain('checkMcpEndpointUrl');
      expect(source).toContain('fetchWithMcpPolicy');
    });

    it('scopes the MCP service instance to the owner and the project', () => {
      const updateConfig = read('app/routes/api.mcp-update-config.ts');
      const check = read('app/routes/api.mcp-check.ts');

      expect(updateConfig).toContain('${session.user.id}:${projectId}');
      expect(check).toContain('${session.user.id}:${projectId}');
    });
  });
});
