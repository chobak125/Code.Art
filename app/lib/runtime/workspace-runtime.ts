import type {
  BufferEncoding,
  DirEnt,
  PathWatcherEvent,
  PreviewMessage,
  WebContainer,
  WebContainerProcess,
} from '@webcontainer/api';

export type WorkspaceRuntimeMode = 'docker' | 'webcontainer';

export interface WorkspaceRuntimeProcess {
  readonly input: WritableStream<string>;
  readonly output: ReadableStream<string>;
  readonly exit: Promise<number>;
  kill(): void;
  resize(dimensions: { cols: number; rows: number }): void;
}

export interface WorkspaceRuntimeFS {
  mkdir(path: string, options?: { recursive?: boolean }): Promise<string | undefined | void>;
  writeFile(
    path: string,
    data: string | Uint8Array,
    options?: BufferEncoding | { encoding?: BufferEncoding },
  ): Promise<void>;
  readFile(path: string, encoding?: BufferEncoding | null): Promise<string | Uint8Array>;
  readdir(path: string, options?: { withFileTypes?: boolean }): Promise<Array<string | DirEnt<string>>>;
  rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>;
}

export interface WorkspaceSearchMatch {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface WorkspaceRuntimeStatus {
  mode: WorkspaceRuntimeMode;
  dockerAvailable: boolean;
  workspaceId: string;
  containerName?: string;
  state: 'running' | 'stopped' | 'creating' | 'uninitialized';
  ports: Array<{ containerPort: number; hostPort: number; previewUrl: string }>;
  limits: {
    cpus: string;
    memory: string;
    pids: number;
    maxDiskMb: number;
  };
}

export interface WorkspaceRuntime {
  readonly workdir: string;
  readonly mode: WorkspaceRuntimeMode;
  readonly fs: WorkspaceRuntimeFS;
  spawn(
    command: string,
    args?: string[],
    options?: {
      cwd?: string;
      env?: Record<string, string | number | boolean>;
      output?: boolean;
      terminal?: { cols: number; rows: number };
    },
  ): Promise<WorkspaceRuntimeProcess | WebContainerProcess>;
  setPreviewScript?(scriptSrc: string): Promise<void>;
  on(event: 'port', listener: (port: number, type: 'open' | 'close', url: string) => void): () => void;
  on(event: 'preview-message', listener: (message: PreviewMessage) => void): () => void;
  on(event: 'server-ready' | 'error', listener: (...args: any[]) => void): () => void;
  internal: {
    watchPaths(
      options: { include?: string[]; exclude?: string[]; includeContent?: boolean },
      callback: (events: PathWatcherEvent[]) => void,
    ): () => void;
  };
  search?(
    query: string,
    options?: { path?: string; maxResults?: number; caseSensitive?: boolean },
  ): Promise<WorkspaceSearchMatch[]>;
  getStatus?(): Promise<WorkspaceRuntimeStatus>;
  stopContainer?(): Promise<void>;
}

export function asWebContainerCompatible(runtime: WorkspaceRuntime): WebContainer {
  return runtime as unknown as WebContainer;
}
