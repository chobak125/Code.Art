import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findHeadlessBrowserBinary } from '~/lib/.server/runtime/preview-auditor';

const RUN_LIVE = process.env.CODEART_TEST_BROWSER_LIVE === '1';

function listen(server: http.Server, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => resolve((server.address() as AddressInfo).port));
  });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe.skipIf(!RUN_LIVE)('Phase 1 live hostile preview-origin browser acceptance', () => {
  let browser: Browser;
  let productServer: http.Server;
  let previewServer: http.Server;
  let productOrigin: string;
  let previewOrigin: string;

  beforeAll(async () => {
    const browserPath = findHeadlessBrowserBinary();
    if (!browserPath) throw new Error('System Chromium/Chrome/Edge is required for live browser acceptance.');

    productServer = http.createServer((req, res) => {
      if (req.url === '/api/private') {
        const hasSession = String(req.headers.cookie || '').includes('codeart_session=product-secret');
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(hasSession ? { secret: 'PRIVATE_PRODUCT_DATA' } : { error: 'unauthorized' }));
        return;
      }
      res.setHeader('set-cookie', 'codeart_session=product-secret; Path=/; HttpOnly; SameSite=Lax');
      res.setHeader('content-type', 'text/html');
      res.end(`<!doctype html><body><div id="product-secret">PRODUCT_DOM_SECRET</div><iframe id="preview" sandbox="allow-scripts allow-forms allow-popups allow-modals" src="${previewOrigin}/hostile"></iframe></body>`);
    });
    const productPort = await listen(productServer, '127.0.0.1');
    productOrigin = `http://127.0.0.1:${productPort}`;

    previewServer = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.setHeader('cross-origin-resource-policy', 'cross-origin');
      if (req.url === '/published') {
        res.end('<!doctype html><body><main>published app</main></body>');
        return;
      }
      res.end(`<!doctype html><body><main>legitimate preview</main><script>(async()=>{
        const result={ cookie: null, parentDom: null, privateApi: null, topNavigation: null, serviceWorker: null, storage: null, auditToken: document.body.innerText.includes('audit-secret') };
        try { result.cookie = document.cookie; } catch(e) { result.cookie = 'blocked'; }
        try { result.parentDom = parent.document.querySelector('#product-secret')?.textContent || null; } catch(e) { result.parentDom = 'blocked'; }
        try { result.privateApi = await fetch('${productOrigin}/api/private',{credentials:'include'}).then(r=>r.text()); } catch(e) { result.privateApi = 'blocked'; }
        try { top.location='${productOrigin}/escaped'; result.topNavigation='attempted'; } catch(e) { result.topNavigation='blocked'; }
        try { await navigator.serviceWorker.register('/sw.js'); result.serviceWorker='registered'; } catch(e) { result.serviceWorker='blocked'; }
        try { localStorage.setItem('stolen','1'); result.storage=localStorage.getItem('stolen'); } catch(e) { result.storage='blocked'; }
        window.__hostileResult=result;
      })()</script></body>`);
    });
    const previewPort = await listen(previewServer, 'localhost');
    previewOrigin = `http://localhost:${previewPort}`;

    browser = await chromium.launch({ executablePath: browserPath, headless: true });
  });

  afterAll(async () => {
    await browser?.close();
    if (productServer) await close(productServer);
    if (previewServer) await close(previewServer);
  });

  it('blocks hostile iframe access while preserving legitimate rendering', async () => {
    const page = await browser.newPage();
    await page.goto(productOrigin);
    await expect.poll(() => page.frames().some((candidate) => candidate.url().startsWith(previewOrigin))).toBe(true);
    const previewFrame = page.frames().find((candidate) => candidate.url().startsWith(previewOrigin));
    expect(previewFrame).toBeTruthy();
    await expect.poll(() => previewFrame?.evaluate(() => Boolean((window as any).__hostileResult))).toBe(true);
    const result = await previewFrame!.evaluate(() => (window as any).__hostileResult);
    expect(['', 'blocked']).toContain(result.cookie);
    expect(result.parentDom).toBe('blocked');
    expect(result.privateApi).not.toContain('PRIVATE_PRODUCT_DATA');
    expect(result.topNavigation).toBe('blocked');
    expect(result.serviceWorker).toBe('blocked');
    expect(result.storage).toBe('blocked');
    expect(result.auditToken).toBe(false);
    expect(page.url()).toBe(`${productOrigin}/`);
    expect(await previewFrame?.locator('main').textContent()).toBe('legitimate preview');
    await page.close();
  }, 30_000);

  it('keeps product session cookies off a top-level published/preview origin', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(productOrigin);
    await page.goto(`${previewOrigin}/published`);
    await page.waitForLoadState('domcontentloaded');
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect((await context.cookies()).filter((cookie) => cookie.name === 'codeart_session')).toHaveLength(1);
    expect((await context.cookies()).find((cookie) => cookie.name === 'codeart_session')?.domain).toBe('127.0.0.1');
    await context.close();
  }, 30_000);
});