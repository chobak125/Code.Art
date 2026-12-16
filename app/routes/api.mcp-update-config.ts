import type { ActionFunctionArgs } from 'react-router';
import { requireAuthenticatedUser } from '~/lib/.server/auth/session';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { canonicalErrorResponse } from '~/lib/common/canonical-error';
import { MCPService, mcpConfigSchema } from '~/lib/services/mcpService';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.mcp-update-config');

export async function action({ request, context }: ActionFunctionArgs) {
  try {
    const env = context.cloudflare?.env as RuntimeEnv | undefined;
    const session = await requireAuthenticatedUser(request, env);
    const projectId = new URL(request.url).searchParams.get('projectId')?.trim();

    if (!projectId) {
      return canonicalErrorResponse({
        code: 'invalid_request',
        message: 'projectId is required',
      });
    }

    const parsed = mcpConfigSchema.safeParse(await request.json());

    if (!parsed.success) {
      return canonicalErrorResponse({
        code: 'invalid_request',
        message: 'Invalid MCP servers configuration',
      });
    }

    const allowed = (env?.CODEART_MCP_STDIO_ALLOWLIST || process.env.CODEART_MCP_STDIO_ALLOWLIST || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    /*
     * The MCP service instance is scoped to `owner:project`, so one owner can
     * never read or replace another owner's server configuration, and two
     * projects of the same owner never share a client.
     */
    const mcpService = MCPService.getInstance(`${session.user.id}:${projectId}`, allowed, {
      allowedHosts: (env?.CODEART_MCP_ALLOWED_HOSTS || process.env.CODEART_MCP_ALLOWED_HOSTS || '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
      allowLoopback: /^(1|true|yes)$/i.test(
        env?.CODEART_MCP_ALLOW_LOOPBACK || process.env.CODEART_MCP_ALLOW_LOOPBACK || '',
      ),
    });

    let serverTools;

    try {
      serverTools = await mcpService.updateConfig(parsed.data);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';

      if (
        /stdio transport is disabled|stdio cwd and env overrides are not permitted|invalid configuration/i.test(message)
      ) {
        return canonicalErrorResponse({
          code: 'invalid_request',
          message: 'MCP transport configuration is not permitted.',
        });
      }

      /*
       * The endpoint policy rejected the URL. This is a security failure and
       * must be explicit — never a silent "unavailable server".
       */
      if (/MCP endpoint for server .* is not permitted/i.test(message)) {
        return canonicalErrorResponse({
          code: 'forbidden',
          message,
        });
      }

      throw error;
    }

    return Response.json(serverTools);
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }

    logger.error('Error updating MCP config');

    return canonicalErrorResponse({
      code: 'internal_error',
      message: 'Failed to update MCP config',
    });
  }
}
