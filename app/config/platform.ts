export const PLATFORM_CONFIG = {
  name: 'CodeArt',
  tagline: 'CodeArt — دستیار هوشمند توسعه وب و اپلیکیشن',
  desktopAppId: 'ai.codeart.desktop',
  userAgent: 'CodeArt',
  supportEmail: 'support@codeart.local',
  features: {
    /**
     * External cloud services (Netlify, Vercel, Browser Use Cloud)
     * are disabled in v1 in favor of self-hosted server infrastructure.
     * The CodeArt Internal Project Database is not an external connector.
     */
    externalCloudConnectors: {
      github: true,
      gitlab: true,
      vercel: false,
      netlify: false,
      browserUseCloud: false,
    },
    externalDeployments: {
      github: true,
      gitlab: true,
      vercel: false,
      netlify: false,
    },
    remoteUpdateCheck: false,
  },
} as const;

export type PlatformConnectorKey = keyof typeof PLATFORM_CONFIG.features.externalCloudConnectors;

export function isConnectorEnabledInPlatform(connector: PlatformConnectorKey): boolean {
  return PLATFORM_CONFIG.features.externalCloudConnectors[connector];
}

export function disabledCloudRouteResponse(serviceName: string): Response {
  return Response.json(
    {
      error: `سرویس کلاد خارجی (${serviceName}) در نسخه ۱ CodeArt غیرفعال است.`,
      code: 'EXTERNAL_CLOUD_DISABLED',
    },
    { status: 403 },
  );
}
