import type { LoaderFunctionArgs } from 'react-router';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { buildWorkspaceSourceExport } from '~/lib/.server/export/workspace-source-export';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get('workspaceId')?.trim() || 'default';

  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(workspaceId)) {
    return Response.json({ error: true, message: 'شناسه پروژه نامعتبر است.' }, { status: 400 });
  }

  try {
    const result = await buildWorkspaceSourceExport({ ownerKey: owner.ownerKey, workspaceId, env });
    const body = new Uint8Array(result.archive);

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(body.byteLength),
        'Content-Disposition': `attachment; filename="codeart-${workspaceId}-${result.sourceRevision.slice(0, 12)}.zip"`,
        'Cache-Control': 'no-store',
        'X-CodeArt-Source-Revision': result.sourceRevision,
        'X-CodeArt-Export-Files': String(result.fileCount),
        'X-CodeArt-Export-Excluded': String(result.excludedCount),
      },
    });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خروجی پروژه آماده نشد.' },
      { status: 400 },
    );
  }
}
