import type { UIMessage } from 'ai';
import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { toApiErrorResponse } from '~/lib/.server/api/errors';
import { readJsonBody } from '~/lib/.server/api/read-body';
import { prepareGuardedLlmExecution } from '~/lib/.server/billing/request-guard';
import { createWebCodexStream, getServerCodexStatus } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { streamText } from '~/lib/.server/llm/stream-text';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import type { CodexEvent } from '~/lib/desktop/codex-client';
import { createMessage } from '~/lib/persistence/messageMigration';

const generateSchema = z.object({
  kind: z.enum(['rule', 'skill']),
  scope: z.enum(['account', 'project']).default('project'),
  goal: z.string().trim().min(3, 'لطفاً توضیح کوتاهی از هدف بنویسید.').max(2000),
  provider: z.string().trim().min(1).max(100),
  model: z.string().trim().min(1).max(160),
});

function buildGeneratorPrompt(kind: 'rule' | 'skill', scope: 'account' | 'project', goal: string): string {
  const kindFa = kind === 'rule' ? 'Rule (قانون دائمی کدنویسی/طراحی)' : 'Skill (مهارت تخصصی اجرایی)';
  const scopeFa = scope === 'account' ? 'سطح اکانت (همه پروژه‌ها)' : 'سطح این پروژه';

  return `You are an expert AI Architect designing a production-grade ${kindFa} for scope "${scopeFa}".
User goal:
"""
${goal}
"""

Respond ONLY with a single valid JSON object (no markdown fences, no commentary) with these exact keys:
{
  "name": "Short clear title in natural Persian (3-8 words)",
  "description": "Concise Persian sentence explaining when/why to apply this (used as trigger description for skills)",
  "content": "Detailed, actionable Markdown instructions & checklist in clear Persian (plus English technical terms where needed) for the coding AI to follow strictly.",
  "alwaysApply": ${kind === 'rule' ? 'true' : 'false'}
}`;
}

function extractGeneratedJson(rawText: string, kind: 'rule' | 'skill', goal: string) {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const jsonSlice = firstBrace >= 0 && lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate;

  try {
    const parsed = JSON.parse(jsonSlice) as Partial<{
      name: string;
      description: string;
      content: string;
      alwaysApply: boolean;
    }>;

    if (parsed.name && parsed.content) {
      return {
        name: String(parsed.name).trim(),
        description: String(parsed.description || '').trim(),
        content: String(parsed.content).trim(),
        alwaysApply: typeof parsed.alwaysApply === 'boolean' ? parsed.alwaysApply : kind === 'rule',
      };
    }
  } catch {
    /* fallback below */
  }

  return {
    name: goal.slice(0, 60).trim(),
    description: goal.slice(0, 180).trim(),
    content: trimmed || goal,
    alwaysApply: kind === 'rule',
  };
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست.' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  let parsedBody: z.infer<typeof generateSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 32 * 1024 });
    const parsed = generateSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json(
        { error: true, message: parsed.error.issues[0]?.message || 'اطلاعات نامعتبر است.' },
        { status: 400 },
      );
    }

    parsedBody = parsed.data;
  } catch (error) {
    return toApiErrorResponse(error);
  }

  const { kind, scope, goal, provider, model } = parsedBody;
  const generatorPrompt = buildGeneratorPrompt(kind, scope, goal);

  if (provider === 'CodexCLI') {
    const status = await getServerCodexStatus(owner.ownerKey, env);

    if (!status.installed || !status.loggedIn) {
      return Response.json(
        { error: true, message: 'برای تولید با Codex CLI ابتدا اکانت ChatGPT خود را متصل کنید.' },
        { status: 401 },
      );
    }

    const stream = await createWebCodexStream({
      ownerKey: owner.ownerKey,
      workspaceId: 'default',
      prompt: generatorPrompt,
      model,
      chatMode: 'discuss',
      env,
      signal: request.signal,
    });

    const reader = stream.getReader();
    const decoder = new TextDecoder();

    let lineBuf = '';
    let collectedText = '';

    while (true) {
      const { value, done } = await reader.read();

      if (done) {
        break;
      }

      lineBuf += decoder.decode(value, { stream: true });

      const lines = lineBuf.split(/\r?\n/);
      lineBuf = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.trim()) {
          continue;
        }

        try {
          const evt = JSON.parse(line.trim()) as CodexEvent;

          if (evt.type === 'chunk' && evt.text) {
            collectedText += (collectedText ? '\n' : '') + evt.text;
          } else if (evt.type === 'error' && evt.text) {
            return Response.json({ error: true, message: evt.text }, { status: 500 });
          }
        } catch {
          /* ignore */
        }
      }
    }

    return Response.json({ ok: true, draft: extractGeneratedJson(collectedText, kind, goal) });
  }

  const guard = await prepareGuardedLlmExecution({
    request,
    env,
    provider,
    model,
    estimatedPromptChars: generatorPrompt.length,
    maxSteps: 1,
  });

  if (guard instanceof Response) {
    return guard;
  }

  try {
    const result = await streamText({
      messages: [
        createMessage({
          role: 'user',
          text: `[Model: ${model}]\n\n[Provider: ${provider}]\n\n${generatorPrompt}`,
        }) as unknown as Omit<UIMessage, 'id'>,
      ],
      env: guard.serverEnv as any,
      apiKeys: guard.apiKeys,
      providerSettings: guard.providerSettings,
      options: {
        onFinish: async (resp) => {
          await guard.settle({
            promptTokens: Number((resp.usage as any)?.inputTokens || 0),
            completionTokens: Number((resp.usage as any)?.outputTokens || 0),
            totalTokens: Number(resp.usage?.totalTokens || 0),
          });
        },
      },
    });

    const fullText = await result.text;

    return Response.json({ ok: true, draft: extractGeneratedJson(fullText, kind, goal) });
  } catch (error) {
    await guard.settle({ promptTokens: 0, completionTokens: 0, totalTokens: 0, failed: true });
    return toApiErrorResponse(error);
  }
}
