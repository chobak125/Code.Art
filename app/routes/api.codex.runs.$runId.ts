import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { cancelServerCodexRun } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { replayExecutionRun } from '~/lib/.server/orchestration/run-journal';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';

export async function loader({ request, context, params }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const runId = params.runId?.trim();

  if (!runId) {
    return Response.json({ error: true, message: 'runId is required.' }, { status: 400 });
  }

  const url = new URL(request.url);
  const afterSequence = Math.max(0, Number(url.searchParams.get('after') || 0) || 0);
  const replay = await replayExecutionRun(owner.ownerKey, runId, afterSequence, env);

  if (!replay) {
    return Response.json({ error: true, message: 'Run not found.' }, { status: 404 });
  }

  return Response.json(replay, { headers: { 'Cache-Control': 'no-store' } });
}

export async function action({ request, context, params }: ActionFunctionArgs) {
  if (request.method !== 'DELETE') {
    return Response.json({ error: true, message: 'Method not allowed.' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const runId = params.runId?.trim();

  if (!runId) {
    return Response.json({ error: true, message: 'runId is required.' }, { status: 400 });
  }

  const cancelled = await cancelServerCodexRun(owner.ownerKey, runId, env);

  return Response.json({ cancelled }, { status: cancelled ? 200 : 409 });
}
