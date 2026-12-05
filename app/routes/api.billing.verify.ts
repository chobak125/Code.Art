import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { getSessionFromRequest } from '~/lib/.server/auth/session';
import { BillingError } from '~/lib/.server/billing/credits';
import { verifyZarinpalPaymentOrder } from '~/lib/.server/billing/zarinpal';
import { isDatabaseConfigured, type RuntimeEnv } from '~/lib/.server/db/client';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const url = new URL(request.url);
  const authority = url.searchParams.get('Authority');
  const status = url.searchParams.get('Status');

  if (!authority) {
    return Response.json({ error: true, message: 'کد رهگیری پرداخت ارسال نشده است.' }, { status: 400 });
  }

  const session = await getSessionFromRequest(request, env);

  try {
    const result = await verifyZarinpalPaymentOrder(
      {
        authority,
        status,
        userId: session?.user.id,
      },
      env,
    );

    return Response.json(result);
  } catch (error) {
    if (error instanceof BillingError) {
      return Response.json({ error: true, code: error.code, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در تایید پرداخت' },
      { status: 500 },
    );
  }
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;

  if (!isDatabaseConfigured(env)) {
    return Response.json({ error: true, message: 'پایگاه داده پیکربندی نشده است.' }, { status: 503 });
  }

  const session = await getSessionFromRequest(request, env);

  try {
    const body = (await readJsonBody(request, { maxBytes: 16 * 1024 })) as {
      authority?: string;
      status?: string;
    };

    if (!body?.authority) {
      return Response.json({ error: true, message: 'کد رهگیری پرداخت ارسال نشده است.' }, { status: 400 });
    }

    const result = await verifyZarinpalPaymentOrder(
      {
        authority: body.authority,
        status: body.status,
        userId: session?.user.id,
      },
      env,
    );

    return Response.json(result);
  } catch (error) {
    if (error instanceof BillingError) {
      return Response.json({ error: true, code: error.code, message: error.message }, { status: error.status });
    }

    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در تایید پرداخت' },
      { status: 500 },
    );
  }
}
