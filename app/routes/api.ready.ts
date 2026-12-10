import type { LoaderFunctionArgs } from 'react-router';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { evaluateReadinessStatus } from '~/lib/.server/health';

export const loader = async ({ context }: LoaderFunctionArgs) => {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const { report, httpStatus } = await evaluateReadinessStatus(env);

  return Response.json(report, {
    status: httpStatus,
    headers: { 'Cache-Control': 'no-store' },
  });
};
