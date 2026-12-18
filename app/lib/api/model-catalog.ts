import type { ModelInfo } from '~/lib/modules/llm/types';

/**
 * The model-catalog endpoints (`/api/models`, `/api/models/:provider`) answer
 * `{ modelList: ModelInfo[] }` only when they succeed. On 401, 402 or a provider
 * rate limit they answer an error body instead, and the callers used to cast that
 * body to the success shape and spread the missing array:
 *
 * - inside a state updater that throws **during render**, which React reports as
 *   an application error and unmounts the whole chat shell;
 * - inside a promise chain it silently wiped the selector down to the Codex list.
 *
 * A transient rate limit is not a reason to lose the user's model list, so the
 * payload is validated here once and callers treat `null` as "keep what you have".
 */
export function readModelCatalog(payload: unknown): ModelInfo[] | null {
  const modelList = (payload as { modelList?: unknown } | null | undefined)?.modelList;

  return Array.isArray(modelList) ? (modelList as ModelInfo[]) : null;
}
