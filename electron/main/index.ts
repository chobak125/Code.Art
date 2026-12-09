/// <reference types="vite/client" />
import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import electron, { app, BrowserWindow, dialog, ipcMain, protocol, session } from 'electron';
import log from 'electron-log';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import * as pkg from '../../package.json';
import { setupMenu } from './ui/menu';
import { createWindow } from './ui/window';
import { setupAutoUpdater } from './utils/auto-update';
import {
  abortCodexExec,
  checkCodexCliStatus,
  loginCodexCliWithBrowser,
  logoutCodexCli,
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

const activeLocalShells = new Map<string, ChildProcess>();

function registerDesktopIpcHandlers(getMainWindow: () => BrowserWindow | null) {
  ipcMain.handle('codeart:desktop:get-version', () => app.getVersion());

  ipcMain.handle('codeart:vault:get-api-keys', () => readLocalApiKeys());
  ipcMain.handle('codeart:vault:save-api-keys', (_event, keys: Record<string, string>) => {
    saveLocalApiKeys(keys || {});
    return true;
  });

  ipcMain.handle('codeart:vault:get-auth', () => {
    const serverUrl = (store.get('desktop:serverUrl') as string | undefined) || '';
    const token = readVaultSecret('desktopToken');

    return { serverUrl, token };
  });

  ipcMain.handle('codeart:vault:save-auth', (_event, payload: { serverUrl?: string; token?: string | null }) => {
    if (typeof payload?.serverUrl === 'string') {
      store.set('desktop:serverUrl', payload.serverUrl.trim());
    }

    if (payload?.token !== undefined) {
      saveVaultSecret('desktopToken', payload.token);
    }

    return true;
  });

  ipcMain.handle('codeart:codex:status', async () => {
    return checkCodexCliStatus(process.env);
  });

  ipcMain.handle('codeart:codex:login', async () => {
    return loginCodexCliWithBrowser();
  });

  ipcMain.handle('codeart:codex:logout', async () => {
    return logoutCodexCli();
  });

  ipcMain.handle('codeart:codex:get-workspace-dir', () => {
    return (store.get('desktop:workspaceDir') as string | undefined) || null;
  });

  ipcMain.handle('codeart:codex:set-workspace-dir', (_event, dir: string | null) => {
    if (!dir) {
      store.delete('desktop:workspaceDir');
    } else {
      store.set('desktop:workspaceDir', path.resolve(dir));
    }

    return true;
  });

  ipcMain.handle('codeart:codex:select-workspace-dir', async () => {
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

  ipcMain.handle('codeart:codex:read-snapshot', async (_event, dir: string) => {
    if (!dir) {
      return [];
    }

    return readLocalWorkspaceSnapshot(dir, 250);
  });

  ipcMain.handle('codeart:codex:read-file', async (_event, payload: { workspaceDir: string; relativePath: string }) => {
    const target = resolveSafeLocalPath(payload.workspaceDir, payload.relativePath);
    return fs.readFile(target, 'utf8');
  });

  ipcMain.handle(
    'codeart:codex:write-file',
    async (_event, payload: { workspaceDir: string; relativePath: string; content: string }) => {
      const target = resolveSafeLocalPath(payload.workspaceDir, payload.relativePath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, payload.content, 'utf8');

      return true;
    },
  );

  ipcMain.handle(
    'codeart:codex:run',
    async (
      _event,
      payload: {
        requestId: string;
        workspaceDir: string;
        prompt: string;
        model?: string;
        fullAuto?: boolean;
        chatMode?: 'build' | 'discuss';
        images?: Array<{ label: string; dataUrl: string }>;
      },
    ) => {
      if (!payload?.workspaceDir || !payload?.prompt) {
        return { started: false, error: 'مسیر پروژه محلی یا متن دستور نامعتبر است.' };
      }

      const savedImagePaths: string[] = [];

      if (Array.isArray(payload.images) && payload.images.length > 0) {
        const auditDir = path.join(path.resolve(payload.workspaceDir), '.codeart', 'audit');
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
        workspaceDir: payload.workspaceDir,
        prompt: payload.prompt,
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

  ipcMain.handle('codeart:codex:abort', (_event, requestId: string) => {
    return abortCodexExec(requestId);
  });

  ipcMain.handle('codeart:codex:replay', (_event, payload: { runId: string; afterSequence?: number }) => {
    return replayDesktopCodexRun(
      path.join(app.getPath('userData'), 'execution-runs'),
      payload.runId,
      payload.afterSequence ?? 0,
    );
  });

  ipcMain.handle(
    'codeart:local-shell:run',
    (_event, payload: { processId: string; workspaceDir: string; command: string }) => {
      if (!payload?.workspaceDir || !payload?.command) {
        return { started: false };
      }

      const child = spawn(payload.command, {
        cwd: path.resolve(payload.workspaceDir),
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      activeLocalShells.set(payload.processId, child);

      const emit = (evt: Record<string, unknown>) => {
        const win = getMainWindow();

        if (win && !win.isDestroyed()) {
          win.webContents.send('codeart:local-shell:event', evt);
        }
      };

      child.stdout?.on('data', (d: Buffer) => {
        emit({ processId: payload.processId, type: 'stdout', data: Buffer.from(d).toString('utf8') });
      });

      child.stderr?.on('data', (d: Buffer) => {
        emit({ processId: payload.processId, type: 'stderr', data: Buffer.from(d).toString('utf8') });
      });

      child.on('close', (code) => {
        activeLocalShells.delete(payload.processId);
        emit({ processId: payload.processId, type: 'exit', code: code ?? 0 });
      });

      child.on('error', (err) => {
        activeLocalShells.delete(payload.processId);
        emit({ processId: payload.processId, type: 'stderr', data: err.message });
        emit({ processId: payload.processId, type: 'exit', code: 1 });
      });

      return { started: true };
    },
  );

  ipcMain.handle('codeart:local-shell:stop', (_event, processId: string) => {
    const child = activeLocalShells.get(processId);

    if (!child) {
      return false;
    }

    activeLocalShells.delete(processId);

    try {
      child.kill('SIGTERM');
      return true;
    } catch {
      return false;
    }
  });
}

let activeMainWindow: BrowserWindow | null = null;

function getConfiguredRemoteServer(): { origin: string; wsOrigin: string; token: string | null } | null {
  const rawUrl = (store.get('desktop:serverUrl') as string | undefined)?.trim();

  if (!rawUrl) {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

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
