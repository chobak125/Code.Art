export function shouldPreserveChatMessagesOnRefresh(options: {
  chatChanged: boolean;
  currentMessageCount: number;
  storedMessageCount: number;
  hasAppliedInitialMessages: boolean;
}): boolean {
  return (
    options.hasAppliedInitialMessages &&
    !options.chatChanged &&
    options.currentMessageCount > 0 &&
    options.storedMessageCount > 0
  );
}

/**
 * A history re-read caused by router revalidation or browser focus changes must
 * not abort the active response. Only a genuine chat switch may stop it.
 */
export function shouldStopActiveStream(options: { chatChanged: boolean; isLoading: boolean }): boolean {
  return options.chatChanged && options.isLoading;
}
