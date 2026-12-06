import type { UIMessage } from 'ai';
import type { ActionFunctionArgs } from 'react-router';
import { ApiError, toApiErrorResponse, toMissingCredentialError } from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { REQUEST_LIMITS, enhancerRequestSchema, parseBody } from '~/lib/.server/api/schemas';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { streamText } from '~/lib/.server/llm/stream-text';
import { createMessage } from '~/lib/persistence/messageMigration';
import { stripIndents } from '~/utils/stripIndent';

const RATE_LIMIT_STREAM_MARKER = '\u0000bolt-prompt-enhancer-rate-limited\u0000';

function isRateLimitError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const statusCode = 'statusCode' in error ? error.statusCode : undefined;
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';

  return statusCode === 429 || /rate limit|too many requests|\b429\b/i.test(message);
}

export async function action(args: ActionFunctionArgs) {
  return enhancerAction(args);
}

async function enhancerAction({ context, request }: ActionFunctionArgs) {
  /*
   * `provider` used to be destructured from an unvalidated body, so `{ provider: {} }`
   * threw a TypeError reading `.name` and surfaced as a 500. Validated up front now.
   */
  let body;

  try {
    const rawBody = await readJsonBody(request, { maxBytes: REQUEST_LIMITS.MAX_LLMCALL_BODY_BYTES });

    body = parseBody(enhancerRequestSchema, rawBody, 'enhancer');
  } catch (error) {
    return toApiErrorResponse(error);
  }

  const { message, model } = body;
  const providerName = body.provider.name;

  const guard = await prepareGuardedLlmExecution({
    request,
    env: context.cloudflare?.env as any,
    provider: providerName,
    model,
    estimatedPromptChars: message.length,
    maxSteps: 1,
  });

  if (guard instanceof Response) {
    return guard;
  }

  const { apiKeys, providerSettings, serverEnv } = guard;

  try {
    const result = await streamText({
      messages: [
        createMessage({
          role: 'user',
          text:
            `[Model: ${model}]\n\n[Provider: ${providerName}]\n\n` +
            stripIndents`
            You are a professional prompt engineer specializing in crafting precise, effective prompts.
            Your task is to enhance prompts by making them more specific, actionable, and effective.

            I want you to improve the user prompt that is wrapped in \`<original_prompt>\` tags.

            For valid prompts:
            - Make instructions explicit and unambiguous
            - Add relevant context and constraints
            - Remove redundant information
            - Maintain the core intent
            - Ensure the prompt is self-contained
            - Use professional language

            For invalid or unclear prompts:
            - Respond with clear, professional guidance
            - Keep responses concise and actionable
            - Maintain a helpful, constructive tone
            - Focus on what the user should provide
            - Use a standard template for consistency

            IMPORTANT: Your response must ONLY contain the enhanced prompt text.
            Do not include any explanations, metadata, or wrapper tags.

            <original_prompt>
              ${message}
            </original_prompt>
          `,
        }) as unknown as Omit<UIMessage, 'id'>,
      ],
      env: serverEnv as any,
      apiKeys,
      providerSettings,
      options: {
        system:
          'You are a senior software principal architect, you should help the user analyse the user query and enrich it with the necessary context and constraints to make it more specific, actionable, and effective. You should also ensure that the prompt is self-contained and uses professional language. Your response should ONLY contain the enhanced prompt text. Do not include any explanations, metadata, or wrapper tags.',
        onFinish: async (resp) => {
          await guard.settle({
            promptTokens: Number((resp.usage as any)?.inputTokens || 0),
            completionTokens: Number((resp.usage as any)?.outputTokens || 0),
            totalTokens: Number(resp.usage?.totalTokens || 0),
          });
        },

        /*
         * onError: (event) => {
         *   throw new Response(null, {
         *     status: 500,
         *     statusText: 'Internal Server Error',
         *   });
         * }
         */
      },
    });

    const reader = result.fullStream.getReader();
    const encoder = new TextEncoder();

    const textStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          for (;;) {
            const { done, value } = await reader.read();

            if (done) {
              controller.close();
              return;
            }

            if (value.type === 'text-delta') {
              controller.enqueue(encoder.encode(value.text));
            } else if (value.type === 'error' && isRateLimitError(value.error)) {
              controller.enqueue(encoder.encode(RATE_LIMIT_STREAM_MARKER));
              controller.close();
              await reader.cancel();

              return;
            }
          }
        } catch (error) {
          controller.error(error);
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    });

    return new Response(textStream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        Connection: 'keep-alive',
        'Cache-Control': 'no-cache',
      },
    });
  } catch (error: unknown) {
    await guard.settle({ promptTokens: 0, completionTokens: 0, totalTokens: 0, failed: true });

    if (isRateLimitError(error)) {
      return toApiErrorResponse(
        new ApiError('درخواست بهبود پرامپت به محدودیت نرخ (Rate Limit) برخورد کرد. لطفاً کمی بعد دوباره تلاش کنید.', {
          status: 429,
          code: 'rate_limited',
          isRetryable: true,
          provider: providerName,
          cause: error,
        }),
        providerName,
      );
    }

    if (error instanceof Error && error.message?.includes('API key')) {
      return toApiErrorResponse(toMissingCredentialError(providerName, error.message));
    }

    return toApiErrorResponse(error, providerName);
  }
}
