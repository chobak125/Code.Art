import { atom } from 'nanostores';
import {
  buildVerificationEvidenceRecords,
  browserVerificationAllowsCompletion,
  resolvePreviewRequirement,
  type VerificationEvidenceRecord,
  type VerificationState,
} from '~/lib/orchestrator/browser-verification';
import type { DesignDirection } from '~/lib/orchestrator/design-direction';
import type { PreviewQualityReport } from '~/lib/orchestrator/preview-quality';
import { formatStaticAuditForAutoHeal, runStaticCodeAudit } from '~/lib/quality/static-code-audit';
import { upsertActivityEntry } from '~/lib/stores/activityTimeline';
import {
  CODEART_SHADCN_STARTER_NAME,
  detectIsPersianPrompt,
  type StarterTemplateFile,
} from '~/lib/templates/codeart-shadcn-starter';
import { detectProjectDomain, DOMAIN_META, getInfraStarterFiles } from '~/lib/templates/domain-starter-library';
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
 * Ensures empty or broken (`package.json`-only) workspaces receive the offline
 * CodeArt starter. The seed is infrastructure only — build config, token layer,
 * design-system primitives and a neutral shell. The detected semantic domain is
 * returned so the build prompt can carry the matching domain blueprint; it never
 * decides which application files are written, because pre-written fake domain
 * data is what made every generated product look identical.
 */
export async function resolveUnifiedStarterFiles(options: {
  existingFilePaths: string[];
  userPrompt: string;
  chatMode: 'build' | 'discuss';
}): Promise<{ shouldSeed: boolean; templateName: string; files: StarterTemplateFile[]; domain: string }> {
  if (options.chatMode !== 'build' || hasProjectSourceFiles(options.existingFilePaths)) {
    return { shouldSeed: false, templateName: 'none', files: [], domain: 'general' };
  }

  const selection = await selectStarterTemplate({ message: options.userPrompt });

  if (selection.template === 'blank') {
    return { shouldSeed: false, templateName: 'blank', files: [], domain: 'general' };
  }

  const rtl = detectIsPersianPrompt(options.userPrompt);
  const domain = detectProjectDomain(options.userPrompt);

  const files = getInfraStarterFiles({
    rtl,
    title: selection.title || options.userPrompt.slice(0, 60),
  });

  return {
    shouldSeed: true,
    templateName: domain === 'general' ? CODEART_SHADCN_STARTER_NAME : DOMAIN_META[domain].labelEn,
    files,
    domain,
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
  browserState: VerificationState;

  /** @deprecated Read-only compatibility for historical consumers. */
  browserPassed: boolean;
  diagnosticPrompt: string;
  summaryFa: string;
  screenshots?: PreviewScreenshotArtifact[];
  quality?: PreviewQualityReport;

  /** Phase 13 — visual/responsive/accessibility/RTL/functional/run/test evidence, recorded separately. */
  verificationEvidence: VerificationEvidenceRecord[];

  /** Phase 13 — fresh per-audit token; auto-heal must consume a new token per attempt. */
  verificationToken: string;

  /** Phase 13 — where the preview requirement came from; never a blind default. */
  previewRequirementSource: 'explicit' | 'plan-criterion' | 'workspace' | 'default';
}

/** Phase 13 — every audit run produces a fresh verification token. */
export function createVerificationToken(): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  return `verify-${random}`;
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
  previewRequired?: boolean;

  /** Recorded agent plan criterion: the plan itself requires a preview. */
  planRequiresPreview?: boolean;

  /** Any planned criterion demands preview evidence. */
  criteriaRequirePreview?: boolean;
  rtlExpected?: boolean;

  /** Command/run evidence observed for this turn; recorded separately. */
  runState?: VerificationState;

  /** Test evidence observed for this turn; recorded separately. */
  testState?: VerificationState;

  /**
   * Locked project identity. When supplied, the static gate also enforces
   * design adherence (token layer, no inline overrides, no re-implemented
   * primitives) on the files this turn touched.
   */
  designDirection?: DesignDirection;

  /**
   * Paths written during the current turn. Design adherence never rewrites a
   * project that was built before the identity was locked, so a small follow-up
   * edit cannot trigger a full visual refactor.
   */
  changedPaths?: string[];
}): Promise<UnifiedPostBuildAuditReport> {
  const staticResult = runStaticCodeAudit(
    input.files,
    input.designDirection ? { direction: input.designDirection, scopePaths: input.changedPaths } : undefined,
  );

  const diagnostics: string[] = [];

  if (!staticResult.passed) {
    diagnostics.push(formatStaticAuditForAutoHeal(staticResult));
  }

  /*
   * Phase 13 — the preview requirement is derived from the plan criterion
   * (or an explicit caller decision, or the actual workspace source tree).
   * There is no blind `?? true` default anymore.
   */
  const previewRequirement = resolvePreviewRequirement({
    previewRequired: input.previewRequired,
    planRequiresPreview: input.planRequiresPreview,
    criteriaRequirePreview: input.criteriaRequirePreview,
    hasSourceFiles: hasProjectSourceFiles(Object.keys(input.files)),
  });

  const previewRequired = previewRequirement.required;

  let browserState: VerificationState = previewRequired ? 'unavailable' : 'not-run';
  let browserSummary = previewRequired ? 'ممیزی مرورگر در دسترس نبود.' : 'این تغییر به پیش‌نمایش مرورگر نیاز ندارد.';
  let capturedScreenshots: PreviewScreenshotArtifact[] | undefined;
  let capturedQuality: PreviewQualityReport | undefined;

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
            rtlExpected: input.rtlExpected ?? false,
          }),
        },
        { retries: 2 },
      );

      if (!resp.ok) {
        // Phase 13 — a non-OK response is unavailable, never a silent pass.
        browserState = 'unavailable';
        browserSummary = `ممیزی مرورگر با پاسخ HTTP ${resp.status} در دسترس نبود.`;
      } else {
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          audit?: {
            passed: boolean;
            summary: string;
            pageErrors?: string[];
            consoleErrors?: string[];
            failedAssets?: string[];
            interactiveCheck?: { failedControls?: string[] };
            screenshots?: Array<{ viewport: 'desktop' | 'mobile'; label: string; dataUrl: string }>;
            quality?: PreviewQualityReport;
          };
        } | null;

        if (data?.ok && data.audit && typeof data.audit.passed === 'boolean') {
          browserState = data.audit.passed ? 'passed' : 'failed';
          browserSummary = data.audit.summary;

          const quality = data.audit.quality;
          capturedQuality = quality;

          // Push real headless browser screenshots into the Details Timeline AND return for Vision Self-Heal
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

            if (quality && !quality.passed) {
              for (const [dimension, result] of Object.entries(quality.dimensions)) {
                parts.push(...result.findings.map((finding) => `- ${dimension}: ${finding}`));
              }
            }

            diagnostics.push(parts.join('\n'));
          }
        } else {
          // Phase 13 — malformed or incomplete audit responses fail closed.
          browserState = 'unavailable';
          browserSummary = 'پاسخ ممیزی مرورگر نامعتبر یا ناقص بود.';
        }
      }
    } catch (error) {
      // Phase 13 — timeouts and transport failures fail closed as unavailable.
      browserState = 'unavailable';
      browserSummary = `ممیزی مرورگر در دسترس نبود: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  const browserPassed = browserState === 'passed';
  const passed = staticResult.passed && browserVerificationAllowsCompletion(browserState, previewRequired);

  if (previewRequired && browserState !== 'passed' && browserState !== 'failed') {
    diagnostics.push(`Browser Preview Audit Unavailable: ${browserSummary}`);
  }

  return {
    passed,
    staticPassed: staticResult.passed,
    browserState,
    browserPassed,
    diagnosticPrompt: diagnostics.join('\n\n'),
    summaryFa: passed
      ? browserSummary || 'کیفیت کد و پیش‌نمایش پروژه با موفقیت تأیید شد.'
      : browserSummary || 'ممیزی خودکار کیفیت مواردی برای اصلاح شناسایی کرد.',
    screenshots: capturedScreenshots,
    quality: capturedQuality,
    verificationEvidence: buildVerificationEvidenceRecords({
      browserState,
      qualityDimensions: capturedQuality?.dimensions,
      runState: input.runState,
      testState: input.testState,
    }),
    verificationToken: createVerificationToken(),
    previewRequirementSource: previewRequirement.source,
  };
}
