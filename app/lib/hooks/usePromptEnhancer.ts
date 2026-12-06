import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import type { ProviderInfo } from '~/types/model';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('usePromptEnhancement');
const RESPONSE_IDLE_TIMEOUT_MS = 120_000;
const RATE_LIMIT_STREAM_MARKER = '\u0000bolt-prompt-enhancer-rate-limited\u0000';

export function usePromptEnhancer() {
  const [enhancingPrompt, setEnhancingPrompt] = useState(false);
  const [promptEnhanced, setPromptEnhanced] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  const resetEnhancer = useCallback(() => {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setEnhancingPrompt(false);
    setPromptEnhanced(false);
  }, []);

  useEffect(() => resetEnhancer, [resetEnhancer]);

  const enhancePrompt = async (
    input: string,
    setInput: (value: string) => void,
    model: string,
    provider: ProviderInfo,
    apiKeys?: Record<string, string>,
  ) => {
    activeRequest.current?.abort();

    const request = new AbortController();
    activeRequest.current = request;
    setEnhancingPrompt(true);
    setPromptEnhanced(false);

    const requestBody: any = {
      message: input,
      model,
      provider,
    };

    if (apiKeys) {
      requestBody.apiKeys = apiKeys;
    }

    let idleTimer: ReturnType<typeof setTimeout> | undefined;

    try {
      const response = await fetch('/api/enhancer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: request.signal,
      });

      request.signal.throwIfAborted();

      if (!response.ok || !response.body) {
        let message = `بهبود پرامپت ناموفق بود (HTTP ${response.status})`;

        try {
          const responseBody: unknown = await response.json();

          if (
            typeof responseBody === 'object' &&
            responseBody !== null &&
            'message' in responseBody &&
            typeof responseBody.message === 'string'
          ) {
            message = responseBody.message;
          }
        } catch {
          // Keep the HTTP status message when the endpoint did not return JSON.
        }

        const error = new Error(message) as Error & { statusCode?: number };
        error.statusCode = response.status;
        throw error;
      }

      const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true });
      const reader = response.body.getReader();

      let enhancedInput = '';
      let hasContent = false;

      const refreshTimeout = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          request.abort();
        }, RESPONSE_IDLE_TIMEOUT_MS);
      };

      refreshTimeout();

      while (true) {
        const next = await reader.read();

        if (next.done) {
          break;
        }

        refreshTimeout();
        request.signal.throwIfAborted();

        const text = decoder.decode(next.value, { stream: true });
        enhancedInput += text;

        if (enhancedInput.includes(RATE_LIMIT_STREAM_MARKER)) {
          const error = new Error(
            'درخواست بهبود پرامپت به محدودیت نرخ برخورد کرد. کمی بعد دوباره تلاش کنید.',
          ) as Error & {
            statusCode?: number;
          };
          error.statusCode = 429;
          throw error;
        }

        hasContent ||= text.trim().length > 0;

        if (text && hasContent) {
          setInput(enhancedInput);
        }
      }

      const trailing = decoder.decode();

      if (trailing) {
        enhancedInput += trailing;
        hasContent ||= trailing.trim().length > 0;
      }

      if (hasContent) {
        setInput(enhancedInput);
        setPromptEnhanced(true);
      } else {
        setInput(input);
      }
    } catch (error) {
      if (activeRequest.current === request) {
        const wasAborted = request.signal.aborted;
        request.abort();
        setInput(input);
        logger.error(error);

        if (!wasAborted) {
          const statusCode = (error as { statusCode?: number })?.statusCode;
          const message = error instanceof Error ? error.message : 'لطفاً دوباره تلاش کنید.';

          toast.error(
            statusCode === 429 || /rate limit|too many requests/i.test(message)
              ? 'درخواست بهبود پرامپت به محدودیت نرخ برخورد کرد. کمی بعد دوباره تلاش کنید.'
              : `خطا در بهبود پرامپت: ${message}`,
          );
        }
      }
    } finally {
      clearTimeout(idleTimer);

      if (activeRequest.current === request) {
        activeRequest.current = null;
        setEnhancingPrompt(false);
      }
    }
  };

  return { enhancingPrompt, promptEnhanced, enhancePrompt, resetEnhancer };
}
