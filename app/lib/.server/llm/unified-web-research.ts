import { webFetch, webSearch, type WebFetchResult, type WebSearchResult } from '~/lib/services/webTools.server';

const PRE_RESEARCH_TIMEOUT_MS = 4_500;

const LIVE_DATA_OR_RESEARCH_PATTERNS: RegExp[] = [
  /\b(?:api|live|real[- ]?time|ticker|exchange|crypto|bitcoin|btc|eth|binance|lbank|coingecko|weather|stock|forex|news|docs?|documentation|latest|202[5-9])\b/i,
  /(?:قیمت لحظه[\u200c\s]?ای|صرافی|رمزارز|ارز دیجیتال|سیگنال|فیوچرز|اسپات|آب[\u200c\s]?و[\u200c\s]?هوا|اخبار زنده|نرخ ارز|مستندات|اینترنت|آدرس سایت|وب[\u200c\s]?سرویس)/,
];

export function shouldRunPreBuildWebResearch(prompt: string): boolean {
  const trimmed = prompt.trim();

  if (trimmed.length < 8) {
    return false;
  }

  return LIVE_DATA_OR_RESEARCH_PATTERNS.some((pattern) => pattern.test(trimmed));
}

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

export interface AiWebSearchDecision {
  shouldSearch: boolean;
  queries: string[];
}

export function buildWebSearchDecisionPrompt(userPrompt: string, conversationSummary?: string): string {
  return [
    'Decide whether answering or planning the user request below genuinely requires LIVE web search (e.g., current product benchmarks, up-to-date third-party API docs, live market standards, or explicit web research requested by the user).',
    'For standard software engineering, UI, CRUD, or already-clear requests, return `{"shouldSearch":false,"queries":[]}`.',
    'If live web search IS genuinely helpful, return 1 to 2 short, focused, high-signal search queries (in English for global tech/benchmarks, or Persian for Iran-specific services).',
    'Return ONLY valid JSON: {"shouldSearch": boolean, "queries": string[]}.',
    conversationSummary ? `\n<prior_conversation>\n${conversationSummary.slice(0, 1500)}\n</prior_conversation>` : '',
    `\n<user_request>\n${userPrompt.trim().slice(0, 1500)}\n</user_request>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseWebSearchDecisionJson(raw: string): AiWebSearchDecision {
  const match = String(raw || '').match(/\{[\s\S]*\}/);

  if (!match) {
    return { shouldSearch: false, queries: [] };
  }

  try {
    const parsed = JSON.parse(match[0]) as { shouldSearch?: unknown; queries?: unknown };

    if (!parsed.shouldSearch || !Array.isArray(parsed.queries)) {
      return { shouldSearch: false, queries: [] };
    }

    const queries = parsed.queries
      .filter((q): q is string => typeof q === 'string' && q.trim().length >= 3)
      .map((q) => q.trim().slice(0, 140))
      .slice(0, 2);

    return { shouldSearch: queries.length > 0, queries };
  } catch {
    return { shouldSearch: false, queries: [] };
  }
}

/**
 * AI-Driven Web Research (Lovable / Cursor standard):
 * The AI itself decides whether live web search is needed and formulates targeted queries —
 * zero hardcoded keyword regexes.
 */
export async function runAiDrivenWebResearch(input: {
  userPrompt: string;
  conversationSummary?: string;
  decideWithAi: (decisionPrompt: string) => Promise<string | null>;
  decisionTimeoutMs?: number;
  env?: Record<string, string | undefined>;
  onSearchQuery?: (query: string) => void;
}): Promise<string | undefined> {
  try {
    const decisionPrompt = buildWebSearchDecisionPrompt(input.userPrompt, input.conversationSummary);

    const rawDecision = await Promise.race<string | null>([
      input.decideWithAi(decisionPrompt).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), input.decisionTimeoutMs ?? 4_000)),
    ]);

    if (!rawDecision) {
      return undefined;
    }

    const decision = parseWebSearchDecisionJson(rawDecision);

    if (!decision.shouldSearch || decision.queries.length === 0) {
      return undefined;
    }

    const sections: string[] = [];

    for (const query of decision.queries) {
      input.onSearchQuery?.(query);

      const results = await enhancedWebSearch(query, 4, input.env).catch(() => []);

      if (results.length > 0) {
        sections.push(
          [`Query: "${query}"`, ...results.map((r, i) => `${i + 1}. ${r.title} — ${r.url}\n   ${r.snippet}`)].join(
            '\n',
          ),
        );
      }
    }

    if (sections.length === 0) {
      return undefined;
    }

    return ['LIVE WEB RESEARCH RESULTS (selected by AI for this exact request):', ...sections].join('\n\n');
  } catch {
    return undefined;
  }
}

export async function enhancedWebFetch(url: string): Promise<WebFetchResult> {
  return webFetch(url);
}

export function buildPreResearchQuery(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();

  if (/(?:صرافی|رمزارز|ارز دیجیتال|سیگنال|فیوچرز|اسپات|crypto|binance|lbank|bitcoin)/i.test(cleaned)) {
    const exchangeMatch = cleaned.match(/\b(lbank|binance|bybit|okx|kucoin|coingecko|coinmarketcap)\b/i);
    const exchange = exchangeMatch ? exchangeMatch[1] : 'CoinGecko Binance';

    return `${exchange} public REST API market ticker endpoint documentation`;
  }

  if (/(?:آب[\u200c\s]?و[\u200c\s]?هوا|weather)/i.test(cleaned)) {
    return 'Open-Meteo free public weather API JSON endpoint documentation';
  }

  return `${cleaned.slice(0, 140)} public REST API documentation`;
}

export async function runPreBuildWebContext(
  prompt: string,
  env?: Record<string, string | undefined>,
): Promise<string | undefined> {
  if (!shouldRunPreBuildWebResearch(prompt)) {
    return undefined;
  }

  try {
    const query = buildPreResearchQuery(prompt);

    const results = await Promise.race([
      enhancedWebSearch(query, 4, env),
      new Promise<WebSearchResult[]>((resolve) => setTimeout(() => resolve([]), PRE_RESEARCH_TIMEOUT_MS)),
    ]);

    if (!results.length) {
      return undefined;
    }

    const formatted = results
      .map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}\n   Summary: ${r.snippet}`)
      .join('\n');

    return `Verified live web research for query "${query}":\n${formatted}\nUse these verified endpoints/docs when wiring live data (always keep a clean offline/rate-limit fallback dataset).`;
  } catch {
    return undefined;
  }
}
