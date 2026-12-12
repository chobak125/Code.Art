import { useEffect, useRef, useState } from 'react';
import { getMessageText } from '~/lib/persistence/messageMigration';
import { getClientHeaders } from '~/lib/stores/auth';
import { projectDbStore } from '~/lib/stores/projectDb';
import { workbenchStore } from '~/lib/stores/workbench';
import type { NextStepSuggestion } from '~/routes/api.suggestions';
import { fetchWithRetry } from '~/utils/retry';

export function useNextStepSuggestions(input: {
  messages: Array<{ id?: string; role: string; [key: string]: unknown }>;
  isStreaming: boolean;
  chatStarted: boolean;
  chatMode?: 'discuss' | 'plan' | 'build';
  model?: string;
  providerName?: string;
}) {
  const [suggestions, setSuggestions] = useState<NextStepSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const activeKeyRef = useRef<string | null>(null);
  const completedKeyRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (input.chatMode !== 'build' || !input.chatStarted || input.isStreaming || input.messages.length < 2) {
      if (input.chatMode !== 'build') {
        abortRef.current?.abort();
        abortRef.current = null;
        activeKeyRef.current = null;
        completedKeyRef.current = null;
        setSuggestions([]);
        setLoading(false);
      }

      if (input.isStreaming) {
        abortRef.current?.abort();
        abortRef.current = null;
        activeKeyRef.current = null;
        setSuggestions([]);
        setLoading(false);
      }

      return undefined;
    }

    const lastMessage = input.messages[input.messages.length - 1];

    if (!lastMessage || lastMessage.role !== 'assistant') {
      return undefined;
    }

    const lastText = getMessageText(lastMessage as any).trim();

    if (lastText.length < 20) {
      return undefined;
    }

    const msgKey = `${lastMessage.id || input.messages.length}:${lastText.slice(0, 80)}`;

    // Already completed or already fetching for this exact assistant message — do NOT abort!
    if (completedKeyRef.current === msgKey || activeKeyRef.current === msgKey) {
      return undefined;
    }

    abortRef.current?.abort();

    const controller = new AbortController();
    abortRef.current = controller;
    activeKeyRef.current = msgKey;
    setLoading(true);

    const recentMessages = input.messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-6)
      .map((m) => ({
        role: m.role,
        text: getMessageText(m as any).slice(0, 1_500),
      }));

    const filePaths = Object.keys(workbenchStore.files.get())
      .map((p) => p.replace(/^\/home\/project\//, ''))
      .slice(0, 80);

    const dbState = projectDbStore.get();
    const internalDbActive = Boolean(dbState?.database?.status === 'active');

    void fetchWithRetry(
      '/api/suggestions',
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
        signal: controller.signal,
        body: JSON.stringify({
          recentMessages,
          filePaths,
          internalDbActive,
          model: input.model,
          provider: input.providerName,
        }),
      },
      { retries: 2 },
    )
      .then(async (resp) => {
        if (!resp.ok) {
          return;
        }

        const data = (await resp.json()) as { suggestions?: NextStepSuggestion[] };

        if (!controller.signal.aborted && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
          completedKeyRef.current = msgKey;
          setSuggestions(data.suggestions);
        }
      })
      .catch(() => {
        /* ignore aborted or network errors */
      })
      .finally(() => {
        if (activeKeyRef.current === msgKey) {
          activeKeyRef.current = null;
          setLoading(false);
        }
      });

    return undefined;
  }, [input.chatMode, input.chatStarted, input.isStreaming, input.messages, input.model, input.providerName]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return {
    suggestions,
    loading,
    clearSuggestions: () => setSuggestions([]),
  };
}
