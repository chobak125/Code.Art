import type { ActionFunctionArgs } from 'react-router';
import { z } from 'zod';
import { readJsonBody } from '~/lib/.server/api/read-body';
import {
  createWebCodexStream,
  getServerCodexStatus,
  readWorkspaceFilesSnapshot,
  runServerCodexQuickCompletion,
} from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { parseNanoClassifierVerdict, routeTaskHybrid } from '~/lib/.server/llm/hybrid-model-router';
import { normalizeCanonicalRequest } from '~/lib/.server/orchestration/canonical-request';
import { loadExecutionRun } from '~/lib/.server/orchestration/run-journal';
import { listRulesAndSkills } from '~/lib/.server/rules-skills/store';
import { resolveWorkspaceOwner } from '~/lib/.server/runtime/workspace-auth';
import { getWorkspaceHostDir } from '~/lib/.server/runtime/workspace-paths';
import { buildCodexOrchestratedPrompt } from '~/lib/desktop/codex-protocol';
import { AUTO_MODEL_ID } from '~/lib/modules/llm/model-router';
import { replayExecutionEvents } from '~/lib/orchestrator/execution-product-contract';
import { resolveUnifiedStarterFiles } from '~/lib/orchestrator/unified-build-pipeline';
import { compileRulesAndSkillsPrompt, type RuleSkillItem } from '~/lib/rules-skills/types';

const codexChatSchema = z.object({
  runId: z.string().trim().min(8).max(160).optional(),
  afterSequence: z.number().int().min(0).optional().default(0),
  prompt: z.string().trim().min(1).max(200_000),
  model: z.string().trim().max(120).optional().default('codex-auto'),
  provider: z.string().trim().max(120).optional(),
  workspaceId: z.string().trim().min(1).max(80).optional().default('default'),
  chatMode: z.enum(['build', 'discuss']).optional().default('build'),
  designDirectionBlock: z.string().max(4000).optional(),
  projectId: z.string().max(120).optional(),
  internalDbActive: z.boolean().optional(),
  webSearchEnabled: z.boolean().optional().default(true),
  conversationHistory: z
    .array(
      z.object({
        role: z.string().max(32),
        text: z.string().max(80_000),
      }),
    )
    .max(200)
    .optional(),
  rulesSkills: z.array(z.any()).max(100).optional(),
  filesSnapshot: z
    .array(
      z.object({
        relativePath: z.string().min(1).max(400),
        content: z.string().max(400_000),
      }),
    )
    .max(120)
    .optional(),
  images: z
    .array(
      z.object({
        label: z.string().min(1).max(120),
        dataUrl: z.string().min(30).max(2_500_000),
      }),
    )
    .max(4)
    .optional(),
  capabilities: z.record(z.string().max(64), z.boolean()).optional(),
  canonicalRequest: z
    .looseObject({
      version: z.literal(1),
      prompt: z.string().max(200_000).optional(),
      model: z.string().max(120).optional(),
      provider: z.string().max(120).optional(),
      mode: z.enum(['build', 'discuss']).optional(),
      projectId: z.string().max(120).optional(),
      workspaceId: z.string().max(120).optional(),
      conversation: z
        .array(z.object({ role: z.string().max(32), text: z.string().max(80_000) }))
        .max(200)
        .optional(),
      rulesSkills: z.array(z.unknown()).max(100).optional(),
      images: z.array(z.unknown()).max(4).optional(),
      capabilities: z.record(z.string().max(64), z.boolean()).optional(),
    })
    .optional(),
});

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return Response.json({ error: true, message: 'متد مجاز نیست' }, { status: 405 });
  }

  const env = context.cloudflare?.env as RuntimeEnv | undefined;
  const owner = await resolveWorkspaceOwner(request, env);

  if (owner instanceof Response) {
    return owner;
  }

  const status = await getServerCodexStatus(owner.ownerKey, env);

  if (!status.installed) {
    return Response.json({ error: true, code: 'codex_not_installed', message: status.hintFa }, { status: 400 });
  }

  if (!status.loggedIn) {
    return Response.json({ error: true, code: 'codex_not_logged_in', message: status.hintFa }, { status: 401 });
  }

  let parsedBody: z.infer<typeof codexChatSchema>;

  try {
    const raw = await readJsonBody(request, { maxBytes: 4 * 1024 * 1024 });
    const parsed = codexChatSchema.safeParse(raw);

    if (!parsed.success) {
      return Response.json({ error: true, message: 'متن پیام یا پارامترها نامعتبر است.' }, { status: 400 });
    }

    const canonical = normalizeCanonicalRequest({ ...parsed.data, prompt: parsed.data.prompt });
    parsedBody = {
      ...parsed.data,
      prompt: canonical.prompt,
      model: canonical.model,
      provider: canonical.provider,
      capabilities: canonical.capabilities as Record<string, boolean>,
      workspaceId: canonical.workspaceId,
      projectId: canonical.projectId,
      chatMode: canonical.mode,
    };
  } catch (error) {
    return Response.json(
      { error: true, message: error instanceof Error ? error.message : 'خطا در خواندن درخواست' },
      { status: 400 },
    );
  }

  if (parsedBody.runId) {
    const existingRun = await loadExecutionRun(owner.ownerKey, parsedBody.runId, env);

    if (existingRun) {
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const event of replayExecutionEvents(existingRun, parsedBody.afterSequence)) {
            controller.enqueue(
              encoder.encode(`${JSON.stringify({ type: 'contract', runId: parsedBody.runId, event })}\n`),
            );
          }
          controller.close();
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-CodeArt-Run-Id': parsedBody.runId,
        },
      });
    }
  }

  const rulesProjectId = parsedBody.projectId?.trim() || parsedBody.workspaceId || 'default';

  const storedRules = await listRulesAndSkills(owner.ownerKey, rulesProjectId, env).catch(() => [] as RuleSkillItem[]);
  const effectiveRules = storedRules.length > 0 ? storedRules : ((parsedBody.rulesSkills ?? []) as RuleSkillItem[]);

  const compiledRulesPrompt = compileRulesAndSkillsPrompt({
    items: effectiveRules,
    projectId: rulesProjectId,
    userMessage: parsedBody.prompt,
  });

  // Atomic server-side starter seeding (eliminates browser navigation / workbenchStore.reset() races)
  const workspaceDir = getWorkspaceHostDir(owner.ownerKey, parsedBody.workspaceId, env);
  const diskSnapshot = await readWorkspaceFilesSnapshot(workspaceDir).catch(() => []);

  const combinedExistingPaths = [
    ...new Set([
      ...(parsedBody.filesSnapshot?.map((f) => f.relativePath) ?? []),
      ...diskSnapshot.map((f) => f.relativePath),
    ]),
  ];

  const effectiveFilesSnapshot = parsedBody.filesSnapshot ? [...parsedBody.filesSnapshot] : [];

  const starterPlan = await resolveUnifiedStarterFiles({
    existingFilePaths: combinedExistingPaths,
    userPrompt: parsedBody.prompt,
    chatMode: parsedBody.chatMode,
  });

  if (starterPlan.shouldSeed && starterPlan.files.length > 0) {
    const existingSet = new Set(combinedExistingPaths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, '')));

    for (const starterFile of starterPlan.files) {
      if (!existingSet.has(starterFile.path)) {
        effectiveFilesSnapshot.push({
          relativePath: starterFile.path,
          content: starterFile.content,
        });
      }
    }
  }

  const effectiveFilePaths = [
    ...new Set([...combinedExistingPaths, ...effectiveFilesSnapshot.map((f) => f.relativePath)]),
  ];

  const fullPrompt = buildCodexOrchestratedPrompt({
    chatMode: parsedBody.chatMode,
    userPrompt: parsedBody.prompt,
    conversationTurns: parsedBody.conversationHistory,
    rulesAndSkillsPrompt: compiledRulesPrompt,
    existingFilePaths: effectiveFilePaths,
    internalDbActive: parsedBody.internalDbActive ?? false,
    hasCliWebBridge: parsedBody.webSearchEnabled !== false,
    designDirectionBlock: parsedBody.designDirectionBlock,
  });

  const autoHealMatch = parsedBody.prompt.match(/ATTEMPT\s+(\d+)\//i);
  const autoHealAttempt = autoHealMatch ? Number(autoHealMatch[1]) : undefined;

  const routedModel = await routeTaskHybrid({
    requestedModel: parsedBody.model === AUTO_MODEL_ID ? 'codex-auto' : parsedBody.model,
    availableModels: status.models ?? [],
    prompt: parsedBody.prompt,
    chatMode: parsedBody.chatMode,
    existingFileCount: combinedExistingPaths.length,
    isAutoHeal: Boolean(autoHealAttempt),
    autoHealAttempt,
    classifierTimeoutMs: 3_500,
    nanoClassifier: async (classifierPrompt, lightModel) => {
      const raw = await runServerCodexQuickCompletion({
        ownerKey: owner.ownerKey,
        prompt: classifierPrompt,
        model: lightModel,
        env,
        timeoutMs: 3_200,
        retries: 0,
      });

      return raw ? parseNanoClassifierVerdict(raw) : null;
    },
  });

  const stream = await createWebCodexStream({
    ownerKey: owner.ownerKey,
    workspaceId: parsedBody.workspaceId,
    prompt: fullPrompt,
    model: routedModel.model,
    provider: parsedBody.provider,
    capabilities: parsedBody.capabilities,
    chatMode: parsedBody.chatMode,
    filesSnapshot: effectiveFilesSnapshot.length > 0 ? effectiveFilesSnapshot : undefined,
    images: parsedBody.images,
    env,
    signal: request.signal,
    runId: parsedBody.runId,
    afterSequence: parsedBody.afterSequence,
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}
