import { describe, expect, it } from 'vitest';
import { evaluatePreviewQuality, formatPreviewQualityFindings } from './preview-quality';

const healthy = {
  rootTextLength: 120,
  rootChildCount: 2,
  failedControls: [],
  horizontalOverflowPx: 0,
  brokenImages: [],
  accessibilityViolations: [],
  rtlExpected: true,
  documentDirection: 'rtl',
  rtlViolations: [],
  desktopScreenshotCaptured: true,
  mobileScreenshotCaptured: true,
};

describe('Phase 3 preview quality contract', () => {
  it('requires all functional, visual, responsive, accessibility, and RTL dimensions', () => {
    expect(evaluatePreviewQuality(healthy)).toMatchObject({ passed: true });

    const failed = evaluatePreviewQuality({
      ...healthy,
      failedControls: ['Save did not change state'],
      horizontalOverflowPx: 40,
      accessibilityViolations: ['Unlabeled interactive control: button'],
      documentDirection: 'ltr',
      mobileScreenshotCaptured: false,
    });
    expect(failed.passed).toBe(false);
    expect(Object.values(failed.dimensions).filter((dimension) => !dimension.passed)).toHaveLength(5);
    expect(formatPreviewQualityFindings(failed)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('functional:'),
        expect.stringContaining('visual:'),
        expect.stringContaining('responsive:'),
        expect.stringContaining('accessibility:'),
        expect.stringContaining('rtl:'),
      ]),
    );
  });

  it('does not require RTL when the product locale is LTR', () => {
    expect(evaluatePreviewQuality({ ...healthy, rtlExpected: false, documentDirection: 'ltr' }).dimensions.rtl).toEqual(
      {
        passed: true,
        findings: [],
      },
    );
  });
});
