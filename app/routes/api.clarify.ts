import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  buildSmartDiscoveryPlan,
  type DiscoveryPlan,
  type DiscoveryQuestion,
} from '~/lib/orchestrator/smart-discovery';
import { withSecurity } from '~/lib/security';

export type { DiscoveryPlan, DiscoveryQuestion };
export { buildSmartDiscoveryPlan };

const clarifySchema = z.object({
  prompt: z.string().trim().min(1).max(20_000),
});

export const action = withSecurity(clarifyAction, {
  allowedMethods: ['POST'],
});

async function clarifyAction({ request }: ActionFunctionArgs) {
  try {
    const raw = await readJsonBody(request, { maxBytes: 64 * 1024 });
    const parsed = clarifySchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ needsClarification: false, understanding: '', questions: [] }, { status: 400 });
    }

    const plan = buildSmartDiscoveryPlan(parsed.data.prompt);

    return Response.json(plan);
  } catch {
    return Response.json({ needsClarification: false, understanding: '', questions: [] }, { status: 200 });
  }
}
