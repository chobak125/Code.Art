import { EventEmitter } from 'node:events';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let mockHostPort = 0;

vi.mock('node:child_process', () => ({
  spawn: (_cmd: string, args: string[]) => {
    const proc = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
    };
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();

    queueMicrotask(() => {
      if (args[0] === 'port') {
        proc.stdout.emit('data', Buffer.from(`127.0.0.1:${mockHostPort}\n`));
        proc.emit('close', 0);
      } else {
        proc.emit('close', 1);
      }
    });

    return proc;
  },
}));

const {
  handlePreviewHttpRequest,
  resolvePreviewRequestTarget,
  rewritePreviewCssUrls,
  rewritePreviewHtml,
  rewritePreviewModuleImports,
} = await import('../../server/runtime-gateway.mjs');

describe('runtime-gateway preview routing and COEP headers', () => {
  let upstreamServer: http.Server;
  let gatewayServer: http.Server;
  let gatewayPort = 0;

  beforeAll(async () => {
    upstreamServer = http.createServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
        });
        res.end(
          '<!doctype html><html><head><title>App</title></head><body><script type="module" src="/src/main.tsx"></script></body></html>',
        );

        return;
      }

      if (req.url === '/src/main.tsx' || req.url === '/@vite/client') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(`// served ${req.url} for ${req.headers.host}`);

        return;
      }

      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => {
      upstreamServer.listen(0, '127.0.0.1', () => {
        const addr = upstreamServer.address();
        mockHostPort = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    gatewayServer = http.createServer(async (req, res) => {
      const handled = await handlePreviewHttpRequest(req, res, { CODEART_BILLING_MODE: 'open' });

      if (!handled) {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(`codeart-internal:${req.url}`);
      }
    });

    await new Promise<void>((resolve) => {
      gatewayServer.listen(0, '127.0.0.1', () => {
        const addr = gatewayServer.address();
        gatewayPort = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => gatewayServer.close(() => resolve()));
    await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
  });

  it('resolves explicit preview routes and Referer-backed subresources while keeping CodeArt internal paths separate', () => {
    expect(resolvePreviewRequestTarget({ url: '/preview/ws-1/5173/', headers: {} })).toEqual({
      workspaceId: 'ws-1',
      containerPort: 5173,
      forwardPath: '/',
      search: '',
      explicit: true,
    });

    expect(
      resolvePreviewRequestTarget({
        url: '/src/main.tsx?t=1',
        headers: { referer: 'http://localhost:5173/preview/ws-1/5173/' },
      }),
    ).toEqual({
      workspaceId: 'ws-1',
      containerPort: 5173,
      forwardPath: '/src/main.tsx',
      search: '?t=1',
      explicit: false,
    });

    expect(
      resolvePreviewRequestTarget({
        url: '/inspector-script.js',
        headers: { referer: 'http://localhost:5173/preview/ws-1/5173/' },
      }),
    ).toBeNull();

    expect(
      resolvePreviewRequestTarget({
        url: '/api/chat',
        headers: { referer: 'http://localhost:5173/preview/ws-1/5173/' },
      }),
    ).toBeNull();
  });

  it('sets COEP credentialless + CORP cross-origin, strips X-Frame-Options/frame-ancestors, injects base & inspector, and routes Referer modules', async () => {
    const htmlRes = await fetch(`http://127.0.0.1:${gatewayPort}/preview/ws-1/5173`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
    expect(htmlRes.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(htmlRes.headers.get('x-frame-options')).toBeNull();
    expect(htmlRes.headers.get('content-security-policy')).toContain("object-src 'none'");
    expect(htmlRes.headers.get('content-security-policy')).toContain("base-uri 'self'");
    expect(htmlRes.headers.get('content-security-policy')).not.toContain('frame-ancestors');

    const html = await htmlRes.text();
    expect(html).toContain('<base href="/preview/ws-1/5173/">');
    expect(html).toContain('<script src="/inspector-script.js" defer></script>');

    const modRes = await fetch(`http://127.0.0.1:${gatewayPort}/src/main.tsx`, {
      headers: { Referer: `http://127.0.0.1:${gatewayPort}/preview/ws-1/5173` },
    });
    expect(modRes.status).toBe(200);
    expect(modRes.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
    expect(await modRes.text()).toBe('// served /src/main.tsx for localhost:5173');

    const inspectorRes = await fetch(`http://127.0.0.1:${gatewayPort}/inspector-script.js`, {
      headers: { Referer: `http://127.0.0.1:${gatewayPort}/preview/ws-1/5173` },
    });
    expect(await inspectorRes.text()).toBe('codeart-internal:/inspector-script.js');
  });

  it('includes COEP credentialless header on 401 responses so Chrome never shows ERR_BLOCKED_BY_RESPONSE', async () => {
    const mockRes = {
      statusCode: 200,
      headers: new Map<string, string>(),
      setHeader(k: string, v: string) {
        this.headers.set(k.toLowerCase(), v);
      },
      end(chunk?: unknown) {
        void chunk;
      },
    };

    const handled = await handlePreviewHttpRequest(
      { url: '/preview/ws-1/5173', headers: {} } as unknown as http.IncomingMessage,
      mockRes as unknown as http.ServerResponse,
      { DATABASE_URL: 'postgres://localhost:5432/test', CODEART_BILLING_MODE: 'credits' },
    );

    expect(handled).toBe(true);
    expect(mockRes.statusCode).toBe(401);
    expect(mockRes.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
    expect(mockRes.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  });

  it('rewrites multi-hop Vite HTML, JS module imports, CSS urls, and @vite/client HMR base under /preview/<ws>/<port>', () => {
    const prefix = '/preview/ws-1/5173';

    const html = rewritePreviewHtml(
      '<!doctype html><html><head><script type="module">import { injectIntoGlobalHook } from "/@react-refresh";</script><script type="module" src="/@vite/client"></script></head><body><script type="module" src="/src/main.tsx"></script></body></html>',
      prefix,
    );

    expect(html).toContain(`import { injectIntoGlobalHook } from "${prefix}/@react-refresh"`);
    expect(html).toContain(`src="${prefix}/@vite/client"`);
    expect(html).toContain(`src="${prefix}/src/main.tsx"`);

    const js = rewritePreviewModuleImports(
      'import __r from "/node_modules/.vite/deps/react.js?v=1";\nimport "/src/styles.css";\nexport { App } from "/src/App.tsx";\nconst load = () => import("/chunks/a.js");',
      prefix,
    );

    expect(js).toContain(`import __r from "${prefix}/node_modules/.vite/deps/react.js?v=1"`);
    expect(js).toContain(`import "${prefix}/src/styles.css"`);
    expect(js).toContain(`export { App } from "${prefix}/src/App.tsx"`);
    expect(js).toContain(`import("${prefix}/chunks/a.js")`);

    const viteClient = rewritePreviewModuleImports(
      'import "/node_modules/vite/dist/client/env.mjs";\nconst socketHost = `${importMetaUrl.hostname}:${hmrPort || importMetaUrl.port}${"/"}`;\nconst directSocketHost = "localhost:5173/";\nconst base = "/" || "/";',
      prefix,
      true,
    );

    expect(viteClient).toContain(`import "${prefix}/node_modules/vite/dist/client/env.mjs"`);
    expect(viteClient).toContain(`${prefix}/`);
    expect(viteClient).toContain(`const base = "${prefix}/";`);

    expect(rewritePreviewCssUrls("body{background:url('/assets/bg.png')}", prefix)).toBe(
      `body{background:url('${prefix}/assets/bg.png')}`,
    );
  });
});
