import path from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { isDev } from '../utils/constants';
import { store } from '../utils/store';

export function createWindow(rendererURL: string) {
  console.log('Creating CodeArt Desktop window with URL:', rendererURL);

  const bounds = store.get('bounds');

  const preloadPath = path.join(isDev ? process.cwd() : app.getAppPath(), 'build', 'electron', 'preload', 'index.cjs');

  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'CodeArt — دستیار هوشمند کدنویسی',
    ...bounds,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external links safely in OS browser rather than spawning unmanaged Electron child windows
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith('http://localhost') && !url.startsWith('http://127.0.0.1')) {
      void shell.openExternal(url);
    }

    return { action: 'deny' };
  });

  const rendererOrigin = new URL(rendererURL).origin;
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== rendererOrigin) {
      event.preventDefault();

      if (/^https?:\/\//i.test(url)) {
        void shell.openExternal(url);
      }
    }
  });

  win.loadURL(rendererURL).catch((err) => {
    console.log('Failed to load URL:', err);
  });

  win.webContents.on('did-fail-load', (_, errorCode, errorDescription) => {
    console.log('Failed to load:', errorCode, errorDescription);
  });

  win.webContents.on('did-finish-load', () => {
    win.setTitle('CodeArt — دستیار هوشمند کدنویسی');
  });

  if (isDev) {
    win.webContents.openDevTools();
  }

  const boundsListener = () => {
    store.set('bounds', win.getBounds());
  };
  win.on('moved', boundsListener);
  win.on('resized', boundsListener);

  return win;
}
