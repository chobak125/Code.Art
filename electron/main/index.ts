/// <reference types="vite/client" />
import { promises as fs } from 'node:fs';
import path from 'node:path';
import electron, { app, BrowserWindow, dialog, ipcMain, protocol, session, type IpcMainInvokeEvent } from 'electron';
import log from 'electron-log';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import * as pkg from '../../package.json';
import type { WorkspaceContinuationBinding } from '../../shared/workspace-continuation-contract';
import { planWorkspaceContinuation } from '../../shared/workspace-continuation-contract';
import { setupMenu } from './ui/menu';
import { createWindow } from './ui/window';
import { setupAutoUpdater } from './utils/auto-update';
import {
  abortCodexExec,
  applyLocalWorkspaceContinuation,
  checkCodexCliStatus,
  loginCodexCliWithBrowser,
  logoutCodexCli,
  readLocalWorkspaceContinuationSnapshot,
  readLocalWorkspaceSnapshot,
  replayDesktopCodexRun,
  resolveSafeLocalPath,
  spawnCodexExec,
} from './utils/codex-bridge';
import { isDev, DEFAULT_PORT } from './utils/constants';
import { initCookies, storeCookies } from './utils/cookie';
import { reloadOnChange } from './utils/reload';
import { readLocalApiKeys, readVaultSecret, saveLocalApiKeys, saveVaultSecret } from './utils/safe-vault';
import { loadServerBuild, serveAsset } from './utils/serve';
import { store } from './utils/store';
import { initViteServer, viteServer } from './utils/vite-server';

Object.assign(console, log.functions);
app.setName('CodeArt');

// Log unhandled errors
process.on('uncaughtException', async (error) => {
  console.log('Uncaught Exception:', error);
});

process.on('unhandledRejection', async (error) => {
  console.log('Unhandled Rejection:', error);
});

(() => {
  const root = global.process.env.APP_PATH_ROOT ?? import.meta.env.VITE_APP_PATH_ROOT;

  if (root === undefined) {
    return;
  }

  if (!path.isAbsolute(root)) {
    console.log('APP_PATH_ROOT must be absolute path.');
    global.process.exit(1);
  }

  const subdirName = pkg.name;

  for (const [key, val] of [
    ['appData', ''],
    ['userData', subdirName],
    ['sessionData', subdirName],
  ] as const) {
    app.setPath(key, path.join(root, val));
  }

  app.setAppLogsPath(path.join(root, subdirName, 'Logs'));
})();

declare global {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  var __electron__: typeof electron;
}

function requireTrustedDesktopSender(event: IpcMainInvokeEvent, getMainWindow: () => BrowserWindow | null): void {
  const win = getMainWindow();

  if (
    !win ||
    win.isDestroyed() ||
    event.sender !== win.webContents ||
    event.senderFrame !== win.webContents.mainFrame
  ) {
    throw new Error('درخواست IPC از renderer معتبر CodeArt صادر نشده است.');
  }
}

function getGrantedWorkspaceDir(): string {
  const saved = store.get('desktop:workspaceDir');

  if (typeof saved !== 'string' || !path.isAbsolute(saved)) {
    throw new Error('ابتدا پوشه پروژه محلی را از پنجره انتخاب پوشه CodeArt انتخاب کنید.');
  }

  return path.resolve(saved);
}

function normalizeDesktopServerUrl(raw: string): string {
  const parsed = new URL(raw.trim());
  const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('سرور دسکتاپ باید HTTPS باشد؛ HTTP فقط برای localhost مجاز است.');
  }

  return parsed.origin;
}

function registerDesktopIpcHandlers(getMainWindow: () => BrowserWindow | null) {
  ipcMain.handle('codeart:desktop:get-version', (event) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return app.getVersion();
  });

  ipcMain.handle('codeart:vault:get-api-keys', (event) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return readLocalApiKeys();
  });
  ipcMain.handle('codeart:vault:save-api-keys', (event, keys: Record<string, string>) => {
    requireTrustedDesktopSender(event, getMainWindow);
    saveLocalApiKeys(keys || {});

    return true;
  });

  ipcMain.handle('codeart:vault:get-auth', (event) => {
    requireTrustedDesktopSender(event, getMainWindow);

    const serverUrl = (store.get('desktop:serverUrl') as string | undefined) || '';

    return { serverUrl, connected: Boolean(readVaultSecret('desktopToken')) };
  });

  ipcMain.handle(
    'codeart:vault:connect',
    async (event, payload: { serverUrl: string; email: string; password: string }) => {
      requireTrustedDesktopSender(event, getMainWindow);

      const serverUrl = normalizeDesktopServerUrl(payload?.serverUrl || '');

      const response = await fetch(`${serverUrl}/api/auth/desktop-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CodeArt-Client': 'electron' },
        body: JSON.stringify({ email: payload?.email?.trim(), password: payload?.password }),
      });

      const data = (await response.json().catch(() => ({}))) as { token?: string; message?: string };

      if (!response.ok || !data.token) {
        throw new Error(data.message || 'اتصال به حساب کاربری CodeArt ناموفق بود.');
      }

      saveVaultSecret('desktopToken', data.token);
      store.set('desktop:serverUrl', serverUrl);

      return { connected: true };
    },
  );

  ipcMain.handle('codeart:vault:disconnect', async (event) => {
    requireTrustedDesktopSender(event, getMainWindow);

    const serverUrl = store.get('desktop:serverUrl');
    const token = readVaultSecret('desktopToken');

    if (typeof serverUrl === 'string' && token) {
      await fetch(`${serverUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'X-CodeArt-Client': 'electron' },
      }).catch(() => undefined);
    }

    saveVaultSecret('desktopToken', null);

    return true;
  });

  ipcMain.handle('codeart:codex:status', async (event) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return checkCodexCliStatus(process.env);
  });

  ipcMain.handle('codeart:codex:login', async (event) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return loginCodexCliWithBrowser();
  });

  ipcMain.handle('codeart:codex:logout', async (event) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return logoutCodexCli();
  });

  ipcMain.handle('codeart:codex:get-workspace-dir', (event) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return (store.get('desktop:workspaceDir') as string | undefined) || null;
  });

  ipcMain.handle('codeart:codex:select-workspace-dir', async (event) => {
    requireTrustedDesktopSender(event, getMainWindow);

    const win = getMainWindow();

    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'انتخاب پوشه پروژه محلی در CodeArt',
          properties: ['openDirectory', 'createDirectory'],
        })
      : await dialog.showOpenDialog({
          title: 'انتخاب پوشه پروژه محلی در CodeArt',
          properties: ['openDirectory', 'createDirectory'],
        });

    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }

    const chosen = path.resolve(res.filePaths[0]);
    store.set('desktop:workspaceDir', chosen);

    return chosen;
  });

  ipcMain.handle('codeart:continuation:sync', async (event, rawWorkspaceId: string) => {
    requireTrustedDesktopSender(event, getMainWindow);

    const workspaceId = String(rawWorkspaceId || '').trim();

    if (!workspaceId || workspaceId.length > 80) {
      throw new Error('شناسه پروژه سرور نامعتبر است.');
    }

    const localWorkspaceDir = getGrantedWorkspaceDir();
    const remote = getConfiguredRemoteServer();

    if (!remote?.token) {
      throw new Error('ابتدا اپلیکیشن دسکتاپ را به حساب سرور CodeArt متصل کنید.');
    }

    const localSnapshot = await readLocalWorkspaceContinuationSnapshot(localWorkspaceDir);
    const existingBinding = store.get('desktop:continuationBinding') as WorkspaceContinuationBinding | undefined;

    const sameBinding =
      existingBinding?.localWorkspaceDir === localWorkspaceDir && existingBinding.serverWorkspaceId === workspaceId;

    const baseManifest = sameBinding ? existingBinding.baseManifest : null;
    const headers = { Authorization: `Bearer ${remote.token}`, 'X-CodeArt-Client': 'electron' };

    const snapshotResponse = await fetch(
      `${remote.origin}/api/runtime/workspace?workspaceId=${encodeURIComponent(workspaceId)}&continuation=1`,
      { headers },
    );

    if (!snapshotResponse.ok) {
      throw new Error('دریافت snapshot پروژه سرور ناموفق بود.');
    }

    const { snapshot: serverSnapshot } = (await snapshotResponse.json()) as {
      snapshot: Awaited<ReturnType<typeof readLocalWorkspaceContinuationSnapshot>>;
    };
    const plan = planWorkspaceContinuation({
      base: baseManifest,
      local: localSnapshot.manifest,
      server: serverSnapshot.manifest,
    });

    if (plan.conflicts.length > 0) {
      return { appliedCount: 0, conflicts: plan.conflicts.map((item) => item.relativePath), deletePaths: [] };
    }

    const pushResponse = await fetch(`${remote.origin}/api/runtime/workspace`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'continue-push', workspaceId, baseManifest, localSnapshot }),
    });
    const pushResult = (await pushResponse.json()) as {
      snapshot?: typeof serverSnapshot;
      appliedPaths?: string[];
      conflicts?: Array<{ relativePath: string }>;
      message?: string;
    };

    if (pushResponse.status === 409) {
      return {
        appliedCount: 0,
        conflicts: (pushResult.conflicts ?? []).map((item) => item.relativePath),
        deletePaths: [],
      };
    }

    if (!pushResponse.ok || !pushResult.snapshot) {
      throw new Error(pushResult.message || 'همگام‌سازی امن پروژه با سرور ناموفق بود.');
    }

    const finalSnapshot = pushResult.snapshot;
    const finalFiles = new Map(finalSnapshot.files.map((file) => [file.relativePath, file]));

    const filesToLocal = plan.serverChanged
      .map((relativePath) => finalFiles.get(relativePath))
      .filter((file): file is NonNullable<typeof file> => Boolean(file));
    const deletePaths = finalSnapshot.manifest.complete
      ? plan.serverChanged.filter((relativePath) => !finalFiles.has(relativePath))
      : [];
    await applyLocalWorkspaceContinuation({ rootDir: localWorkspaceDir, files: filesToLocal, deletePaths });

    const convergedLocal = await readLocalWorkspaceContinuationSnapshot(localWorkspaceDir);

    const convergence = planWorkspaceContinuation({
      base: finalSnapshot.manifest,
      local: convergedLocal.manifest,
      server: finalSnapshot.manifest,
    });

    if (convergence.localChanged.length > 0) {
      throw new Error('همگام‌سازی کامل نشد و binding ذخیره نشد؛ فایل‌های محلی را بررسی کنید.');
    }

    store.set('desktop:continuationBinding', {
      version: 1,
      localWorkspaceDir,
      serverWorkspaceId: workspaceId,
      baseManifest: convergedLocal.manifest,
      updatedAt: new Date().toISOString(),
    } satisfies WorkspaceContinuationBinding);

    return {
      appliedCount: (pushResult.appliedPaths?.length ?? 0) + filesToLocal.length + deletePaths.length,
      conflicts: [],
      deletePaths,
    };
  });

  ipcMain.handle('codeart:codex:read-snapshot', async (event) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return readLocalWorkspaceSnapshot(getGrantedWorkspaceDir(), 250);
  });

  ipcMain.handle('codeart:codex:read-file', async (event, payload: { relativePath: string }) => {
    requireTrustedDesktopSender(event, getMainWindow);

    const target = resolveSafeLocalPath(getGrantedWorkspaceDir(), payload?.relativePath || '');

    return fs.readFile(target, 'utf8');
  });

  ipcMain.handle('codeart:codex:write-file', async (event, payload: { relativePath: string; content: string }) => {
    requireTrustedDesktopSender(event, getMainWindow);

    const target = resolveSafeLocalPath(getGrantedWorkspaceDir(), payload?.relativePath || '');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, typeof payload?.content === 'string' ? payload.content : '', 'utf8');

    return true;
  });

  ipcMain.handle('codeart:codex:delete-file', async (event, payload: { relativePath: string }) => {
    requireTrustedDesktopSender(event, getMainWindow);

    const target = resolveSafeLocalPath(getGrantedWorkspaceDir(), payload?.relativePath || '');
    await fs.rm(target, { force: true });

    return true;
  });

  ipcMain.handle(
    'codeart:codex:run',
    async (
      event,
      payload: {
        requestId: string;
        prompt: string;
        canonicalRequest?: {
          version: 1;
          prompt: string;
          model?: string;
          provider?: string;
          mode?: 'build' | 'discuss';
          projectId?: string;
          workspaceId?: string;
          conversation?: Array<{ role: string; text: string }>;
          files?: Record<string, unknown>;
          lockedFiles?: string[];
          rulesSkills?: unknown[];
          images?: unknown[];
          terminalAttachments?: unknown[];
          capabilities?: Record<string, boolean>;
        };
        model?: string;
        fullAuto?: boolean;
        chatMode?: 'build' | 'discuss';
        images?: Array<{ label: string; dataUrl: string }>;
      },
    ) => {
      requireTrustedDesktopSender(event, getMainWindow);

      if (!payload?.requestId || !payload?.prompt) {
        return { started: false, error: 'مسیر پروژه محلی یا متن دستور نامعتبر است.' };
      }

      const workspaceDir = getGrantedWorkspaceDir();

      const savedImagePaths: string[] = [];

      if (Array.isArray(payload.images) && payload.images.length > 0) {
        const auditDir = resolveSafeLocalPath(workspaceDir, '.codeart/audit');
        await fs.mkdir(auditDir, { recursive: true }).catch(() => undefined);

        for (let i = 0; i < Math.min(payload.images.length, 4); i++) {
          const img = payload.images[i];
          const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i.exec(img.dataUrl || '');

          if (!match) {
            continue;
          }

          const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
          const safeLabel = (img.label || `screenshot-${i + 1}.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
          const targetImgPath = path.join(auditDir, safeLabel.endsWith(`.${ext}`) ? safeLabel : `${safeLabel}.${ext}`);
          await fs.writeFile(targetImgPath, Buffer.from(match[2], 'base64')).catch(() => undefined);
          savedImagePaths.push(targetImgPath);
        }
      }

      spawnCodexExec({
        requestId: payload.requestId,
        workspaceDir,
        prompt: payload.prompt,
        canonicalRequest: payload.canonicalRequest,
        model: payload.model,
        fullAuto: payload.fullAuto,
        chatMode: payload.chatMode,
        imagePaths: savedImagePaths.length > 0 ? savedImagePaths : undefined,
        journalDir: path.join(app.getPath('userData'), 'execution-runs'),
        onEvent: (evt) => {
          const win = getMainWindow();

          if (win && !win.isDestroyed()) {
            win.webContents.send('codeart:codex:event', evt);
          }
        },
      });

      return { started: true };
    },
  );

  ipcMain.handle('codeart:codex:abort', (event, requestId: string) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return abortCodexExec(requestId);
  });

  ipcMain.handle('codeart:codex:replay', (event, payload: { runId: string; afterSequence?: number }) => {
    requireTrustedDesktopSender(event, getMainWindow);
    return replayDesktopCodexRun(
      path.join(app.getPath('userData'), 'execution-runs'),
      payload.runId,
      payload.afterSequence ?? 0,
    );
  });
}

let activeMainWindow: BrowserWindow | null = null;

function getConfiguredRemoteServer(): { origin: string; wsOrigin: string; token: string | null } | null {
  const rawUrl = (store.get('desktop:serverUrl') as string | undefined)?.trim();

  if (!rawUrl) {
    return null;
  }

  try {
    const parsed = new URL(normalizeDesktopServerUrl(rawUrl));

    const origin = parsed.origin;
    const localOrigin = `http://localhost:${DEFAULT_PORT}`;

    if (origin === localOrigin || origin === `http://127.0.0.1:${DEFAULT_PORT}`) {
      return null;
    }

    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';

    return {
      origin,
      wsOrigin: `${wsProtocol}//${parsed.host}`,
      token: readVaultSecret('desktopToken'),
    };
  } catch {
    return null;
  }
}

async function proxyDesktopRemoteApiRequest(req: Request, targetUrl: string, token: string | null): Promise<Response> {
  const headers = new Headers(req.headers);
  headers.delete('host');
  headers.set('x-codeart-client', 'electron');

  if (token && !headers.has('authorization')) {
    headers.set('authorization', `Bearer ${token}`);
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? await req.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method: req.method,
    headers,
    body,
    redirect: 'manual',
  });

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: upstream.headers,
  });
}

(async () => {
  await app.whenReady();

  await initCookies();

  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const remote = getConfiguredRemoteServer();

    if (remote && (details.url.startsWith(`${remote.origin}/`) || details.url.startsWith(`${remote.wsOrigin}/`))) {
      const requestHeaders = { ...details.requestHeaders };
      requestHeaders['X-CodeArt-Client'] = 'electron';

      if (remote.token && !requestHeaders.Authorization && !requestHeaders.authorization) {
        requestHeaders.Authorization = `Bearer ${remote.token}`;
      }

      callback({ requestHeaders });

      return;
    }

    callback({ requestHeaders: details.requestHeaders });
  });

  const serverBuild = await loadServerBuild();

  protocol.handle('http', async (req) => {
    try {
      const url = new URL(req.url);

      const isLocalDesktopOrigin =
        (url.hostname === 'localhost' || url.hostname === '127.0.0.1') && url.port === `${DEFAULT_PORT}`;

      if (isLocalDesktopOrigin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/preview/'))) {
        const remote = getConfiguredRemoteServer();

        if (remote) {
          return await proxyDesktopRemoteApiRequest(req, `${remote.origin}${url.pathname}${url.search}`, remote.token);
        }
      }
    } catch {
      /* fall through cleanly to standard dev/prod handler */
    }

    if (isDev) {
      return await fetch(req);
    }

    req.headers.append('Referer', req.referrer);

    try {
      const url = new URL(req.url);

      if (url.port !== `${DEFAULT_PORT}`) {
        return await fetch(req);
      }

      const assetPath = path.join(app.getAppPath(), 'build', 'client');
      const res = await serveAsset(req, assetPath);

      if (res) {
        return res;
      }

      const cookies = await session.defaultSession.cookies.get({});

      if (cookies.length > 0) {
        req.headers.set('Cookie', cookies.map((c) => `${c.name}=${c.value}`).join('; '));
        await storeCookies(cookies);
      }

      const handler = createRequestHandler(serverBuild);
      const routerCtx = new RouterContextProvider();
      Object.assign(routerCtx, { cloudflare: { env: process.env }, clientAddress: '127.0.0.1' });

      const result = await handler(req, routerCtx);

      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));

      return new Response(`Error handling request to ${req.url}: ${error.stack ?? error.message}`, {
        status: 500,
        headers: { 'content-type': 'text/plain' },
      });
    }
  });

  const rendererURL = await (isDev
    ? (async () => {
        await initViteServer();

        if (!viteServer) {
          throw new Error('Vite server is not initialized');
        }

        const listen = await viteServer.listen();
        global.__electron__ = electron;
        viteServer.printUrls();

        return `http://localhost:${listen.config.server.port}`;
      })()
    : `http://localhost:${DEFAULT_PORT}`);

  registerDesktopIpcHandlers(() => activeMainWindow);

  const win = createWindow(rendererURL);
  activeMainWindow = win;

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      activeMainWindow = createWindow(rendererURL);
    }
  });

  return win;
})().then((win) => {
  ipcMain.handle('ipcTest', (event, ...args) => console.log('ipc: renderer -> main', { event, ...args }));
  setupMenu(win);

  return win;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

reloadOnChange();

if (process.env.CODEART_ENABLE_AUTO_UPDATE === 'true') {
  setupAutoUpdater();
}
