import { createRequestListener } from '@react-router/node';
import * as dotenv from 'dotenv';
import mime from 'mime';
import { createReadStream, promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RouterContextProvider } from 'react-router';
import {
  attachRuntimeWebSocketGateway,
  closeRuntimeGateway,
  handlePreviewHttpRequest,
  handlePublishedAppRequest,
} from './runtime-gateway.mjs';

dotenv.config({ path: ['.env.local', '.env'], quiet: true });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const clientDir = path.join(rootDir, 'build', 'client');
const serverBuildPath = path.join(rootDir, 'build', 'server', 'index.js');

class NodeRouterContext extends RouterContextProvider {
  constructor(env, clientAddress) {
    super();
    this.cloudflare = { env };
    this.clientAddress = clientAddress;
  }
}

async function tryServeStatic(req, res) {
  if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
    return false;
  }

  const parsedUrl = new URL(req.url, 'http://localhost');
  let decodedPath;

  try {
    decodedPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    return false;
  }

  if (decodedPath === '/') {
    return false;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const fullPath = path.resolve(clientDir, relativePath);

  if (fullPath !== clientDir && !fullPath.startsWith(clientDir + path.sep)) {
    return false;
  }

  let stat;

  try {
    stat = await fs.stat(fullPath);
  } catch {
    return false;
  }

  if (!stat.isFile()) {
    return false;
  }

  const mimeType = mime.getType(fullPath) || 'application/octet-stream';
  const isImmutableAsset = decodedPath.startsWith('/assets/');

  res.statusCode = 200;
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Cache-Control', isImmutableAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');

  if (req.method === 'HEAD') {
    res.end();
    return true;
  }

  createReadStream(fullPath).pipe(res);

  return true;
}

export function applySecurityHeaders(req, res) {
  const pathname = (req.url || '/').split('?')[0];
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');

  // Preview frames must be embeddable inside Workbench; keep SAMEORIGIN for all primary pages
  if (!pathname.startsWith('/preview/')) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }

}

export function handleDesktopCors(req, res) {
  const pathname = (req.url || '/').split('?')[0];

  if (!pathname.startsWith('/api/')) {
    return false;
  }

  const clientHeader = String(req.headers['x-codeart-client'] || '').toLowerCase();
  const origin = req.headers.origin;
  const isElectronOrigin =
    clientHeader === 'electron' ||
    (typeof origin === 'string' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));

  if (!isElectronOrigin && req.method !== 'OPTIONS') {
    return false;
  }

  if (typeof origin === 'string' && isElectronOrigin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else if (clientHeader === 'electron') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CodeArt-Client');
  res.setHeader('Access-Control-Allow-Credentials', 'true');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  return false;
}

async function startServer() {
  const serverBuild = await import(pathToFileURL(serverBuildPath).href);
  const requestListener = createRequestListener({
    build: serverBuild,
    mode: process.env.NODE_ENV || 'production',
    getLoadContext: (_request, client) => new NodeRouterContext(process.env, client?.address),
  });

  const host = process.env.HOST || '0.0.0.0';
  const port = Number(process.env.PORT || 5173);

  const server = http.createServer(async (req, res) => {
    try {
      applySecurityHeaders(req, res);

      if (handleDesktopCors(req, res)) {
        return;
      }

      const publishedServed = await handlePublishedAppRequest(req, res, process.env);

      if (publishedServed) {
        return;
      }

      const proxied = await handlePreviewHttpRequest(req, res, process.env);

      if (proxied) {
        return;
      }

      const served = await tryServeStatic(req, res);

      if (served) {
        return;
      }

      await requestListener(req, res);
    } catch (error) {
      console.error('Unhandled server error:', error);

      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Internal Server Error');
      }
    }
  });

  attachRuntimeWebSocketGateway(server, process.env);

  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down CodeArt server cleanly...`);
    server.close(() => {
      void closeRuntimeGateway().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  server.listen(port, host, () => {
    console.log(`CodeArt server listening on http://${host}:${port}`);
  });
}

if (!process.env.VITEST) {
  startServer().catch((error) => {
    console.error('Failed to start CodeArt server:', error);
    process.exit(1);
  });
}
