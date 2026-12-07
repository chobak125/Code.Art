import { describe, expect, it, vi } from 'vitest';
import { fetchWithRetry, withRetry } from './retry';

describe('retry utilities', () => {
  it('retries transient errors and succeeds on subsequent attempt', async () => {
    let calls = 0;

    const result = await withRetry(
      async () => {
        calls++;

        if (calls < 3) {
          throw new Error('ECONNRESET network timeout');
        }

        return 'ok';
      },
      { retries: 2, baseDelayMs: 5, maxDelayMs: 20 },
    );

    expect(result).toBe('ok');
    expect(calls).toBe(3);
  });

  it('does not retry non-transient auth errors (401/403)', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new Error('401 Unauthorized: Invalid API key');
        },
        { retries: 2, baseDelayMs: 5 },
      ),
    ).rejects.toThrow('401');
    expect(calls).toBe(1);
  });

  it('retries 503 responses in fetchWithRetry and returns 200 on recovery', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    vi.stubGlobal('fetch', fetchMock);

    try {
      const resp = await fetchWithRetry('/api/clarify', { method: 'POST' }, { retries: 2, baseDelayMs: 5 });
      expect(resp.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
