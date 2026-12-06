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
}): string {
  const historyText = input.conversationTurns?.length ? formatCodexConversationContext(input.conversationTurns) : '';
  const files = input.existingFilePaths ?? [];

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
          '- If `<conversation_history>` already specifies features/architecture from earlier turns, execute them IMMEDIATELY without re-asking clarifying questions!',
          files.length === 0
            ? '- The workspace currently has 0 project files. Scaffold a complete, production-quality, runnable app (including `package.json`, build config, styles, components, and real logic — preferring React + Vite + TypeScript + Tailwind unless specified otherwise).'
            : `- Existing workspace files (${files.length}): ${files.slice(0, 60).join(', ')}${files.length > 60 ? ' ...' : ''}`,
          '- Work cleanly end-to-end inside this workspace and finish with a clear Persian summary of implemented files and how to preview/use the app.',
        ].join('\n');

  return [
    modeDirective,
    input.rulesAndSkillsPrompt || '',
    historyText ? `<conversation_history>\n${historyText}\n</conversation_history>` : '',
    `<current_user_request>\n${input.userPrompt.trim()}\n</current_user_request>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
