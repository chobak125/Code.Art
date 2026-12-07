export function buildCodexExecArgs(input: {
  prompt?: string;
  model?: string;
  fullAuto?: boolean;
  chatMode?: 'build' | 'discuss';
  useStdin?: boolean;
  workspaceDir?: string;
  bypassSandbox?: boolean;
}): string[] {
  const args = ['exec', '--skip-git-repo-check', '--json'];

  if (input.workspaceDir) {
    args.push('-C', input.workspaceDir);
  }

  if (input.model && input.model !== 'codex-auto') {
    args.push('--model', input.model);
  }

  if (input.chatMode === 'discuss') {
    args.push('-s', 'read-only', '-c', 'approval_policy=never');
  } else if (input.fullAuto !== false) {
    if (input.bypassSandbox) {
      args.push('--dangerously-bypass-approvals-and-sandbox');
    } else {
      args.push('-s', 'workspace-write', '-c', 'approval_policy=never');
    }
  }

  if (input.useStdin || !input.prompt) {
    args.push('-');
  } else {
    args.push(input.prompt);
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

export interface CodexProgressEvent {
  label: string;
  status: 'in-progress' | 'complete';
  message: string;
  fileChanged?: boolean;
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
        message: 'در حال تحلیل و برنامه‌ریزی پروژه با Codex...',
      };
    }

    if (evtType === 'turn.completed') {
      return {
        label: 'codex-turn',
        status: 'complete',
        message: 'پردازش و ساخت پروژه کامل شد',
      };
    }

    if (evtType === 'item.started' || evtType === 'item.updated' || evtType === 'item.completed') {
      const item = (evt.item as Record<string, unknown> | undefined) ?? evt;
      const itemType = String(item.type || '');
      const itemId = String(item.id || 'item');
      const isDone = evtType === 'item.completed';

      if (itemType === 'reasoning') {
        return {
          label: 'codex-reason',
          status: isDone ? 'complete' : 'in-progress',
          message: isDone ? 'تحلیل معماری و ساختار انجام شد' : 'در حال تفکر و بررسی ساختار کد...',
        };
      }

      if (itemType === 'file_change') {
        const changes = Array.isArray(item.changes) ? item.changes : [];

        const names = changes
          .map((c) => {
            const raw = String((c as Record<string, unknown>)?.path || '');
            const parts = raw.replace(/\\/g, '/').split('/');

            return parts.slice(-2).join('/') || raw;
          })
          .filter(Boolean)
          .slice(0, 3);

        const summary = names.length > 0 ? names.join('، ') : 'فایل‌های پروژه';

        return {
          label: `codex-file-${itemId}`,
          status: isDone ? 'complete' : 'in-progress',
          message: isDone ? `فایل آماده شد: ${summary}` : `در حال نوشتن فایل: ${summary}`,
          fileChanged: isDone,
        };
      }

      if (itemType === 'command_execution') {
        const rawCmd = String(item.command || '')
          .replace(/\s+/g, ' ')
          .trim();

        const shortCmd = rawCmd.length > 48 ? `${rawCmd.slice(0, 45)}...` : rawCmd;

        return {
          label: `codex-cmd-${itemId}`,
          status: isDone ? 'complete' : 'in-progress',
          message: isDone ? `اجرای دستور تکمیل شد: ${shortCmd}` : `در حال اجرای دستور: ${shortCmd}`,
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

import { getProductArchitectMandate } from '~/lib/common/prompts/product-architect';
import { detectIsPersianPrompt } from '~/lib/templates/codeart-shadcn-starter';

export interface CodexConversationTurn {
  role: string;
  text: string;
}

export function cleanMessageMarkerPrefix(text: string): string {
  return text
    .replace(/^\[Model:[^\]]*\]\s*/i, '')
    .replace(/^\[Provider:[^\]]*\]\s*/i, '')
    .trim();
}

/**
 * Formats prior User & Assistant turns so Codex CLI keeps full memory across
 * Discuss -> Agent/Build mode switches while bounding total prompt size.
 */
export function formatCodexConversationContext(turns: CodexConversationTurn[], maxChars = 36_000): string {
  const cleaned = turns
    .map((t) => ({
      role: t.role === 'assistant' ? 'Assistant' : t.role === 'user' ? 'User' : '',
      text: cleanMessageMarkerPrefix(t.text || ''),
    }))
    .filter((t) => t.role && t.text && !t.text.startsWith('خطا در اجرای Codex CLI:'));

  if (cleaned.length === 0) {
    return '';
  }

  const renderTurn = (t: { role: string; text: string }) => `[${t.role}]:\n${t.text}`;
  const full = cleaned.map(renderTurn).join('\n\n---\n\n');

  if (full.length <= maxChars) {
    return full;
  }

  // Preserve earliest specification turns + most recent turns cleanly within budget
  const head = renderTurn(cleaned[0]);
  const tailParts: string[] = [];

  let budget = maxChars - head.length - 120;

  for (let i = cleaned.length - 1; i >= 1; i--) {
    const rendered = renderTurn(cleaned[i]);

    if (rendered.length > budget && tailParts.length > 0) {
      break;
    }

    tailParts.unshift(rendered.slice(0, Math.max(400, budget)));
    budget -= rendered.length + 12;
  }

  const omittedCount = Math.max(0, cleaned.length - 1 - tailParts.length);
  const middleNote = omittedCount > 0 ? `\n\n[... ${omittedCount} پیام میانی خلاصه شدند ...]\n\n` : '\n\n---\n\n';

  return `${head}${middleNote}${tailParts.join('\n\n---\n\n')}`;
}

export function buildCodexOrchestratedPrompt(input: {
  chatMode: 'build' | 'discuss';
  userPrompt: string;
  conversationTurns?: CodexConversationTurn[];
  rulesAndSkillsPrompt?: string;
  existingFilePaths?: string[];
  internalDbActive?: boolean;
  webResearchContext?: string;
  hasCliWebBridge?: boolean;
}): string {
  const historyText = input.conversationTurns?.length ? formatCodexConversationContext(input.conversationTurns) : '';
  const files = input.existingFilePaths ?? [];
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

  const modeDirective =
    input.chatMode === 'discuss'
      ? [
          '[ROLE & MODE: CODEART ARCHITECT — DISCUSS ONLY]',
          '- Answer thoughtfully and concretely in natural Persian (unless English is requested).',
          '- Do NOT modify workspace files.',
          '- Reference the prior conversation context below seamlessly.',
        ].join('\n')
      : [
          '[ROLE & MODE: CODEART FULLSTACK BUILDER — AGENT / BUILD]',
          '- You have FULL read/write & shell execution access inside this workspace directory (`-C` root). Never modify files outside this workspace.',
          '- ALWAYS prioritize `<current_user_request>` as the primary task to analyze, architect, and implement right now. NEVER waste turns searching git history to "recover" deleted files or asking the user for a ZIP/snapshot — directly build and implement the full requested application in this workspace.',
          '- If `<conversation_history>` already specifies features/architecture from earlier turns, execute them IMMEDIATELY without re-asking clarifying questions!',
          files.length === 0
            ? '- The workspace currently has 0 project files. Scaffold a complete, production-quality, runnable app (including `package.json`, build config, styles, components, and real logic — preferring React + Vite + TypeScript + Tailwind unless specified otherwise).'
            : `- Existing workspace files (${files.length}): ${files.slice(0, 60).join(', ')}${files.length > 60 ? ' ...' : ''}`,
          '- NEVER launch persistent dev/watch servers (such as `npm run dev`, `vite`, `vite preview`, or `--watch` commands) inside your shell calls because they hang non-interactive execution; only run bounded checks that terminate cleanly (e.g. `npx tsc --noEmit`, `npm run build`).',
          '- IMPORTANT: Passing `npm run build` on Windows host does NOT prove container dependencies are installed (Node can resolve parent workspace packages on Windows), and NEVER run `npm install` on Windows creating a win32 `package-lock.json`. Linux `/home/project` installs dependencies cleanly inside the preview container — focus on ensuring `package.json`, `vite.config.ts`, TypeScript types, and source files are complete and valid.',
          '- NEVER include local Windows filesystem paths (`D:\\...`, `C:\\...`), `cd "..."` shell snippets, or `<boltArtifact>`/`<boltAction>` XML tags in your text summary — CodeArt auto-syncs your workspace files and runs the preview automatically.',
          '- Work cleanly end-to-end inside this workspace and finish with a clear Persian summary of implemented files and how to preview/use the app.',
        ].join('\n');

  return [
    modeDirective,
    architectMandate,
    input.rulesAndSkillsPrompt || '',
    historyText ? `<conversation_history>\n${historyText}\n</conversation_history>` : '',
    `<current_user_request>\n${input.userPrompt.trim()}\n</current_user_request>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
