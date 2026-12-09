import type { LoaderFunctionArgs } from 'react-router';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import type { RuntimeEnv } from '~/lib/.server/db/client';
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
      return Response.json({ error: 'projectId is required' }, { status: 400 });
    }

    const mcpService = MCPService.getInstance(`${session.user.id}:${projectId}`, getAllowedStdioCommands(env));
    const serverTools = await mcpService.checkServersAvailabilities();

    return Response.json(serverTools);
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }

    logger.error('Error checking MCP servers:', error);

    return Response.json({ error: 'Failed to check MCP servers' }, { status: 500 });
  }
}

function getAllowedStdioCommands(env?: RuntimeEnv): string[] {
  return (env?.CODEART_MCP_STDIO_ALLOWLIST || process.env.CODEART_MCP_STDIO_ALLOWLIST || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}
