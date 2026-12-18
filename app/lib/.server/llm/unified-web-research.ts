import { webFetch, webSearch, type WebFetchResult, type WebSearchResult } from '~/lib/services/webTools.server';

const PRE_RESEARCH_TIMEOUT_MS = 4_500;

async function searchWithTavily(query: string, limit: number, apiKey: string): Promise<WebSearchResult[]> {
  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: limit,
      search_depth: 'basic',
    }),
    signal: AbortSignal.timeout(PRE_RESEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Tavily error ${response.status}`);
  }

  const data = (await response.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };

  return (data.results ?? [])
    .filter((item) => item.url && item.title)
    .slice(0, limit)
    .map((item) => ({
      title: String(item.title),
      url: String(item.url),
      snippet: String(item.content ?? '').slice(0, 320),
    }));
}

async function searchWithSerper(query: string, limit: number, apiKey: string): Promise<WebSearchResult[]> {
  const response = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': apiKey,
    },
    body: JSON.stringify({ q: query, num: limit }),
    signal: AbortSignal.timeout(PRE_RESEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Serper error ${response.status}`);
  }

  const data = (await response.json()) as { organic?: Array<{ title?: string; link?: string; snippet?: string }> };

  return (data.organic ?? [])
    .filter((item) => item.link && item.title)
    .slice(0, limit)
    .map((item) => ({
      title: String(item.title),
      url: String(item.link),
      snippet: String(item.snippet ?? '').slice(0, 320),
    }));
}

export async function enhancedWebSearch(
  query: string,
  limit = 5,
  env?: Record<string, string | undefined>,
): Promise<WebSearchResult[]> {
  const tavilyKey = env?.TAVILY_API_KEY || process.env.TAVILY_API_KEY;
  const serperKey = env?.SERPER_API_KEY || process.env.SERPER_API_KEY;

  if (tavilyKey) {
    try {
      const results = await searchWithTavily(query, limit, tavilyKey);

      if (results.length > 0) {
        return results;
      }
    } catch {
      // Fall through to keyless search
    }
  }

  if (serperKey) {
    try {
      const results = await searchWithSerper(query, limit, serperKey);

      if (results.length > 0) {
        return results;
      }
    } catch {
      // Fall through to keyless search
    }
  }

  return webSearch(query, limit);
}

/**
 * Raw search transport only. Deciding *what* to investigate and turning results
 * into planning input is the job of the read-only plan research agents in
 * `./plan-research.ts`, which is why this module deliberately has no prompt or
 * decision logic of its own.
 */
export async function enhancedWebFetch(url: string): Promise<WebFetchResult> {
  return webFetch(url);
}
