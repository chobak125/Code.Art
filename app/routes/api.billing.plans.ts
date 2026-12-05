import type { LoaderFunctionArgs } from 'react-router';
import { listActivePlans } from '~/lib/.server/billing/credits';
import { TOPUP_PACKS } from '~/lib/.server/billing/pricing';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';

export async function loader({ context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({
      databaseConfigured: false,
      plans: [],
      topupPacks: TOPUP_PACKS,
    });
  }

  const plans = await listActivePlans(env);

  return Response.json({
    databaseConfigured: true,
    plans: plans.map((p) => ({
      id: p.id,
      slug: p.slug,
      nameFa: p.name_fa,
      descriptionFa: p.description_fa,
      priceRials: Number(p.price_rials),
      monthlyCredits: Number(p.monthly_credits),
      durationDays: Number(p.duration_days),
      features: Array.isArray(p.features_json) ? p.features_json : [],
      sortOrder: Number(p.sort_order),
    })),
    topupPacks: TOPUP_PACKS,
  });
}
