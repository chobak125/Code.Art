export type CodexChatMode = 'build' | 'discuss';

export interface CodexPermissionPolicy {
  sandbox: 'read-only' | 'workspace-write';
  approvalPolicy: 'never' | 'automatic-review';
  dangerousBypass: false;
}

export function resolveCodexPermissionPolicy(chatMode: CodexChatMode): CodexPermissionPolicy {
  return {
    sandbox: chatMode === 'discuss' ? 'read-only' : 'workspace-write',
    approvalPolicy: chatMode === 'discuss' ? 'never' : 'automatic-review',
    dangerousBypass: false,
  };
}

export function appendCodexPermissionArgs(args: string[], chatMode: CodexChatMode): void {
  const policy = resolveCodexPermissionPolicy(chatMode);

  if (policy.approvalPolicy === 'automatic-review') {
    args.push('--approve-for-me');
  } else {
    args.push('-s', policy.sandbox, '-c', 'approval_policy=never');
  }
}
