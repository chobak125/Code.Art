import type { AuthSessionContext } from './session';
import { isDatabaseConfigured, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import type { ClientType, PublicUser } from '~/lib/.server/db/types';

export type BillingMode = 'credits' | 'open';

export interface PlatformAccessPolicy {
  databaseConfigured: boolean;
  billingMode: BillingMode;
  billingEnforced: boolean;
  authenticated: boolean;
  isAdmin: boolean;
  clientType: ClientType;
  canUsePersonalApiKeys: boolean;
  creditsExempt: boolean;
}

export function getBillingMode(env?: RuntimeEnv): BillingMode {
  const configured = resolveEnvVar('CODEART_BILLING_MODE', env)?.trim().toLowerCase();

  if (configured === 'open') {
    return 'open';
  }

  return 'credits';
}

export function resolvePlatformPolicy(
  session: AuthSessionContext | null,
  request: Request,
  env?: RuntimeEnv,
): PlatformAccessPolicy {
  const databaseConfigured = isDatabaseConfigured(env);
  const billingMode = getBillingMode(env);
  const billingEnforced = databaseConfigured && billingMode === 'credits';

  const isElectronHeader = request.headers.get('x-codeart-client')?.trim().toLowerCase() === 'electron';
  const clientType: ClientType = session?.clientType || (isElectronHeader ? 'desktop' : 'web');
  const user: PublicUser | null = session?.user ?? null;
  const isAdmin = user?.role === 'admin';
  const allowDesktopByok = resolveEnvVar('CODEART_ALLOW_DESKTOP_BYOK', env)?.trim().toLowerCase() !== 'false';

  /*
   * Personal API key entry (BYOK) rules:
   * 1. When billing is NOT enforced (open mode / no DB), BYOK works as before.
   * 2. Admins always have direct access and can optionally use BYOK.
   * 3. Desktop Electron clients with an explicit desktop session can use BYOK.
   * 4. Regular Web users in subscription/credits mode use server-managed API keys only.
   */
  const canUsePersonalApiKeys =
    !billingEnforced || isAdmin || (clientType === 'desktop' && Boolean(session) && allowDesktopByok);

  const creditsExempt = !billingEnforced || isAdmin;

  return {
    databaseConfigured,
    billingMode,
    billingEnforced,
    authenticated: Boolean(session),
    isAdmin,
    clientType,
    canUsePersonalApiKeys,
    creditsExempt,
  };
}
