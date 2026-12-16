import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { ensureDatabaseReady, isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';
import {
  destroyProjectDatabase,
  provisionProjectDatabase,
  resumeProjectDatabase,
  suspendProjectDatabase,
  syncDatabaseEnvToWorkspace,
} from '~/lib/.server/runtime/project-db-provisioning';
import { ProjectQuotaExceededError, reserveInfrastructureQuota } from '~/lib/.server/runtime/project-db-quota';
import {
  ProjectDatabaseRegistry,
  toPublicView,
  type ProjectDatabaseInstance,
} from '~/lib/.server/runtime/project-db-registry';
import { isSecretVaultConfigured } from '~/lib/.server/runtime/project-db-secret-vault';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { sanitizeIdSegment } from '~/lib/.server/runtime/workspace-paths';

/**
 * Phase 7 — the project database control surface.
 *
 * The route exposes exactly three things to a browser:
 *
 * - the *public* projection of the caller's own instance (no credential),
 * - the lifecycle events of that instance,
 * - and the result of a provisioning/sync/destroy operation.
 *
 * A DSN, a password or a runtime token never appears in any response.
 */

const actionSchema = z.object({
  workspaceId: z.string().min(1).max(80).default('default'),
  action: z.enum(['provision', 'sync-env', 'deprovision', 'events', 'suspend', 'resume', 'quota']).default('provision'),
});

function toClientSummary(instance: ProjectDatabaseInstance) {
  return toPublicView(instance);
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const configured = isDatabaseConfigured(env) && isSecretVaultConfigured(env);

  if (!configured) {
    return Response.json({
      configured: false,
      vaultConfigured: isSecretVaultConfigured(env),
      database: null,
    });
  }

  const url = new URL(request.url);
  const workspaceId = sanitizeIdSegment(url.searchParams.get('workspaceId') || 'default', 'default');

  try {
    const db = await ensureDatabaseReady(env);
    const registry = new ProjectDatabaseRegistry(db, env);
    const instance = await registry.findByProject(owner.ownerKey, workspaceId);

    return Response.json({
      configured: true,
      vaultConfigured: true,
      database: instance ? toClientSummary(instance) : null,
    });
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در بررسی وضعیت دیتابیس پروژه' },
      { status: 500 },
    );
  }
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST' && request.method !== 'DELETE') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  try {
    const raw = await readJsonBody(request, { maxBytes: 16 * 1024 }).catch(() => ({}));
    const parsed = actionSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'درخواست نامعتبر است.' },
        { status: 400 },
      );
    }

    const { workspaceId, action: op } = parsed.data;
    const projectId = sanitizeIdSegment(workspaceId, 'default');

    if (request.method === 'DELETE' || op === 'deprovision') {
      await destroyProjectDatabase({ ownerKey: owner.ownerKey, projectId, env });

      return Response.json({ ok: true, database: null });
    }

    if (op === 'suspend') {
      const suspended = await suspendProjectDatabase({ ownerKey: owner.ownerKey, projectId, env });

      return Response.json({ ok: true, database: toClientSummary(suspended) });
    }

    if (op === 'resume') {
      const resumed = await resumeProjectDatabase({ ownerKey: owner.ownerKey, projectId, env });

      return Response.json({ ok: true, database: toClientSummary(resumed) });
    }

    if (op === 'quota') {
      const db = await ensureDatabaseReady(env);
      const registry = new ProjectDatabaseRegistry(db, env);
      const instance = await registry.findByProject(owner.ownerKey, projectId);
      const ownedInstances = await registry.countOwnedInstances(owner.ownerKey);

      return Response.json({
        ok: true,
        quota: instance ? instance.quota : null,
        usedMigrations: instance?.quota.usedMigrations ?? 0,
        usedStorageMb: instance?.quota.usedStorageMb ?? 0,
        ownedInstances,
      });
    }

    if (op === 'events') {
      const db = await ensureDatabaseReady(env);
      const registry = new ProjectDatabaseRegistry(db, env);
      const instance = await registry.findByProject(owner.ownerKey, projectId);

      if (!instance) {
        return Response.json({ ok: true, events: [] });
      }

      const events = await registry.listEvents(instance.id);

      return Response.json({ ok: true, events });
    }

    /*
     * The owner must still be inside the infrastructure budget before a new
     * isolated database is created. The check is not a soft warning: when the
     * budget is spent the request is refused.
     */
    await reserveInfrastructureQuota({ ownerKey: owner.ownerKey, env });

    const provisioned = await provisionProjectDatabase({ ownerKey: owner.ownerKey, projectId, env });

    if (op === 'sync-env') {
      await syncDatabaseEnvToWorkspace({
        ownerKey: owner.ownerKey,
        workspaceId: projectId,
        instance: provisioned.instance,
        runtimeToken: provisioned.runtimeToken,
        env,
      });
    }

    return Response.json({ ok: true, database: toClientSummary(provisioned.instance) });
  } catch (error) {
    const code = (error as { code?: string }).code;

    const status =
      error instanceof ProjectQuotaExceededError
        ? 402
        : code === 'database_unavailable'
          ? 503
          : code === 'database_access_denied'
            ? 403
            : 400;

    return Response.json(
      {
        error: true,
        code: code ?? 'database_error',
        message: error instanceof Error ? error.message : 'خطا در عملیات دیتابیس داخلی',
      },
      { status },
    );
  }
}
