import { appendCodexPermissionArgs } from './codex-permission-policy';
import { getCanonicalPromptPolicy } from '~/lib/common/prompts/canonical-prompt-policy';
import { getProductArchitectMandate } from '~/lib/common/prompts/product-architect';
import {
  deriveContextEnvelopeFromTurns,
  truncateToCodePointBudget,
} from '~/lib/orchestrator/canonical-context-contract';
import {
  cleanMessageMarkerPrefix as cleanSharedMessageMarkerPrefix,
  formatCanonicalConversationContext,
  serializeCanonicalRequest as serializeSharedCanonicalRequest,
  type CanonicalRequestPayload,
} from '~/lib/orchestrator/canonical-request-contract';
import { getUnifiedExecutionContractDirective } from '~/lib/orchestrator/execution-contract';
import { detectIsPersianPrompt } from '~/lib/templates/codeart-shadcn-starter';

export type { CanonicalRequestPayload };

export function buildCodexExecArgs(input: {
  prompt?: string;
  model?: string;
  fullAuto?: boolean;
  chatMode?: 'build' | 'discuss';
  useStdin?: boolean;
  workspaceDir?: string;
  bypassSandbox?: boolean;
  imagePaths?: string[];
  canonicalRequest?: CanonicalRequestPayload;
}): string[] {
  const args = ['exec', '--skip-git-repo-check', '--json'];
  const request = input.canonicalRequest;
  const prompt = request?.prompt ?? input.prompt;
  const model = request?.model ?? input.model;
  const chatMode = request?.mode ?? input.chatMode;

  if (input.workspaceDir) {
    args.push('-C', input.workspaceDir);
  }

  if (model && model !== 'codex-auto' && model !== 'auto') {
    args.push('--model', model);
  }

  if (Array.isArray(input.imagePaths)) {
    for (const imgPath of input.imagePaths) {
      if (imgPath) {
        args.push('--image', imgPath);
      }
    }
  }

  if (chatMode === 'discuss' || input.fullAuto !== false) {
    appendCodexPermissionArgs(args, chatMode === 'discuss' ? 'discuss' : 'build');
  }

  if (input.useStdin || !prompt) {
    args.push('-');
  } else {
    args.push(serializeSharedCanonicalRequest({ request: request ?? { version: 1, prompt } }));
  }

  return args;
}

export function extractTextFromCodexJsonLine(line: string): {
  kind: 'text' | 'command' | 'file' | 'status' | 'raw';
  text: string;
} | null {
  const trimmed = line.trim();

  if (!trimmed) {
    return null;
  }

  if (!trimmed.startsWith('{')) {
    return { kind: 'raw', text: trimmed };
  }

  try {
    const evt = JSON.parse(trimmed) as Record<string, unknown>;
    const evtType = String(evt.type || '');

    if (evtType === 'item.completed' || evtType === 'item.updated' || evtType === 'message') {
      const item = (evt.item as Record<string, unknown> | undefined) ?? evt;
      const itemType = String(item.type || '');
      const text = typeof item.text === 'string' ? item.text : '';

      if ((itemType === 'agent_message' || itemType === 'assistant_message' || itemType === 'message') && text) {
        return { kind: 'text', text };
      }

      if (itemType === 'command_execution') {
        const cmd = String(item.command || '');
        const out = String(item.aggregated_output || '');

        return { kind: 'command', text: `$ ${cmd}${out ? `\n${out}` : ''}` };
      }

      if (itemType === 'file_change') {
        return { kind: 'file', text: JSON.stringify(item.changes || item) };
      }
    }

    if (typeof evt.message === 'string' && evt.message) {
      return { kind: 'text', text: evt.message };
    }

    if (evtType === 'error' && typeof evt.error === 'string') {
      return { kind: 'status', text: evt.error };
    }

    return null;
  } catch {
    return { kind: 'raw', text: trimmed };
  }
}

export interface CodexAgentEvent {
  name: 'agent_plan' | 'agent_complete';
  payload: Record<string, unknown>;
  state: 'call' | 'result';
}

/** Maps Codex's tool JSONL into the canonical execution signals. */
export function extractCodexAgentEvent(line: string): CodexAgentEvent | null {
  const trimmed = line.trim();

  if (!trimmed.startsWith('{')) {
    return null;
  }

  try {
    const event = JSON.parse(trimmed) as Record<string, unknown>;
    const item = (event.item as Record<string, unknown> | undefined) ?? event;
    const itemType = String(item.type || event.type || '');
    const name = String(item.name || item.tool_name || event.name || '');
    const isAgentTool = name === 'agent_plan' || name === 'agent_complete';

    if (!isAgentTool) {
      return null;
    }

    const rawPayload = item.arguments ?? item.input ?? event.arguments ?? event.input ?? item.output ?? event.output;

    let payload: Record<string, unknown> = {};

    if (typeof rawPayload === 'string') {
      const parsed = JSON.parse(rawPayload) as unknown;

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
      payload = rawPayload as Record<string, unknown>;
    }

    const state = /output|result|completed$/.test(`${itemType} ${String(event.type || '')}`) ? 'result' : 'call';

    return { name: name as CodexAgentEvent['name'], payload, state };
  } catch {
    return null;
  }
}

export interface CodexProgressEvent {
  label: string;
  status: 'in-progress' | 'complete';
  message: string;
  fileChanged?: boolean;
  kind?: 'thinking' | 'read' | 'edit' | 'command' | 'audit' | 'info';
  filePath?: string;
  addedLines?: number;
  removedLines?: number;
  diffPreview?: string;
  detail?: string;
}

function summarizeShellCommandHuman(rawCmd: string): {
  kind: 'read' | 'edit' | 'audit' | 'info' | 'command';
  inProgress: string;
  complete: string;
  filePath?: string;
} {
  // Strip outer PowerShell / bash / cmd wrappers so users never see ugly pwsh.exe paths
  const inner = rawCmd
    .replace(/^["']?(?:[A-Za-z]:\\[^"']*\\)?(?:pwsh|powershell)(?:\.exe)?["']?\s+(?:-[A-Za-z]+\s+)*/i, '')
    .replace(/^["']?(?:\/bin\/)?(?:ba|z)?sh["']?\s+-[a-z]+\s+/i, '')
    .replace(/^['"]|['"]$/g, '')
    .trim();

  const fileMatch = inner.match(/([A-Za-z0-9_./\\-]+\.(?:tsx?|jsx?|css|scss|html|json|md))\b/);
  const shortFile = fileMatch ? fileMatch[1].replace(/\\/g, '/').split('/').slice(-2).join('/') : undefined;

  if (/\b(?:tsc|typecheck)\b/i.test(inner)) {
    return { kind: 'audit', inProgress: 'در حال بررسی خطاهای TypeScript...', complete: 'بررسی TypeScript انجام شد' };
  }

  if (/\b(?:vite\s+build|npm\s+run\s+build)\b/i.test(inner)) {
    return { kind: 'audit', inProgress: 'در حال تست بیلد پروژه...', complete: 'بیلد پروژه با موفقیت بررسی شد' };
  }

  if (/\bcodeart-web\b/i.test(inner)) {
    return { kind: 'info', inProgress: 'در حال جستجو در وب و مستندات زنده...', complete: 'اطلاعات وب دریافت شد' };
  }

  if (/\b(?:Get-Content|cat|head|tail|sed\s+-n|type)\b/i.test(inner) && shortFile) {
    return {
      kind: 'read',
      filePath: shortFile,
      inProgress: `در حال خواندن فایل ${shortFile}`,
      complete: `خواندن فایل ${shortFile}`,
    };
  }

  if (/\b(?:Get-ChildItem|ls|dir|find|rg\s+--files|tree)\b/i.test(inner)) {
    return {
      kind: 'read',
      inProgress: 'در حال بررسی ساختار فایل‌های پروژه...',
      complete: 'ساختار فایل‌های پروژه بررسی شد',
    };
  }

  if (/\b(?:rg|grep|Select-String)\b/i.test(inner)) {
    return {
      kind: 'read',
      inProgress: 'در حال جستجو در کدهای پروژه...',
      complete: 'جستجو در کدهای پروژه انجام شد',
    };
  }

  if (/\b(?:Set-Content|Out-File|New-Item|mkdir|Remove-Item)\b/i.test(inner) && shortFile) {
    return {
      kind: 'edit',
      filePath: shortFile,
      inProgress: `در حال ویرایش ${shortFile}`,
      complete: `ویرایش فایل ${shortFile}`,
    };
  }

  const cleanShort = inner.length > 44 ? truncateToCodePointBudget(inner, 44) : inner;

  return {
    kind: 'command',
    inProgress: `در حال بررسی پروژه (${cleanShort})`,
    complete: `مرحله بررسی انجام شد (${cleanShort})`,
  };
}

function countDiffLines(diffText: string): { added: number; removed: number; preview: string } {
  const lines = diffText.split(/\r?\n/);

  let added = 0;
  let removed = 0;

  const previewLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('+++') || line.startsWith('---')) {
      continue;
    }

    if (line.startsWith('+')) {
      added++;
      previewLines.push(line);
    } else if (line.startsWith('-')) {
      removed++;
      previewLines.push(line);
    } else if (line.startsWith('@@') || previewLines.length > 0) {
      previewLines.push(line);
    }
  }

  return {
    added,
    removed,
    preview: previewLines.slice(0, 48).join('\n'),
  };
}

export function extractCodexProgressFromJsonLine(line: string): CodexProgressEvent | null {
  const trimmed = line.trim();

  if (!trimmed.startsWith('{')) {
    return null;
  }

  try {
    const evt = JSON.parse(trimmed) as Record<string, unknown>;
    const evtType = String(evt.type || '');

    if (evtType === 'turn.started') {
      return {
        label: 'codex-turn',
        status: 'in-progress',
        kind: 'thinking',
        message: 'در حال تحلیل درخواست و طراحی معماری...',
      };
    }

    if (evtType === 'turn.completed') {
      return {
        label: 'codex-turn',
        status: 'complete',
        kind: 'thinking',
        message: 'تحلیل و پیاده‌سازی پروژه کامل شد',
      };
    }

    if (evtType === 'item.started' || evtType === 'item.updated' || evtType === 'item.completed') {
      const item = (evt.item as Record<string, unknown> | undefined) ?? evt;
      const itemType = String(item.type || '');
      const itemId = String(item.id || 'item');
      const isDone = evtType === 'item.completed';

      if (itemType === 'reasoning') {
        const rawText = String(item.text || item.summary || '')
          .replace(/\s+/g, ' ')
          .trim();

        const snippet = rawText.length > 140 ? truncateToCodePointBudget(rawText, 140) : rawText;

        return {
          label: `codex-reason-${itemId}`,
          status: isDone ? 'complete' : 'in-progress',
          kind: 'thinking',
          message: snippet || (isDone ? 'تحلیل معماری و ساختار انجام شد' : 'در حال تفکر و بررسی ساختار کد...'),
          detail: rawText || undefined,
        };
      }

      if (itemType === 'file_change') {
        const changes = Array.isArray(item.changes) ? (item.changes as Array<Record<string, unknown>>) : [];

        const names = changes
          .map((c) => {
            const raw = String(c?.path || '');
            const parts = raw.replace(/\\/g, '/').split('/');

            return parts.slice(-2).join('/') || raw;
          })
          .filter(Boolean)
          .slice(0, 3);

        const rawDiff = changes
          .map((c) => String(c?.diff || c?.patch || ''))
          .filter(Boolean)
          .join('\n');

        const diffStats = rawDiff ? countDiffLines(rawDiff) : undefined;
        const primaryFile = names[0];
        const summary = names.length > 0 ? names.join('، ') : 'فایل‌های پروژه';

        return {
          label: `codex-file-${itemId}`,
          status: isDone ? 'complete' : 'in-progress',
          kind: 'edit',
          filePath: primaryFile,
          addedLines: diffStats?.added,
          removedLines: diffStats?.removed,
          diffPreview: diffStats?.preview || undefined,
          message: isDone ? `ویرایش فایل ${summary}` : `در حال نوشتن ${summary}`,
          fileChanged: isDone,
        };
      }

      if (itemType === 'command_execution') {
        const rawCmd = String(item.command || '')
          .replace(/\s+/g, ' ')
          .trim();

        const human = summarizeShellCommandHuman(rawCmd);

        return {
          label: `codex-cmd-${itemId}`,
          status: isDone ? 'complete' : 'in-progress',
          kind: human.kind,
          filePath: human.filePath,
          message: isDone ? human.complete : human.inProgress,
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function stripAnsiSequences(raw: string): string {
  // Strip VT100/ANSI escape sequences emitted by interactive CLI banners
  return raw.replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, '');
}

export function parseCodexOAuthUrl(rawOutput: string): string | null {
  const clean = stripAnsiSequences(rawOutput);
  const match = clean.match(/https:\/\/auth\.openai\.com\/oauth\/authorize\?[^\s]+/i);

  return match ? match[0].trim() : null;
}

export function parseCodexDeviceAuthOutput(rawOutput: string): {
  verificationUrl: string;
  userCode: string;
} | null {
  const clean = stripAnsiSequences(rawOutput);
  const urlMatch = clean.match(/https:\/\/[^\s]+/i);
  const codeMatch = clean.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4,6})\b/);

  if (!urlMatch || !codeMatch) {
    return null;
  }

  return {
    verificationUrl: urlMatch[0].trim(),
    userCode: codeMatch[1].trim(),
  };
}

export interface CodexConversationTurn {
  role: string;
  text: string;
}

export function cleanMessageMarkerPrefix(text: string): string {
  return cleanSharedMessageMarkerPrefix(text);
}

/**
 * Formats prior User & Assistant turns so Codex CLI keeps full memory across
 * Discuss -> Agent/Build mode switches while bounding total prompt size.
 */
export function formatCodexConversationContext(turns: CodexConversationTurn[], maxChars = 36_000): string {
  return formatCanonicalConversationContext(turns, maxChars);
}

/**
 * Builds the Codex prompt from the canonical request envelope.
 * The prompt policy itself lives in the shared serializer, so this function
 * only supplies the engine-specific context blocks (mandate, execution contract).
 */
export function buildCodexOrchestratedPrompt(input: {
  chatMode: 'build' | 'discuss';
  userPrompt: string;
  conversationTurns?: CodexConversationTurn[];
  rulesAndSkillsPrompt?: string;
  existingFilePaths?: string[];
  internalDbActive?: boolean;
  webResearchContext?: string;
  hasCliWebBridge?: boolean;

  /** Locked per-project `<design_direction>` block (build mode only). */
  designDirectionBlock?: string;
}): string {
  const existingFiles = input.existingFilePaths ?? [];
  const isPersian = detectIsPersianPrompt(input.userPrompt);

  const architectMandate =
    input.chatMode === 'build'
      ? getProductArchitectMandate({
          isPersian,
          dockerRuntime: true,
          internalDbActive: input.internalDbActive ?? false,
          webResearchContext: input.webResearchContext,
          hasCliWebBridge: input.hasCliWebBridge ?? true,
        })
      : '';

  const isLinuxHost = typeof process !== 'undefined' && process.platform === 'linux';

  const executionContract =
    input.chatMode === 'build'
      ? getUnifiedExecutionContractDirective({
          isCodexCli: true,
          isLinuxHost,
          hasWebSearchTool: input.hasCliWebBridge ?? true,
        })
      : '';

  const modeDirective =
    input.chatMode === 'discuss'
      ? [
          '[ROLE & MODE: CODEART ARCHITECT — DISCUSS ONLY]',
          '- Answer thoughtfully and concretely in the user’s language (natural Persian if Persian, English if English).',
          '- Do NOT modify workspace files.',
          '- INFRASTRUCTURE IDENTITY: Every project runs on **سرور ابری CodeArt (CodeArt Cloud)** which provides an isolated Linux container (Node.js/TypeScript backend) AND built-in **دیتابیس داخلی PostgreSQL سرور ابری CodeArt**. Prefer CodeArt Cloud over any external database or BaaS provider unless the user explicitly asks for another provider.',
          '- Reference the prior conversation context below seamlessly.',
        ].join('\n')
      : [
          '[ROLE & MODE: CODEART FULLSTACK BUILDER — AGENT / BUILD]',
          '- You have FULL read/write & shell execution access inside this workspace directory (`-C` root). Never modify files outside this workspace.',
          '- ALWAYS prioritize `<current_user_request>` as the primary task to analyze, architect, and implement right now. NEVER waste turns searching git history to "recover" deleted files or asking for a ZIP/snapshot.',
          '- If `<conversation_history>` already specifies features/architecture from earlier turns, execute them IMMEDIATELY without re-asking clarifying questions.',
          existingFiles.length === 0
            ? '- The workspace currently has 0 project files. Scaffold a complete, production-quality, runnable app tailored to the user’s request.'
            : `- Existing workspace files (${existingFiles.length}): ${existingFiles.slice(0, 60).join(', ')}${existingFiles.length > 60 ? ' ...' : ''}`,
          '- NEVER launch persistent dev/watch servers (`npm run dev`, `vite`, `vite preview`, `--watch`) inside shell calls; only run bounded checks that terminate cleanly.',
          '- NEVER include local host filesystem paths (`D:\\...`, `C:\\...`), `cd "..."` snippets, or `<boltArtifact>`/`<boltAction>` XML tags in your text summary — CodeArt auto-syncs your workspace files and runs the preview automatically.',
        ].join('\n');

  /*
   * Platform policy comes from the single canonical prompt builder so the year,
   * language, database and platform directives never drift between engines.
   */
  const platformPolicy = getCanonicalPromptPolicy({ isPersian, platform: 'docker' }).platformPolicy;

  /*
   * Unified context envelope: the same structured context the API path renders,
   * anchored on the first user turn (pinned requirement) and the latest user turn.
   */
  const contextEnvelope = input.conversationTurns?.length
    ? deriveContextEnvelopeFromTurns(
        input.conversationTurns.map((turn) => ({ role: turn.role, text: turn.text })),
        { relevantFiles: existingFiles },
      )
    : undefined;

  return serializeSharedCanonicalRequest({
    request: {
      version: 1,
      prompt: input.userPrompt,
      mode: input.chatMode,
      conversation: input.conversationTurns,
    },
    context: {
      modeDirective,
      platformPolicy,
      executionContract,
      architectMandate,
      designDirection: input.chatMode === 'build' ? input.designDirectionBlock : undefined,
      rulesAndSkillsPrompt: input.rulesAndSkillsPrompt,
      existingFilePaths: input.existingFilePaths,
      contextEnvelope,
    },
  });
}
