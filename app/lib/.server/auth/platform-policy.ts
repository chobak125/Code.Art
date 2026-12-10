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
  hasActiveSubscription: boolean;
  personalApiEntitled: boolean;
  codexEntitled: boolean;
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
  entitlements?: { hasActiveSubscription?: boolean; personalApi?: boolean; codex?: boolean },
): PlatformAccessPolicy {
  const databaseConfigured = isDatabaseConfigured(env);
  const billingMode = getBillingMode(env);
  const billingEnforced = databaseConfigured && billingMode === 'credits';

  const isElectronHeader = request.headers.get('x-codeart-client')?.trim().toLowerCase() === 'electron';
  const clientType: ClientType = session?.clientType || (isElectronHeader ? 'desktop' : 'web');
  const user: PublicUser | null = session?.user ?? null;
  const isAdmin = user?.role === 'admin';
  const allowDesktopByok = resolveEnvVar('CODEART_ALLOW_DESKTOP_BYOK', env)?.trim().toLowerCase() !== 'false';
  const allowWebByok = resolveEnvVar('CODEART_ALLOW_WEB_BYOK', env)?.trim().toLowerCase() !== 'false';

  /*
   * Personal API key entry (BYOK) rules:
   * 1. When billing is NOT enforced (open mode / no DB), BYOK works as before.
   * 2. Admins always have direct access and can use BYOK or server keys.
   * 3. Authenticated Desktop Electron users and authenticated Web users can enter
   *    their own personal API keys (billing automatically runs in zero-credit `byok` mode),
   *    or leave them empty to spend credits on server-managed Admin API keys.
   * 4. Set CODEART_ALLOW_WEB_BYOK=false to restrict web clients strictly to server keys.
   */
  const clientAllowsByok =
    Boolean(session) && ((clientType === 'desktop' && allowDesktopByok) || (clientType === 'web' && allowWebByok));
  const canUsePersonalApiKeys =
    !billingEnforced ||
    isAdmin ||
    (clientAllowsByok && (entitlements === undefined || Boolean(entitlements.personalApi)));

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
    hasActiveSubscription: Boolean(entitlements?.hasActiveSubscription),
    personalApiEntitled: Boolean(entitlements?.personalApi),
    codexEntitled: Boolean(entitlements?.codex),
  };
}
