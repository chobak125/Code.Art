// This boundary wrapper intentionally re-exports the runtime-neutral shared contract.
// eslint-disable-next-line no-restricted-imports
export {
  appendCodexPermissionArgs,
  resolveCodexPermissionPolicy,
  type CodexChatMode,
  type CodexPermissionPolicy,
} from '../../../shared/codex-permission-policy';
