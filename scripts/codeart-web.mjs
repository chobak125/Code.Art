#!/usr/bin/env node
/**
 * Cross-platform CodeArt Web Research CLI bridge.
 * Used by Codex CLI (on Windows/macOS/Linux hosts and inside Docker sandboxes)
 * so CLI agents have the exact same web_search & web_fetch capabilities as API agents.
 *
 * Usage:
 *   node codeart-web.mjs search "<query>" [limit]
 *   node codeart-web.mjs fetch "<url>"
 */

const [, , command, target, limitArg] = process.argv;

function stripHtml(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function runSearch(query, limit = 5) {
  const apiBase = process.env.CODEART_API_BASE_URL;

  if (apiBase) {
    try {
      const resp = await fetch(`${apiBase.replace(/\/$/, '')}/api/web-search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'search', query, limit }),
        signal: AbortSignal.timeout(10_000),
      });

      if (resp.ok) {
        const data = await resp.json();
        console.log(JSON.stringify(data, null, 2));
        return;
      }
    } catch {
      // Fallback to direct keyless search below
    }
  }

  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CodeArt/1.0)' },
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    throw new Error(`Search failed with HTTP ${resp.status}`);
  }

  const html = await resp.text();
  const results = [];
  const regex = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = regex.exec(html)) !== null && results.length < limit) {
    const rawHref = match[1];
    const title = stripHtml(match[2]);
    let decodedUrl = rawHref;

    try {
      const parsed = new URL(rawHref, 'https://duckduckgo.com');
      decodedUrl = parsed.searchParams.get('uddg') || parsed.toString();
    } catch {
      decodedUrl = rawHref;
    }

    if (decodedUrl.startsWith('http')) {
      results.push({ title, url: decodedUrl });
    }
  }

  console.log(JSON.stringify({ query, results }, null, 2));
}

async function runFetch(targetUrl) {
  const parsed = new URL(targetUrl);

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only public http/https URLs are supported');
  }

  const resp = await fetch(parsed.toString(), {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CodeArt/1.0)' },
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    throw new Error(`Fetch failed with HTTP ${resp.status}`);
  }

  const text = await resp.text();
  const contentType = resp.headers.get('content-type') || '';
  const body = contentType.includes('html') ? stripHtml(text) : text;

  console.log(
    JSON.stringify(
      {
        url: resp.url || targetUrl,
        contentType,
        content: body.slice(0, 8_000),
        truncated: body.length > 8_000,
      },
      null,
      2,
    ),
  );
}

try {
  if (command === 'search' && target) {
    await runSearch(target, Math.min(10, Math.max(1, Number(limitArg) || 5)));
  } else if (command === 'fetch' && target) {
    await runFetch(target);
  } else {
    console.error('Usage: codeart-web search "<query>" [limit] | fetch "<url>"');
    process.exit(1);
  }
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
}
