/**
 * Canonical prompt policy — the single source for the volatile, policy-driven
 * parts of every CodeArt system prompt: the current year, the conversation
 * language, the Internal Project Database state, and the runtime platform.
 *
 * Phase 12 of the CodeArt Canonical API Execution Plan forbids hard-coding the
 * year (it used to be frozen at `2026`) or the conversation language (it used to
 * be forced to `isPersian: true`). Every prompt template must pull these values
 * from this builder so API, Web Codex and Desktop Codex stay in sync and the
 * year never goes stale.
 */

import { LANGUAGE_SEPARATION_POLICY } from './language-policy';
import { getProjectDatabaseInstructions, type ProjectDatabaseStatus } from './project-database';

/** Runtime platform a CodeArt workspace executes on. */
export type CodeArtPlatform = 'docker' | 'webcontainer';

export interface CanonicalPromptPolicyInput {
  /** Whether the current conversation is Persian/RTL. Defaults to `false`. */
  isPersian?: boolean;

  /** CodeArt Internal Project Database state for this workspace. */
  projectDatabase?: ProjectDatabaseStatus;

  /** Runtime platform. Defaults to the CodeArt Cloud Docker runtime. */
  platform?: CodeArtPlatform;

  /** Explicit year override; defaults to the current calendar year. */
  year?: number;
}

export interface CanonicalPromptPolicy {
  /** Current calendar year (never hard-coded). */
  year: number;

  /** Ready-to-embed sentence stating the current year. */
  yearLine: string;
  isPersian: boolean;

  /** Shared conversation-vs-generated-app language policy. */
  languagePolicy: string;

  /** Internal Project Database instructions (server-owned, no SaaS default). */
  databasePolicy: string;

  /** Runtime platform constraints for the target environment. */
  platformPolicy: string;
}

/** Returns the current calendar year from the runtime clock. */
export function getCurrentYear(now: Date = new Date()): number {
  return now.getFullYear();
}

const DOCKER_PLATFORM_POLICY = `
<platform_policy>
  Projects run on CodeArt Cloud: an isolated Linux Docker container with Node.js 22,
  Vite, the full npm package ecosystem, git, ripgrep, and a built-in CodeArt Internal
  PostgreSQL database. Bind dev servers to 0.0.0.0 for preview. Prefer Node.js scripts
  over shell scripts.
</platform_policy>`;

const WEBCONTAINER_PLATFORM_POLICY = `
<platform_policy>
  Projects run in WebContainer, an in-browser Node.js runtime that emulates a Linux
  system: JavaScript and WebAssembly only, no native binaries, no git, and Python limited
  to the standard library.
</platform_policy>`;

/**
 * Builds the canonical prompt policy. This is the only place that decides the
 * year, language, database and platform policy strings; templates consume it.
 */
export function getCanonicalPromptPolicy(input: CanonicalPromptPolicyInput = {}): CanonicalPromptPolicy {
  const year = input.year ?? getCurrentYear();
  const platform = input.platform ?? 'docker';
  const isPersian = input.isPersian ?? false;

  return {
    year,
    yearLine: `The year is ${year}.`,
    isPersian,
    languagePolicy: LANGUAGE_SEPARATION_POLICY,
    databasePolicy: getProjectDatabaseInstructions(input.projectDatabase),
    platformPolicy: platform === 'webcontainer' ? WEBCONTAINER_PLATFORM_POLICY : DOCKER_PLATFORM_POLICY,
  };
}
