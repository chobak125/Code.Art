/**
 * Canonical Agentic Execution & Verification Contract shared across ALL 3 CodeArt execution paths
 * (User API Key / Admin Site Credits, Web Codex CLI, and Desktop Codex CLI).
 *
 * Ensures parity with Bolt's API `agent-loop` state machine (`inspect -> plan -> implement -> verify -> complete`)
 * without hardcoding domain-specific templates or brittle assumptions.
 */

export interface VerificationContractOptions {
  isCodexCli?: boolean;
  isLinuxHost?: boolean;
  hasWebSearchTool?: boolean;
}

export function getUnifiedExecutionContractDirective(options: VerificationContractOptions = {}): string {
  const webSearchLine = options.hasWebSearchTool
    ? options.isCodexCli
      ? '- WEB RESEARCH ON DEMAND: If (and ONLY if) this task genuinely requires up-to-date external facts, live API specs, or product benchmarks you are not certain about, run `node "$CODEART_WEB_TOOL" search "<targeted query>"` or `node "$CODEART_WEB_TOOL" fetch "<url>"`. Do NOT search when your own knowledge is already sufficient.'
      : '- WEB RESEARCH ON DEMAND: If (and ONLY if) this task genuinely requires up-to-date external facts, live API specs, or product benchmarks you are not certain about, call `web_search` or `web_fetch` with targeted queries. Do NOT search unnecessarily.'
    : '';

  const hostLine =
    options.isCodexCli && !options.isLinuxHost
      ? '- HOST ENVIRONMENT NOTE: Do NOT run `npm install` on a Windows host (to avoid generating platform-mismatched win32 lockfiles); focus on valid `package.json`, TypeScript types, and clean source files so the Linux preview container installs cleanly.'
      : '';

  return [
    '[UNIFIED CODEART AGENTIC EXECUTION CONTRACT — INSPECT → PLAN → IMPLEMENT → VERIFY → COMPLETE]',
    '1. INSPECT FIRST: Read the relevant existing files before editing so every change fits the real codebase architecture and conventions.',
    '2. ADAPTIVE INTERNAL PLAN: Scale your approach to the exact task size — concise surgical edits for small tweaks, structured modular architecture for full features or new apps.',
    '3. PRESERVE INTENT & SCOPE: Keep accepted prior requirements, preserve unaffected behavior, and do not add unrelated product modules. For a follow-up or small edit, change only the smallest relevant surface.',
    '4. IMPLEMENT REAL WORKFLOWS: Write real, working code with proper loading/empty/error states. Never leave placeholder stubs, fake dead buttons, TODOs, or simulated external integrations presented as complete.',
    '5. MANDATORY VERIFICATION GATE: Before concluding, verify your changes (check TypeScript syntax/imports and run a bounded build/check command that exits cleanly; never leave persistent dev/watch servers running). If any error appears, fix it before finishing.',
    '6. CONCISE FINAL REPORT: Finish with a clear summary in the user’s language describing what was actually implemented and verified. Identify unavailable external dependencies as blocked, not completed.',
    webSearchLine,
    hostLine,
  ]
    .filter(Boolean)
    .join('\n');
}
