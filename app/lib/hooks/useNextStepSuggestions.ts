import { useEffect, useRef, useState } from 'react';
import { getMessageText } from '~/lib/persistence/messageMigration';
import { projectDbStore } from '~/lib/stores/projectDb';
import { workbenchStore } from '~/lib/stores/workbench';
import type { NextStepSuggestion } from '~/routes/api.suggestions';

export function useNextStepSuggestions(input: {
  messages: Array<{ id?: string; role: string; [key: string]: unknown }>;
  isStreaming: boolean;
  chatStarted: boolean;
  model?: string;
  providerName?: string;
}) {
  const [suggestions, setSuggestions] = useState<NextStepSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const lastGeneratedForIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!input.chatStarted || input.isStreaming || input.messages.length < 2) {
      if (input.isStreaming) {
        setSuggestions([]);
      }

      return undefined;
    }

    const lastMessage = input.messages[input.messages.length - 1];

    if (!lastMessage || lastMessage.role !== 'assistant') {
      return undefined;
    }

    const msgKey = `${lastMessage.id || input.messages.length}:${getMessageText(lastMessage as any).length}`;

    if (lastGeneratedForIdRef.current === msgKey) {
      return undefined;
    }

    const lastText = getMessageText(lastMessage as any).trim();

    if (lastText.length < 20) {
      return undefined;
    }

    lastGeneratedForIdRef.current = msgKey;

    const controller = new AbortController();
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

    void fetch('/api/suggestions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        recentMessages,
        filePaths,
        internalDbActive,
        model: input.model,
        provider: input.providerName,
      }),
    })
      .then(async (resp) => {
        if (!resp.ok) {
          return;
        }

        const data = (await resp.json()) as { suggestions?: NextStepSuggestion[] };

        if (Array.isArray(data.suggestions)) {
          setSuggestions(data.suggestions);
        }
      })
      .catch(() => {
        /* ignore aborted or network errors */
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [input.chatStarted, input.isStreaming, input.messages, input.model, input.providerName]);

  return {
    suggestions,
    loading,
    clearSuggestions: () => setSuggestions([]),
  };
}
