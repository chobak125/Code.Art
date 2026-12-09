import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import {
  evaluatePreviewQuality,
  formatPreviewQualityFindings,
  type PreviewQualityReport,
} from '~/lib/orchestrator/preview-quality';

export interface PreviewAuditResult {
  passed: boolean;
  mode: 'headless-cdp' | 'http-fallback';
  url: string;
  httpStatus?: number;
  rootTextLength: number;
  rootChildCount: number;
  consoleErrors: string[];
  pageErrors: string[];
  failedAssets: string[];
  interactiveCheck?: {
    testedControls: number;
    passedControls: number;
    failedControls: string[];
  };
  quality?: PreviewQualityReport;
  screenshots?: Array<{
    viewport: 'desktop' | 'mobile';
    label: string;
    dataUrl: string;
  }>;
  summary: string;
}

export class PreviewAuditUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PreviewAuditUnavailableError';
  }
}

const CHROMIUM_CANDIDATES: string[] = [
  process.env.CODEART_CHROMIUM_PATH || '',
  process.env.CHROME_PATH || '',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

export function findHeadlessBrowserBinary(): string | null {
  for (const candidate of CHROMIUM_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      /* ignore */
    }
  }

  return null;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForCdpTarget(port: number, timeoutMs = 8_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1_000) });

      if (resp.ok) {
        const targets = (await resp.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);

        if (page?.webSocketDebuggerUrl) {
          return page.webSocketDebuggerUrl;
        }
      }
    } catch {
      /* retry */
    }

    await new Promise((r) => setTimeout(r, 150));
  }

  throw new Error('Timed out waiting for headless browser DevTools target');
}

/**
 * Opens the live preview URL in headless Chrome/Edge/Chromium via CDP (zero extra npm dependencies),
 * verifies rendered DOM content, captures console/page/network errors, and runs interactive smoke clicks.
 */
export async function auditPreviewUrl(
  url: string,
  options?: { timeoutMs?: number; headers?: Record<string, string>; rtlExpected?: boolean },
): Promise<PreviewAuditResult> {
  const browserPath = findHeadlessBrowserBinary();

  if (!browserPath || typeof WebSocket === 'undefined') {
    throw new PreviewAuditUnavailableError('Headless browser verification is unavailable in this environment.');
  }

  const timeoutMs = options?.timeoutMs ?? 12_000;
  const debugPort = await getFreePort();

  const child = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${debugPort}`,
      'about:blank',
    ],
    {
      stdio: 'ignore',
      windowsHide: true,
    },
  );

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedAssets: string[] = [];

  try {
    const wsUrl = await waitForCdpTarget(debugPort, 7_000);
    const ws = new WebSocket(wsUrl);

    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket open timeout')), 4_000);
      ws.addEventListener('open', () => {
        clearTimeout(t);
        resolve();
      });
      ws.addEventListener('error', () => {
        clearTimeout(t);
        reject(new Error('CDP WebSocket error'));
      });
    });

    let nextId = 1;

    const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

    ws.addEventListener('message', (event) => {
      let msg: any;

      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }

      if (typeof msg.id === 'number' && pending.has(msg.id)) {
        const entry = pending.get(msg.id)!;
        pending.delete(msg.id);

        if (msg.error) {
          entry.reject(new Error(msg.error.message || 'CDP error'));
        } else {
          entry.resolve(msg.result);
        }

        return;
      }

      if (msg.method === 'Runtime.exceptionThrown') {
        const desc =
          msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          'Uncaught runtime exception';
        pageErrors.push(String(desc).slice(0, 400));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args ?? [])
          .map((a: any) => a.value ?? a.description ?? '')
          .filter(Boolean)
          .join(' ');

        if (text) {
          consoleErrors.push(text.slice(0, 400));
        }
      } else if (msg.method === 'Network.responseReceived') {
        const status = Number(msg.params?.response?.status ?? 0);
        const resUrl = String(msg.params?.response?.url ?? '');
        const resType = String(msg.params?.type ?? '');

        if (
          status >= 400 &&
          (resType === 'Script' ||
            resType === 'Stylesheet' ||
            resType === 'Document' ||
            resType === 'Fetch' ||
            resType === 'XHR' ||
            resType === 'Image' ||
            resType === 'Font')
        ) {
          failedAssets.push(`HTTP ${status} (${resType}): ${resUrl}`);
        }
      }
    });

    const sendCdp = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<any>((resolve, reject) => {
        const id = nextId++;

        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP timeout on ${method}`));
        }, timeoutMs);

        pending.set(id, {
          resolve: (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await sendCdp('Page.enable');
    await sendCdp('Runtime.enable');
    await sendCdp('Network.enable');

    if (options?.headers && Object.keys(options.headers).length > 0) {
      await sendCdp('Network.setExtraHTTPHeaders', { headers: options.headers });
    }

    await sendCdp('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sendCdp('Page.navigate', { url });

    // Wait for Vite ESM hydration and React mount
    await new Promise((r) => setTimeout(r, 2_400));

    const screenshots: Array<{ viewport: 'desktop' | 'mobile'; label: string; dataUrl: string }> = [];

    try {
      const desktopShot = await sendCdp('Page.captureScreenshot', { format: 'jpeg', quality: 65 });

      if (typeof desktopShot?.data === 'string' && desktopShot.data.length > 100) {
        screenshots.push({
          viewport: 'desktop',
          label: 'preview-desktop.jpg',
          dataUrl: `data:image/jpeg;base64,${desktopShot.data}`,
        });
      }

      await sendCdp('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
      await new Promise((r) => setTimeout(r, 450));

      const mobileShot = await sendCdp('Page.captureScreenshot', { format: 'jpeg', quality: 65 });

      if (typeof mobileShot?.data === 'string' && mobileShot.data.length > 100) {
        screenshots.push({
          viewport: 'mobile',
          label: 'preview-mobile.jpg',
          dataUrl: `data:image/jpeg;base64,${mobileShot.data}`,
        });
      }
    } catch {
      /* screenshot capture is best-effort */
    }

    const evalRes = await sendCdp('Runtime.evaluate', {
      returnByValue: true,
      awaitPromise: true,
      expression: `(() => {
        const root = document.getElementById('root') || document.body;
        const rootText = (root?.innerText || '').trim();
        const rootChildCount = root ? root.children.length : 0;

        // Safe interactive smoke check on switches, tabs, and theme toggle buttons
        const testedControls = [];
        const failedControls = [];
        const candidates = Array.from(document.querySelectorAll('[role="switch"], [role="tab"], button[aria-label*="theme" i], button[aria-label*="تم"]')).slice(0, 6);

        for (const el of candidates) {
          if (!(el instanceof HTMLElement) || el.hasAttribute('disabled')) continue;
          const beforeAria = el.getAttribute('aria-checked') || el.getAttribute('aria-selected') || '';
          const beforeClass = document.documentElement.className;
          const beforeText = (document.getElementById('root')?.innerText || '').slice(0, 400);
          try {
            el.click();
          } catch (err) {
            failedControls.push('Click threw on ' + (el.innerText || el.getAttribute('aria-label') || el.tagName));
            continue;
          }
          const afterAria = el.getAttribute('aria-checked') || el.getAttribute('aria-selected') || '';
          const afterClass = document.documentElement.className;
          const afterText = (document.getElementById('root')?.innerText || '').slice(0, 400);
          testedControls.push(el.tagName);

          const isAlreadySelectedTab = el.getAttribute('role') === 'tab' && beforeAria === 'true';
          if (!isAlreadySelectedTab && beforeAria === afterAria && beforeClass === afterClass && beforeText === afterText) {
            failedControls.push('Control had no observable state change: ' + (el.innerText || el.getAttribute('aria-label') || el.getAttribute('role') || el.tagName).trim());
          }
        }

        // Visual layout & broken-media checks (Vision Loop trigger)
        const horizontalOverflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        const brokenImages = Array.from(document.querySelectorAll('img'))
          .filter((img) => img.complete && img.naturalWidth === 0 && img.getAttribute('src'))
          .map((img) => img.getAttribute('src'))
          .slice(0, 6);

        const accessibilityViolations = [];
        const unlabeledControls = Array.from(document.querySelectorAll('button, input, select, textarea, [role="button"]'))
          .filter((el) => {
            const text = (el.textContent || '').trim();
            return !text && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.getAttribute('title');
          })
          .slice(0, 12)
          .map((el) => 'Unlabeled interactive control: ' + el.tagName.toLowerCase());
        accessibilityViolations.push(...unlabeledControls);
        const imagesWithoutAlt = Array.from(document.querySelectorAll('img:not([alt])')).slice(0, 12);
        accessibilityViolations.push(...imagesWithoutAlt.map(() => 'Image is missing alt text.'));
        const duplicateIds = Array.from(document.querySelectorAll('[id]'))
          .map((el) => el.id)
          .filter((id, index, all) => id && all.indexOf(id) !== index)
          .filter((id, index, all) => all.indexOf(id) === index)
          .slice(0, 12);
        accessibilityViolations.push(...duplicateIds.map((id) => 'Duplicate DOM id: ' + id));
        const documentDirection = document.documentElement.dir || getComputedStyle(document.documentElement).direction || '';
        const rtlViolations = [];
        if (${JSON.stringify(Boolean(options?.rtlExpected))}) {
          const leftAlignedText = Array.from(document.querySelectorAll('main, [role="main"], form'))
            .filter((el) => getComputedStyle(el).direction !== 'rtl')
            .slice(0, 6);
          rtlViolations.push(...leftAlignedText.map((el) => 'Primary RTL surface is not rtl: ' + el.tagName.toLowerCase()));
        }

        return {
          rootTextLength: rootText.length,
          rootChildCount,
          testedCount: testedControls.length,
          failedControls,
          horizontalOverflowPx,
          brokenImages,
          accessibilityViolations,
          documentDirection,
          rtlViolations,
        };
      })()`,
    });

    const probe = evalRes?.result?.value ?? {
      rootTextLength: 0,
      rootChildCount: 0,
      testedCount: 0,
      failedControls: [],
    };

    try {
      ws.close();
    } catch {
      /* ignore */
    }

    const isBlank = probe.rootChildCount === 0 || probe.rootTextLength < 10;
    const failedControls: string[] = Array.isArray(probe.failedControls) ? probe.failedControls : [];
    const horizontalOverflowPx = Number(probe.horizontalOverflowPx ?? 0);
    const brokenImages: string[] = Array.isArray(probe.brokenImages) ? probe.brokenImages : [];

    const quality = evaluatePreviewQuality({
      rootTextLength: Number(probe.rootTextLength) || 0,
      rootChildCount: Number(probe.rootChildCount) || 0,
      failedControls,
      horizontalOverflowPx,
      brokenImages,
      accessibilityViolations: Array.isArray(probe.accessibilityViolations) ? probe.accessibilityViolations : [],
      rtlExpected: Boolean(options?.rtlExpected),
      documentDirection: String(probe.documentDirection || ''),
      rtlViolations: Array.isArray(probe.rtlViolations) ? probe.rtlViolations : [],
      desktopScreenshotCaptured: screenshots.some((shot) => shot.viewport === 'desktop'),
      mobileScreenshotCaptured: screenshots.some((shot) => shot.viewport === 'mobile'),
    });

    if (isBlank) {
      pageErrors.push('Rendered #root container is blank or empty (possible black/white screen crash).');
    }

    if (horizontalOverflowPx > 12) {
      pageErrors.push(
        `Visual Layout Defect (Mobile 390px): horizontal overflow detected (${horizontalOverflowPx}px wider than viewport). Fix responsive layout/overflow-x.`,
      );
    }

    for (const src of brokenImages) {
      failedAssets.push(`Broken <img> (naturalWidth=0): ${src}`);
    }

    const passed = quality.passed && pageErrors.length === 0 && consoleErrors.length === 0 && failedAssets.length === 0;

    return {
      passed,
      mode: 'headless-cdp',
      url,
      httpStatus: 200,
      rootTextLength: Number(probe.rootTextLength) || 0,
      rootChildCount: Number(probe.rootChildCount) || 0,
      consoleErrors,
      pageErrors,
      failedAssets,
      interactiveCheck: {
        testedControls: Number(probe.testedCount) || 0,
        passedControls: Math.max(0, (Number(probe.testedCount) || 0) - failedControls.length),
        failedControls,
      },
      quality,
      screenshots: screenshots.length > 0 ? screenshots : undefined,
      summary: passed
        ? `پیش‌نمایش در مرورگر واقعی تأیید شد (${probe.rootTextLength} کاراکتر رندرشده، بدون خطای کنسول).`
        : [
            pageErrors.length ? `خطای زمان اجرا: ${pageErrors[0]}` : '',
            consoleErrors.length ? `خطای کنسول: ${consoleErrors[0]}` : '',
            failedAssets.length ? `فایل ناموفق: ${failedAssets[0]}` : '',
            failedControls.length ? `کنترل بی‌عملکرد: ${failedControls[0]}` : '',
          ]
            .filter(Boolean)
            .join(' | '),
    };
  } catch (error) {
    throw new PreviewAuditUnavailableError(
      `Headless browser verification failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    try {
      child.kill('SIGKILL');
    } catch {
      /* ignore */
    }
  }
}

export function formatPreviewAuditForAutoHeal(audit: PreviewAuditResult): string {
  if (audit.passed) {
    return '';
  }

  const lines = [`CodeArt Headless Browser Preview Audit FAILED on ${audit.url}:`];

  if (audit.pageErrors.length > 0) {
    lines.push('Runtime / Page Errors:', ...audit.pageErrors.map((e) => `- ${e}`));
  }

  if (audit.consoleErrors.length > 0) {
    lines.push('Browser Console Errors:', ...audit.consoleErrors.map((e) => `- ${e}`));
  }

  if (audit.failedAssets.length > 0) {
    lines.push('Failed Network Assets:', ...audit.failedAssets.map((e) => `- ${e}`));
  }

  if (audit.interactiveCheck?.failedControls.length) {
    lines.push('Non-responsive / Dead UI Controls:', ...audit.interactiveCheck.failedControls.map((e) => `- ${e}`));
  }

  if (audit.quality && !audit.quality.passed) {
    lines.push(
      'Functional / Visual / Responsive / Accessibility / RTL Findings:',
      ...formatPreviewQualityFindings(audit.quality).map((e) => `- ${e}`),
    );
  }

  return lines.join('\n');
}
