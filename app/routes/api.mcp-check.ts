import type { LoaderFunctionArgs } from 'react-router';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { canonicalErrorResponse } from '~/lib/common/canonical-error';
import { MCPService } from '~/lib/services/mcpService';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.mcp-check');

export async function loader({ request, context }: LoaderFunctionArgs) {
  try {
    const env = context.cloudflare?.env as RuntimeEnv | undefined;
    const session = await requireAuthenticatedUser(request, env);
    const url = new URL(request.url);
    const projectId = url.searchParams.get('projectId')?.trim();

    if (!projectId) {
      return canonicalErrorResponse({
        code: 'invalid_request',
        message: 'projectId is required',
      });
    }

    const mcpService = MCPService.getInstance(`${session.user.id}:${projectId}`, getAllowedStdioCommands(env), {
      allowedHosts: getAllowedHosts(env),
      allowLoopback: isLoopbackAllowed(env),
    });

    const serverTools = await mcpService.checkServersAvailabilities();

    return Response.json(serverTools);
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }

    logger.error('Error checking MCP servers');

    return canonicalErrorResponse({
      code: 'internal_error',
      message: 'Failed to check MCP servers',
    });
  }
}

function getAllowedStdioCommands(env?: RuntimeEnv): string[] {
  return (env?.CODEART_MCP_STDIO_ALLOWLIST || process.env.CODEART_MCP_STDIO_ALLOWLIST || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function getAllowedHosts(env?: RuntimeEnv): string[] {
  return (env?.CODEART_MCP_ALLOWED_HOSTS || process.env.CODEART_MCP_ALLOWED_HOSTS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function isLoopbackAllowed(env?: RuntimeEnv): boolean {
  return /^(1|true|yes)$/i.test(env?.CODEART_MCP_ALLOW_LOOPBACK || process.env.CODEART_MCP_ALLOW_LOOPBACK || '');
}
