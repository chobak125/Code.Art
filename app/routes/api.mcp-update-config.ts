import type { ActionFunctionArgs } from 'react-router';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { MCPService, mcpConfigSchema } from '~/lib/services/mcpService';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.mcp-update-config');

export async function action({ request, context }: ActionFunctionArgs) {
  try {
    const env = context.cloudflare?.env as RuntimeEnv | undefined;
    const session = await requireAuthenticatedUser(request, env);
    const projectId = new URL(request.url).searchParams.get('projectId')?.trim();

    if (!projectId) {
      return Response.json({ error: 'projectId is required' }, { status: 400 });
    }

    const parsed = mcpConfigSchema.safeParse(await request.json());

    if (!parsed.success) {
      return Response.json({ error: 'Invalid MCP servers configuration' }, { status: 400 });
    }

    const allowed = (env?.CODEART_MCP_STDIO_ALLOWLIST || process.env.CODEART_MCP_STDIO_ALLOWLIST || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    const mcpService = MCPService.getInstance(`${session.user.id}:${projectId}`, allowed);

    let serverTools;

    try {
      serverTools = await mcpService.updateConfig(parsed.data);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';

      if (
        /stdio transport is disabled|stdio cwd and env overrides are not permitted|invalid configuration/i.test(message)
      ) {
        return Response.json({ error: 'MCP transport configuration is not permitted.' }, { status: 400 });
      }

      throw error;
    }

    return Response.json(serverTools);
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }

    logger.error('Error updating MCP config:', error);

    return Response.json({ error: 'Failed to update MCP config' }, { status: 500 });
  }
}
