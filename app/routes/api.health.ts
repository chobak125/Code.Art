import type { LoaderFunctionArgs } from 'react-router';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { evaluateHealthStatus } from '~/lib/.server/health';

export const loader = async ({ context }: LoaderFunctionArgs) => {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const { report, httpStatus } = await evaluateHealthStatus(env);

  return Response.json(report, { status: httpStatus });
};
