import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import {
  listRepositoryWorkspaces,
  manageRepositoryWorkspace,
  type RepositoryWorkspaceSummary,
} from '~/utils/repositoryImportClient';

const ACTIVE_WORKSPACE_KEY = 'codeart.activeRepositoryWorkspaceId';

export function RepositoryWorkspaceManager() {
  const [workspaces, setWorkspaces] = useState<RepositoryWorkspaceSummary[]>([]);
  const [activeId, setActiveId] = useState('');

  const refresh = async () => {
    try {
      setWorkspaces(await listRepositoryWorkspaces());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'فهرست workspaceها بارگذاری نشد.');
    }
  };

  useEffect(() => {
    setActiveId(localStorage.getItem(ACTIVE_WORKSPACE_KEY) || '');
    void refresh();
  }, []);

  if (workspaces.length === 0) {
    return null;
  }

  const activate = (workspaceId: string) => {
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId);
    setActiveId(workspaceId);
    toast.success('workspace فعال شد.');
  };

  const runAction = async (action: 'rollback' | 'cleanup', workspaceId: string) => {
    try {
      await manageRepositoryWorkspace(action, workspaceId);

      if (action === 'cleanup' && activeId === workspaceId) {
        localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
        setActiveId('');
      }

      await refresh();
      toast.success(action === 'rollback' ? 'workspace به نسخه قبلی بازگردانده شد.' : 'workspace پاک شد.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'عملیات workspace ناموفق بود.');
    }
  };

  return (
    <section className="mx-auto mb-4 w-full max-w-3xl rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-3 text-left">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-bolt-elements-textPrimary">Repository workspaces</h2>
        <button type="button" className="text-xs text-bolt-elements-textSecondary" onClick={() => void refresh()}>
          Refresh
        </button>
      </div>
      <div className="space-y-2">
        {workspaces.map((workspace) => (
          <div
            key={workspace.workspaceId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-bolt-elements-borderColor p-2"
          >
            <button type="button" className="min-w-0 text-left" onClick={() => activate(workspace.workspaceId)}>
              <div className="truncate text-sm font-medium text-bolt-elements-textPrimary">
                {workspace.sourceName} {activeId === workspace.workspaceId ? '• active' : ''}
              </div>
              <div className="text-xs text-bolt-elements-textSecondary">
                {workspace.source} · {workspace.fileCount.toLocaleString()} files · {workspace.workspaceId}
              </div>
            </button>
            <div className="flex gap-2 text-xs">
              {workspace.hasRollback && (
                <button
                  type="button"
                  className="text-amber-600"
                  onClick={() => void runAction('rollback', workspace.workspaceId)}
                >
                  Rollback
                </button>
              )}
              <button
                type="button"
                className="text-red-600"
                onClick={() => void runAction('cleanup', workspace.workspaceId)}
              >
                Cleanup
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
