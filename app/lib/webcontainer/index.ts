import { WebContainer } from '@webcontainer/api';
import { DockerWorkspaceClient, runtimeStatusStore } from '~/lib/runtime/docker-workspace-client';
import { asWebContainerCompatible, type WorkspaceRuntimeStatus } from '~/lib/runtime/workspace-runtime';
import { getApiBaseUrl, getClientHeaders } from '~/lib/stores/auth';
import { WORK_DIR_NAME } from '~/utils/constants';
import { cleanStackTrace } from '~/utils/stacktrace';

interface WebContainerContext {
  loaded: boolean;
  mode?: 'docker' | 'webcontainer';
}

export const webcontainerContext: WebContainerContext = import.meta.hot?.data?.webcontainerContext ?? {
  loaded: false,
};

if (import.meta.hot?.data) {
  import.meta.hot.data.webcontainerContext = webcontainerContext;
}

export let webcontainer: Promise<WebContainer> = new Promise(() => {
  // noop for ssr
});

async function detectServerRuntimeMode(): Promise<'docker' | 'webcontainer'> {
  if (import.meta.env.VITE_RUNTIME_BACKEND === 'docker') {
    return 'docker';
  }

  if (import.meta.env.VITE_RUNTIME_BACKEND === 'webcontainer') {
    return 'webcontainer';
  }

  try {
    const response = await fetch(`${getApiBaseUrl()}/api/runtime/status`, {
      credentials: 'same-origin',
      headers: getClientHeaders(),
    });

    if (response.ok) {
      const status = (await response.json()) as WorkspaceRuntimeStatus;
      runtimeStatusStore.set(status);

      if (status.mode === 'docker') {
        return 'docker';
      }
    }
  } catch {
    /* fallback cleanly */
  }

  return 'webcontainer';
}

if (!import.meta.env.SSR) {
  webcontainer =
    import.meta.hot?.data?.webcontainer ??
    Promise.resolve().then(async () => {
      const mode = await detectServerRuntimeMode();
      webcontainerContext.mode = mode;

      if (mode === 'docker') {
        const dockerClient = new DockerWorkspaceClient('default');
        await dockerClient.initialize();
        webcontainerContext.loaded = true;

        return asWebContainerCompatible(dockerClient);
      }

      const wc = await WebContainer.boot({
        coep: 'credentialless',
        workdirName: WORK_DIR_NAME,
        forwardPreviewErrors: true,
      });

      const { workbenchStore } = await import('~/lib/stores/workbench');

      const response = await fetch('/inspector-script.js');
      const inspectorScript = await response.text();
      await wc.setPreviewScript(inspectorScript);

      wc.on('preview-message', (message) => {
        console.log('WebContainer preview message:', message);

        if (message.type === 'PREVIEW_UNCAUGHT_EXCEPTION' || message.type === 'PREVIEW_UNHANDLED_REJECTION') {
          const isPromise = message.type === 'PREVIEW_UNHANDLED_REJECTION';
          const title = isPromise ? 'خطای Promise مدیریت‌نشده در پیش‌نمایش' : 'خطای زمان اجرا در پیش‌نمایش';
          workbenchStore.actionAlert.set({
            type: 'preview',
            title,
            description: 'message' in message ? message.message : 'خطای ناشناخته',
            content: `Error occurred at ${message.pathname}${message.search}${message.hash}\nPort: ${message.port}\n\nStack trace:\n${cleanStackTrace(message.stack || '')}`,
            source: 'preview',
          });
        }
      });

      webcontainerContext.loaded = true;

      return wc;
    });

  if (import.meta.hot?.data) {
    import.meta.hot.data.webcontainer = webcontainer;
  }
}

export async function syncRuntimeWorkspaceId(workspaceId?: string): Promise<void> {
  if (import.meta.env.SSR) {
    return;
  }

  const wc = (await webcontainer) as unknown as {
    mode?: string;
    setWorkspaceId?: (id: string) => Promise<void>;
  };

  if (wc?.mode === 'docker' && typeof wc.setWorkspaceId === 'function') {
    await wc.setWorkspaceId(workspaceId || 'default');
  }
}
