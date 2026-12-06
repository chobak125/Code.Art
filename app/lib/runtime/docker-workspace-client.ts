import type { BufferEncoding, DirEnt, PathWatcherEvent } from '@webcontainer/api';
import { atom } from 'nanostores';
import type {
  WorkspaceRuntime,
  WorkspaceRuntimeProcess,
  WorkspaceRuntimeStatus,
  WorkspaceSearchMatch,
} from './workspace-runtime';
import { getApiBaseUrl, getClientHeaders } from '~/lib/stores/auth';
import { WORK_DIR } from '~/utils/constants';

class SimpleEmitter {
  #listeners = new Map<string, Set<(...args: any[]) => void>>();

  on(event: string, listener: (...args: any[]) => void) {
    let set = this.#listeners.get(event);

    if (!set) {
      set = new Set();
      this.#listeners.set(event, set);
    }

    set.add(listener);
  }

  off(event: string, listener: (...args: any[]) => void) {
    this.#listeners.get(event)?.delete(listener);
  }

  emit(event: string, ...args: any[]) {
    const set = this.#listeners.get(event);

    if (!set) {
      return;
    }

    for (const fn of set) {
      try {
        fn(...args);
      } catch (err) {
        console.error('[SimpleEmitter] Listener error:', err);
      }
    }
  }
}

export const runtimeStatusStore = atom<WorkspaceRuntimeStatus | null>(null);

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';

  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);

  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const baseUrl = getApiBaseUrl();

  const response = await fetch(`${baseUrl}${url}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
    const err = new Error(data.message || `خطای سرور (${response.status})`) as Error & { code?: string };

    if (data.code) {
      err.code = data.code;
    }

    throw err;
  }

  return response.json() as Promise<T>;
}

export class DockerWorkspaceClient implements WorkspaceRuntime {
  readonly workdir = WORK_DIR;
  readonly mode = 'docker' as const;

  #workspaceId: string;
  #emitter = new SimpleEmitter();
  #eventSource: EventSource | null = null;
  #openPorts = new Set<number>();
  #ptyRebinders = new Set<(nextWorkspaceId: string) => void>();

  constructor(workspaceId = 'default') {
    this.#workspaceId = workspaceId;
  }

  get workspaceId() {
    return this.#workspaceId;
  }

  async initialize(): Promise<void> {
    await this.ensureContainer();
    this.#connectEvents();
  }

  async setWorkspaceId(workspaceId: string): Promise<void> {
    const clean = workspaceId || 'default';

    if (clean === this.#workspaceId && this.#eventSource) {
      return;
    }

    this.#workspaceId = clean;
    this.#disconnectEvents();
    await this.ensureContainer();
    this.#connectEvents();

    for (const rebind of this.#ptyRebinders) {
      rebind(clean);
    }
  }

  async ensureContainer(): Promise<void> {
    try {
      const data = await postJson<{
        ok: boolean;
        workspace?: {
          workspaceId: string;
          containerName: string;
          state: 'running' | 'stopped' | 'creating' | 'uninitialized';
          ports: Array<{ containerPort: number; hostPort: number; previewUrl: string }>;
          openPorts: number[];
        };
      }>('/api/runtime/workspace', {
        workspaceId: this.#workspaceId,
        action: 'ensure',
      });

      if (data.workspace) {
        const current = runtimeStatusStore.get();
        runtimeStatusStore.set({
          mode: 'docker',
          dockerAvailable: true,
          workspaceId: data.workspace.workspaceId,
          containerName: data.workspace.containerName,
          state: data.workspace.state,
          ports: data.workspace.ports,
          limits: current?.limits || { cpus: '1.0', memory: '1024m', pids: 128, maxDiskMb: 512 },
        });
        this.#syncOpenPorts(data.workspace.ports, data.workspace.openPorts || []);
      }
    } catch (error) {
      console.warn('[DockerWorkspaceClient] Container ensure deferred:', error);
    }
  }

  #syncOpenPorts(ports: Array<{ containerPort: number; hostPort: number; previewUrl: string }>, openPorts: number[]) {
    const openSet = new Set(openPorts);

    for (const prevPort of this.#openPorts) {
      if (!openSet.has(prevPort)) {
        this.#openPorts.delete(prevPort);

        const mapping = ports.find((p) => p.containerPort === prevPort);
        const url = mapping?.previewUrl || `/preview/${encodeURIComponent(this.#workspaceId)}/${prevPort}`;
        this.#emitter.emit('port', prevPort, 'close', url);
      }
    }

    for (const p of ports) {
      if (openSet.has(p.containerPort) && !this.#openPorts.has(p.containerPort)) {
        this.#openPorts.add(p.containerPort);
        this.#emitter.emit('port', p.containerPort, 'open', p.previewUrl);
        this.#emitter.emit('server-ready', p.containerPort, p.previewUrl);
      }
    }
  }

  #disconnectEvents() {
    if (this.#eventSource) {
      this.#eventSource.close();
      this.#eventSource = null;
    }

    this.#openPorts.clear();
  }

  #connectEvents() {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }

    this.#disconnectEvents();

    const es = new EventSource(`/api/runtime/events?workspaceId=${encodeURIComponent(this.#workspaceId)}`, {
      withCredentials: true,
    });

    es.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          fsType?: 'add_dir' | 'change' | 'remove_file' | 'add_file' | 'remove_dir';
          port?: number;
          action?: 'open' | 'close';
          url?: string;
          path?: string;
          ports?: Array<{ containerPort: number; hostPort: number; previewUrl: string }>;
          openPorts?: number[];
          state?: 'running' | 'stopped';
        };

        if (msg.type === 'ready' && Array.isArray(msg.ports)) {
          this.#syncOpenPorts(msg.ports, msg.openPorts || []);
        } else if (msg.type === 'port' && typeof msg.port === 'number' && msg.action && msg.url) {
          if (msg.action === 'open') {
            this.#openPorts.add(msg.port);
            this.#emitter.emit('port', msg.port, 'open', msg.url);
            this.#emitter.emit('server-ready', msg.port, msg.url);
          } else {
            this.#openPorts.delete(msg.port);
            this.#emitter.emit('port', msg.port, 'close', msg.url);
          }
        } else if (msg.type === 'fs-change' && msg.path) {
          const fsType = msg.fsType || 'change';
          const targetPath = msg.path;

          if (fsType === 'remove_file' || fsType === 'remove_dir' || fsType === 'add_dir') {
            this.#emitter.emit('fs-watch', [
              {
                type: fsType,
                path: targetPath,
              } as PathWatcherEvent,
            ]);
          } else {
            void this.fs
              .readFile(targetPath)
              .then((buffer) => {
                this.#emitter.emit('fs-watch', [
                  {
                    type: fsType,
                    path: targetPath,
                    buffer: buffer instanceof Uint8Array ? buffer : undefined,
                  } as PathWatcherEvent,
                ]);
              })
              .catch(() => undefined);
          }
        } else if (msg.type === 'container-status' && msg.state) {
          const curr = runtimeStatusStore.get();

          if (curr) {
            runtimeStatusStore.set({ ...curr, state: msg.state });
          }
        }
      } catch {
        /* ignore malformed SSE event */
      }
    };

    this.#eventSource = es;
  }

  readonly fs = {
    mkdir: async (targetPath: string, options?: { recursive?: boolean }): Promise<string | undefined | void> => {
      await postJson('/api/runtime/fs', {
        op: 'mkdir',
        workspaceId: this.#workspaceId,
        path: targetPath,
        recursive: options?.recursive ?? true,
      });

      return targetPath;
    },

    writeFile: async (
      targetPath: string,
      data: string | Uint8Array,
      _options?: BufferEncoding | { encoding?: BufferEncoding },
    ): Promise<void> => {
      const isBinary = data instanceof Uint8Array;
      const encoded = isBinary ? uint8ToBase64(data) : String(data);

      await postJson('/api/runtime/fs', {
        op: 'writeFile',
        workspaceId: this.#workspaceId,
        path: targetPath,
        content: encoded,
        isBase64: isBinary,
      });
    },

    readFile: async (targetPath: string, encoding?: BufferEncoding | null): Promise<string | Uint8Array> => {
      const res = await postJson<{ contentBase64: string }>('/api/runtime/fs', {
        op: 'readFile',
        workspaceId: this.#workspaceId,
        path: targetPath,
      });

      const bytes = base64ToUint8(res.contentBase64 || '');

      if (encoding) {
        return new TextDecoder(encoding === 'utf8' ? 'utf-8' : encoding).decode(bytes);
      }

      return bytes;
    },

    readdir: async (
      targetPath: string,
      options?: { withFileTypes?: boolean },
    ): Promise<Array<string | DirEnt<string>>> => {
      const res = await postJson<{
        entries: Array<{ name: string; isDirectory: boolean; isFile: boolean }>;
      }>('/api/runtime/fs', {
        op: 'readdir',
        workspaceId: this.#workspaceId,
        path: targetPath,
      });

      if (options?.withFileTypes) {
        return res.entries.map((entry) => ({
          name: entry.name,
          isDirectory: () => entry.isDirectory,
          isFile: () => entry.isFile,
        })) as DirEnt<string>[];
      }

      return res.entries.map((entry) => entry.name);
    },

    rm: async (targetPath: string, options?: { recursive?: boolean; force?: boolean }): Promise<void> => {
      await postJson('/api/runtime/fs', {
        op: 'rm',
        workspaceId: this.#workspaceId,
        path: targetPath,
        recursive: Boolean(options?.recursive),
        force: Boolean(options?.force),
      });
    },
  };

  async spawn(
    command: string,
    args: string[] = [],
    options?: {
      cwd?: string;
      env?: Record<string, string | number | boolean>;
      output?: boolean;
      terminal?: { cols: number; rows: number };
    },
  ): Promise<WorkspaceRuntimeProcess> {
    const isInteractiveShell = command === '/bin/jsh' || command === 'jsh' || Boolean(options?.terminal);

    if (isInteractiveShell && typeof window !== 'undefined' && typeof WebSocket !== 'undefined') {
      return this.#spawnInteractivePty(args, options);
    }

    return this.#spawnOneShotExec(command, args, options);
  }

  #spawnInteractivePty(
    args: string[],
    options?: { terminal?: { cols: number; rows: number } },
  ): WorkspaceRuntimeProcess {
    let cols = options?.terminal?.cols ?? 80;
    let rows = options?.terminal?.rows ?? 24;

    const enableOsc = args.includes('--osc') ? '1' : '0';
    const pendingInput: string[] = [];

    let activeWs: WebSocket | null = null;
    let closedByConsumer = false;
    let rebinding = false;
    let reconnectAttempts = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const closingSockets = new WeakSet<WebSocket>();

    let resolveExit!: (code: number) => void;

    const exit = new Promise<number>((res) => {
      resolveExit = res;
    });

    const buildWsUrl = (wsId: string) => {
      const base = getApiBaseUrl();

      if (base) {
        try {
          const parsed = new URL(base);
          const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';

          return `${wsProto}//${parsed.host}/ws/runtime/terminal?workspaceId=${encodeURIComponent(
            wsId,
          )}&cols=${cols}&rows=${rows}&osc=${enableOsc}`;
        } catch {
          /* fallback cleanly to window host */
        }
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

      return `${protocol}//${window.location.host}/ws/runtime/terminal?workspaceId=${encodeURIComponent(
        wsId,
      )}&cols=${cols}&rows=${rows}&osc=${enableOsc}`;
    };

    let rebinderFn: (nextWsId: string) => void = () => undefined;

    const output = new ReadableStream<string>({
      start: (controller) => {
        const connectSocket = (wsId: string) => {
          const ws = new WebSocket(buildWsUrl(wsId));
          activeWs = ws;

          ws.onopen = () => {
            reconnectAttempts = 0;

            while (pendingInput.length > 0) {
              const chunk = pendingInput.shift()!;
              ws.send(chunk);
            }
          };

          ws.onmessage = (event) => {
            if (ws === activeWs) {
              controller.enqueue(typeof event.data === 'string' ? event.data : String(event.data));
            }
          };

          ws.onerror = () => {
            if (ws === activeWs && !rebinding && !closingSockets.has(ws) && !closedByConsumer) {
              controller.enqueue('\r\n[خطا در اتصال وب‌سوکت ترمینال]\r\n');
            }
          };

          ws.onclose = (ev) => {
            if (ws !== activeWs || rebinding || closingSockets.has(ws)) {
              return;
            }

            if (!closedByConsumer && ev.code !== 1000 && reconnectAttempts < 3) {
              reconnectAttempts += 1;
              reconnectTimer = setTimeout(() => {
                if (!closedByConsumer && ws === activeWs) {
                  connectSocket(this.#workspaceId);
                }
              }, 800 * reconnectAttempts);

              return;
            }

            this.#ptyRebinders.delete(rebinderFn);

            let exitCode = 0;

            const m = ev.reason?.match(/exit:(-?\d+)/);

            if (m) {
              exitCode = Number(m[1]);
            }

            try {
              controller.close();
            } catch {
              /* already closed */
            }
            resolveExit(exitCode);
          };
        };

        rebinderFn = (nextWsId: string) => {
          if (closedByConsumer) {
            return;
          }

          if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
          }

          rebinding = true;

          const prev = activeWs;
          activeWs = null;

          if (prev) {
            closingSockets.add(prev);

            if (prev.readyState === WebSocket.OPEN || prev.readyState === WebSocket.CONNECTING) {
              prev.close();
            }
          }

          rebinding = false;
          reconnectAttempts = 0;
          connectSocket(nextWsId);
        };

        this.#ptyRebinders.add(rebinderFn);
        connectSocket(this.#workspaceId);
      },
      cancel: () => {
        closedByConsumer = true;

        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }

        this.#ptyRebinders.delete(rebinderFn);

        if (activeWs) {
          closingSockets.add(activeWs);

          if (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING) {
            activeWs.close();
          }
        }
      },
    });

    const input = new WritableStream<string>({
      write(chunk) {
        if (activeWs?.readyState === WebSocket.OPEN) {
          activeWs.send(chunk);
        } else if (activeWs?.readyState === WebSocket.CONNECTING) {
          pendingInput.push(chunk);
        }
      },
    });

    return {
      input,
      output,
      exit,
      kill: () => {
        closedByConsumer = true;

        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }

        this.#ptyRebinders.delete(rebinderFn);

        if (activeWs) {
          closingSockets.add(activeWs);

          if (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING) {
            activeWs.close();
          }
        }
      },
      resize: (dims: { cols: number; rows: number }) => {
        cols = dims.cols;
        rows = dims.rows;

        if (activeWs?.readyState === WebSocket.OPEN) {
          activeWs.send(JSON.stringify({ type: 'resize', cols: dims.cols, rows: dims.rows }));
        }
      },
    };
  }

  #spawnOneShotExec(
    command: string,
    args: string[],
    options?: { cwd?: string; env?: Record<string, string | number | boolean> },
  ): WorkspaceRuntimeProcess {
    const abortController = new AbortController();

    let resolveExit!: (code: number) => void;

    const exit = new Promise<number>((res) => {
      resolveExit = res;
    });

    const workspaceId = this.#workspaceId;

    const output = new ReadableStream<string>({
      async start(controller) {
        try {
          const response = await fetch(`${getApiBaseUrl()}/api/runtime/exec`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
            signal: abortController.signal,
            body: JSON.stringify({
              workspaceId,
              command,
              args,
              cwd: options?.cwd,
              env: options?.env,
            }),
          });

          if (!response.ok || !response.body) {
            const errData = (await response.json().catch(() => ({}))) as { message?: string };
            controller.enqueue(`${errData.message || 'خطا در اجرای دستور'}\n`);
            controller.close();
            resolveExit(1);

            return;
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();

          let buffer = '';
          let finalCode = 0;

          while (true) {
            const { value, done } = await reader.read();

            if (done) {
              break;
            }

            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const line of lines) {
              if (!line.trim()) {
                continue;
              }

              try {
                const evt = JSON.parse(line) as { type: string; data?: string; code?: number };

                if ((evt.type === 'stdout' || evt.type === 'stderr') && evt.data) {
                  controller.enqueue(evt.data);
                } else if (evt.type === 'exit') {
                  finalCode = evt.code ?? 0;
                }
              } catch {
                controller.enqueue(line);
              }
            }
          }

          controller.close();
          resolveExit(finalCode);
        } catch {
          try {
            controller.close();
          } catch {
            /* ignore */
          }
          resolveExit(1);
        }
      },
      cancel() {
        abortController.abort();
      },
    });

    const input = new WritableStream<string>({
      write() {
        /* one-shot exec stdin handled non-interactively */
      },
    });

    return {
      input,
      output,
      exit,
      kill: () => abortController.abort(),
      resize: () => undefined,
    };
  }

  async setPreviewScript(_scriptSrc: string): Promise<void> {
    // Handled natively via preview reverse proxy on Docker runtime
  }

  on(event: 'port' | 'preview-message' | 'server-ready' | 'error', listener: (...args: any[]) => void): () => void {
    this.#emitter.on(event, listener);

    return () => {
      this.#emitter.off(event, listener);
    };
  }

  internal = {
    watchPaths: (
      _options: { include?: string[]; exclude?: string[]; includeContent?: boolean },
      callback: (events: PathWatcherEvent[]) => void,
    ): (() => void) => {
      this.#emitter.on('fs-watch', callback);

      return () => {
        this.#emitter.off('fs-watch', callback);
      };
    },
  };

  async search(
    query: string,
    options?: { path?: string; maxResults?: number; caseSensitive?: boolean },
  ): Promise<WorkspaceSearchMatch[]> {
    const res = await postJson<{ matches: WorkspaceSearchMatch[] }>('/api/runtime/search', {
      workspaceId: this.#workspaceId,
      query,
      path: options?.path,
      maxResults: options?.maxResults,
      caseSensitive: options?.caseSensitive,
    });

    return res.matches || [];
  }

  async getStatus(): Promise<WorkspaceRuntimeStatus> {
    const res = await fetch(
      `${getApiBaseUrl()}/api/runtime/status?workspaceId=${encodeURIComponent(this.#workspaceId)}`,
      {
        credentials: 'same-origin',
        headers: getClientHeaders(),
      },
    );

    const status = (await res.json()) as WorkspaceRuntimeStatus;
    runtimeStatusStore.set(status);

    return status;
  }

  async stopContainer(): Promise<void> {
    await postJson('/api/runtime/workspace', {
      workspaceId: this.#workspaceId,
      action: 'stop',
    });

    const curr = runtimeStatusStore.get();

    if (curr) {
      runtimeStatusStore.set({ ...curr, state: 'stopped', ports: [] });
    }
  }
}
