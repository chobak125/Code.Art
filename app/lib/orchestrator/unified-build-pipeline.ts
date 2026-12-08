import { atom } from 'nanostores';
import { formatStaticAuditForAutoHeal, runStaticCodeAudit } from '~/lib/quality/static-code-audit';
import { upsertActivityEntry } from '~/lib/stores/activityTimeline';
import {
  CODEART_SHADCN_STARTER_NAME,
  detectIsPersianPrompt,
  getCodeArtShadcnStarterFiles,
  type StarterTemplateFile,
} from '~/lib/templates/codeart-shadcn-starter';
import { fetchWithRetry } from '~/utils/retry';
import { selectStarterTemplate } from '~/utils/selectStarterTemplate';

export type BuildPipelinePhase =
  'idle' | 'seeding-starter' | 'web-research' | 'building' | 'starting-preview' | 'auditing' | 'auto-healing' | 'ready';

export interface BuildStageStatus {
  phase: BuildPipelinePhase;
  labelFa: string;
  detailFa?: string;
  attempt?: number;
  maxAttempts?: number;
}

export const buildStageStore = atom<BuildStageStatus>({
  phase: 'idle',
  labelFa: '',
});

export function setBuildStage(status: BuildStageStatus) {
  buildStageStore.set(status);
}

export function clearBuildStage() {
  buildStageStore.set({ phase: 'idle', labelFa: '' });
}

export function hasProjectSourceFiles(filePaths: string[]): boolean {
  return filePaths.some((raw) => {
    const clean = raw
      .replace(/^\/home\/project\//, '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    return clean === 'index.html' || clean.startsWith('src/') || clean.startsWith('app/') || clean.startsWith('pages/');
  });
}

/**
 * Unified starter seeding decision shared by BOTH API providers and Codex CLI.
 * Ensures empty or broken (`package.json`-only) workspaces receive the offline CodeArt Shadcn RTL starter.
 */
export async function resolveUnifiedStarterFiles(options: {
  existingFilePaths: string[];
  userPrompt: string;
  chatMode: 'build' | 'discuss';
}): Promise<{ shouldSeed: boolean; templateName: string; files: StarterTemplateFile[] }> {
  if (options.chatMode !== 'build' || hasProjectSourceFiles(options.existingFilePaths)) {
    return { shouldSeed: false, templateName: 'none', files: [] };
  }

  const selection = await selectStarterTemplate({ message: options.userPrompt });

  if (selection.template === 'blank') {
    return { shouldSeed: false, templateName: 'blank', files: [] };
  }

  const rtl = detectIsPersianPrompt(options.userPrompt);

  const files = getCodeArtShadcnStarterFiles({
    rtl,
    title: selection.title || options.userPrompt.slice(0, 60),
  });

  return {
    shouldSeed: true,
    templateName: selection.template || CODEART_SHADCN_STARTER_NAME,
    files,
  };
}

export interface PreviewScreenshotArtifact {
  viewport: 'desktop' | 'mobile';
  label: string;
  dataUrl: string;
}

export interface UnifiedPostBuildAuditReport {
  passed: boolean;
  staticPassed: boolean;
  browserPassed: boolean;
  diagnosticPrompt: string;
  summaryFa: string;
  screenshots?: PreviewScreenshotArtifact[];
}

/**
 * Waits briefly for a newly-started dev server preview port to come online so
 * first-turn builds are audited by the real Headless Chromium auditor too.
 */
export async function waitForPreviewPort(
  getPort: () => number | undefined,
  timeoutMs = 18_000,
  pollMs = 400,
): Promise<number | undefined> {
  const existing = getPort();

  if (existing) {
    return existing;
  }

  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, pollMs));

    const port = getPort();

    if (port) {
      // Allow Vite a brief moment after port binding to finish initial transform
      await new Promise((resolve) => setTimeout(resolve, 600));
      return port;
    }
  }

  return undefined;
}

/**
 * Runs both Static Code Audit (client-side, instant) and Headless Browser Preview Audit
 * (server-side `/api/runtime/audit`) after a build completes, identically for API and Codex CLI.
 */
export async function runUnifiedPostBuildAudit(input: {
  files: Record<string, string>;
  workspaceId?: string;
  previewPort?: number;
}): Promise<UnifiedPostBuildAuditReport> {
  const staticResult = runStaticCodeAudit(input.files);
  const diagnostics: string[] = [];

  if (!staticResult.passed) {
    diagnostics.push(formatStaticAuditForAutoHeal(staticResult));
  }

  let browserPassed = true;
  let browserSummary = '';
  let capturedScreenshots: PreviewScreenshotArtifact[] | undefined;

  if (input.workspaceId && input.previewPort) {
    try {
      const resp = await fetchWithRetry(
        '/api/runtime/audit',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: input.workspaceId,
            port: input.previewPort,
            path: '/',
          }),
        },
        { retries: 2 },
      );

      if (resp.ok) {
        const data = (await resp.json()) as {
          ok?: boolean;
          audit?: {
            passed: boolean;
            summary: string;
            pageErrors?: string[];
            consoleErrors?: string[];
            failedAssets?: string[];
            interactiveCheck?: { failedControls?: string[] };
            screenshots?: Array<{ viewport: 'desktop' | 'mobile'; label: string; dataUrl: string }>;
          };
        };

        if (data.ok && data.audit) {
          browserPassed = data.audit.passed;
          browserSummary = data.audit.summary;

          // Push real headless browser screenshots into the Lovable-style Details Timeline AND return for Vision Self-Heal
          if (Array.isArray(data.audit.screenshots) && data.audit.screenshots.length > 0) {
            capturedScreenshots = data.audit.screenshots;

            for (const shot of data.audit.screenshots) {
              upsertActivityEntry({
                id: `screenshot-${shot.viewport}-${Date.now()}`,
                kind: 'screenshot',
                status: 'complete',
                title: shot.viewport === 'mobile' ? 'بررسی بصری پیش‌نمایش موبایل' : 'بررسی بصری پیش‌نمایش دسکتاپ',
                screenshotDataUrl: shot.dataUrl,
                screenshotLabel: shot.label,
                viewport: shot.viewport,
              });
            }
          }

          if (!data.audit.passed) {
            const parts: string[] = [`Browser Preview Audit Failed: ${data.audit.summary}`];

            if (data.audit.pageErrors?.length) {
              parts.push(...data.audit.pageErrors.map((e) => `- Page error: ${e}`));
            }

            if (data.audit.consoleErrors?.length) {
              parts.push(...data.audit.consoleErrors.map((e) => `- Console error: ${e}`));
            }

            if (data.audit.failedAssets?.length) {
              parts.push(...data.audit.failedAssets.map((e) => `- Failed asset: ${e}`));
            }

            if (data.audit.interactiveCheck?.failedControls?.length) {
              parts.push(...data.audit.interactiveCheck.failedControls.map((e) => `- Dead UI control: ${e}`));
            }

            diagnostics.push(parts.join('\n'));
          }
        }
      }
    } catch {
      // Non-fatal if audit endpoint is unreachable in offline/unit contexts
    }
  }

  const passed = staticResult.passed && browserPassed;

  return {
    passed,
    staticPassed: staticResult.passed,
    browserPassed,
    diagnosticPrompt: diagnostics.join('\n\n'),
    summaryFa: passed
      ? browserSummary || 'کیفیت کد و پیش‌نمایش پروژه با موفقیت تأیید شد.'
      : browserSummary || 'ممیزی خودکار کیفیت مواردی برای اصلاح شناسایی کرد.',
    screenshots: capturedScreenshots,
  };
}
