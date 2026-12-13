import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const ipc = {
  invoke(...args: unknown[]) {
    return ipcRenderer.invoke('ipcTest', ...args);
  },
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  on(channel: string, func: Function) {
    const f = (event: IpcRendererEvent, ...args: unknown[]) => func(...[event, ...args]);
    ipcRenderer.on(channel, f);

    return () => {
      ipcRenderer.removeListener(channel, f);
    };
  },
};

const codeartDesktop = {
  isDesktop: true,
  platform: process.platform,
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('codeart:desktop:get-version'),
  vault: {
    getApiKeys: (): Promise<Record<string, string>> => ipcRenderer.invoke('codeart:vault:get-api-keys'),
    saveApiKeys: (keys: Record<string, string>): Promise<boolean> =>
      ipcRenderer.invoke('codeart:vault:save-api-keys', keys),
    getAuth: (): Promise<{ serverUrl: string; connected: boolean }> => ipcRenderer.invoke('codeart:vault:get-auth'),
    connect: (payload: { serverUrl: string; email: string; password: string }): Promise<{ connected: boolean }> =>
      ipcRenderer.invoke('codeart:vault:connect', payload),
    disconnect: (): Promise<boolean> => ipcRenderer.invoke('codeart:vault:disconnect'),
  },
  continuation: {
    sync: (workspaceId: string) => ipcRenderer.invoke('codeart:continuation:sync', workspaceId),
  },
  codex: {
    checkStatus: () => ipcRenderer.invoke('codeart:codex:status'),
    login: () => ipcRenderer.invoke('codeart:codex:login'),
    logout: () => ipcRenderer.invoke('codeart:codex:logout'),
    getWorkspaceDir: (): Promise<string | null> => ipcRenderer.invoke('codeart:codex:get-workspace-dir'),
    selectWorkspaceDir: (): Promise<string | null> => ipcRenderer.invoke('codeart:codex:select-workspace-dir'),
    readSnapshot: () => ipcRenderer.invoke('codeart:codex:read-snapshot'),
    readFile: (relativePath: string): Promise<string> =>
      ipcRenderer.invoke('codeart:codex:read-file', { relativePath }),
    writeFile: (relativePath: string, content: string): Promise<boolean> =>
      ipcRenderer.invoke('codeart:codex:write-file', { relativePath, content }),
    deleteFile: (relativePath: string): Promise<boolean> =>
      ipcRenderer.invoke('codeart:codex:delete-file', { relativePath }),
    runPrompt: (payload: {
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
    }): Promise<{ started: boolean; error?: string }> => ipcRenderer.invoke('codeart:codex:run', payload),
    abort: (requestId: string): Promise<boolean> => ipcRenderer.invoke('codeart:codex:abort', requestId),
    replay: (runId: string, afterSequence = 0) => ipcRenderer.invoke('codeart:codex:replay', { runId, afterSequence }),
    onEvent: (
      callback: (event: {
        requestId: string;
        type: 'chunk' | 'log' | 'error' | 'done' | 'progress';
        text?: string;
        exitCode?: number;
        progress?: { label: string; status: 'in-progress' | 'complete'; message: string };
        runId?: string;
        event?: unknown;
      }) => void,
    ) => {
      const listener = (_event: IpcRendererEvent, data: any) => callback(data);
      ipcRenderer.on('codeart:codex:event', listener);

      return () => ipcRenderer.removeListener('codeart:codex:event', listener);
    },
  },
  onMenuEvent: (channel: 'select-workspace' | 'about', callback: () => void) => {
    const full = `codeart:menu:${channel}`;
    const listener = () => callback();
    ipcRenderer.on(full, listener);

    return () => ipcRenderer.removeListener(full, listener);
  },
};

contextBridge.exposeInMainWorld('ipc', ipc);
contextBridge.exposeInMainWorld('codeartDesktop', codeartDesktop);
