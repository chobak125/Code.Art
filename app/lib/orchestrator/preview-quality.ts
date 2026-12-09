export type PreviewQualityDimension = 'functional' | 'visual' | 'responsive' | 'accessibility' | 'rtl';

export interface PreviewQualityProbe {
  rootTextLength: number;
  rootChildCount: number;
  failedControls: string[];
  horizontalOverflowPx: number;
  brokenImages: string[];
  accessibilityViolations: string[];
  rtlExpected: boolean;
  documentDirection: string;
  rtlViolations: string[];
  desktopScreenshotCaptured: boolean;
  mobileScreenshotCaptured: boolean;
}

export interface PreviewQualityDimensionResult {
  passed: boolean;
  findings: string[];
}

export interface PreviewQualityReport {
  passed: boolean;
  dimensions: Record<PreviewQualityDimension, PreviewQualityDimensionResult>;
}

export function evaluatePreviewQuality(probe: PreviewQualityProbe): PreviewQualityReport {
  const functional = [
    ...(probe.rootChildCount === 0 || probe.rootTextLength < 10 ? ['Rendered root is blank or empty.'] : []),
    ...probe.failedControls,
    ...probe.brokenImages.map((src) => `Broken image: ${src}`),
  ];
  const visual = [
    ...(!probe.desktopScreenshotCaptured ? ['Desktop screenshot was not captured.'] : []),
    ...(!probe.mobileScreenshotCaptured ? ['Mobile screenshot was not captured.'] : []),
    ...probe.brokenImages.map((src) => `Broken visual asset: ${src}`),
  ];
  const responsive =
    probe.horizontalOverflowPx > 12 ? [`Mobile viewport has ${probe.horizontalOverflowPx}px horizontal overflow.`] : [];

  const accessibility = probe.accessibilityViolations;

  const rtl = probe.rtlExpected
    ? [
        ...(probe.documentDirection.toLowerCase() !== 'rtl' ? ['Document direction is not rtl.'] : []),
        ...probe.rtlViolations,
      ]
    : [];
  const dimensions = {
    functional: { passed: functional.length === 0, findings: functional },
    visual: { passed: visual.length === 0, findings: visual },
    responsive: { passed: responsive.length === 0, findings: responsive },
    accessibility: { passed: accessibility.length === 0, findings: accessibility },
    rtl: { passed: rtl.length === 0, findings: rtl },
  } satisfies PreviewQualityReport['dimensions'];

  return { passed: Object.values(dimensions).every((dimension) => dimension.passed), dimensions };
}

export function formatPreviewQualityFindings(report: PreviewQualityReport): string[] {
  return Object.entries(report.dimensions).flatMap(([dimension, result]) =>
    result.findings.map((finding) => `${dimension}: ${finding}`),
  );
}
