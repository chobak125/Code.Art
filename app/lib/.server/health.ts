import { ensureDatabaseReady, isDatabaseConfigured, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';

export interface HealthReport {
  status: 'healthy' | 'degraded';
  timestamp: string;
  database: 'connected' | 'not_configured' | 'error';
  runtimeBackend: 'docker' | 'webcontainer';
}

export async function evaluateHealthStatus(env?: RuntimeEnv): Promise<{ report: HealthReport; httpStatus: number }> {
  const runtimeRaw = resolveEnvVar('CODEART_RUNTIME_BACKEND', env)?.trim().toLowerCase();
  const runtimeBackend = runtimeRaw === 'docker' ? 'docker' : 'webcontainer';
  const dbConfigured = isDatabaseConfigured(env);

  if (!dbConfigured) {
    return {
      httpStatus: 200,
      report: {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        database: 'not_configured',
        runtimeBackend,
      },
    };
  }

  try {
    const db = await ensureDatabaseReady(env);
    await db.query('SELECT 1 AS ok');

    return {
      httpStatus: 200,
      report: {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        database: 'connected',
        runtimeBackend,
      },
    };
  } catch {
    return {
      httpStatus: 503,
      report: {
        status: 'degraded',
        timestamp: new Date().toISOString(),
        database: 'error',
        runtimeBackend,
      },
    };
  }
}
