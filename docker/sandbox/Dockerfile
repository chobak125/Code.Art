FROM node:22-alpine

# Install minimal toolchain needed for user project builds, git & fast search
RUN apk add --no-cache git ripgrep python3 bash util-linux curl \
  && mkdir -p /home/project /home/node/.npm \
  && chown -R node:node /home/project /home/node/.npm

# Install built-in `codeart-web` CLI tool inside sandbox containers for live web search & fetch
RUN cat <<'EOF' > /usr/local/bin/codeart-web
#!/usr/bin/env node
const [, , cmd, target, limitArg] = process.argv;
const strip = (s) => s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
(async () => {
  if (cmd === 'search' && target) {
    const limit = Math.min(10, Math.max(1, Number(limitArg) || 5));
    const resp = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(target), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CodeArt/1.0)' }, signal: AbortSignal.timeout(10000) });
    const html = await resp.text();
    const results = [];
    const rx = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = rx.exec(html)) && results.length < limit) {
      let u = m[1];
      try { u = new URL(m[1], 'https://duckduckgo.com').searchParams.get('uddg') || u; } catch {}
      if (u.startsWith('http')) results.push({ title: strip(m[2]), url: u });
    }
    console.log(JSON.stringify({ query: target, results }, null, 2));
  } else if (cmd === 'fetch' && target) {
    const u = new URL(target);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http/https allowed');
    const resp = await fetch(u.toString(), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CodeArt/1.0)' }, signal: AbortSignal.timeout(10000) });
    const text = await resp.text();
    const body = (resp.headers.get('content-type') || '').includes('html') ? strip(text) : text;
    console.log(JSON.stringify({ url: resp.url || target, content: body.slice(0, 8000), truncated: body.length > 8000 }, null, 2));
  } else {
    console.error('Usage: codeart-web search "<query>" [limit] | fetch "<url>"');
    process.exit(1);
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
EOF
RUN chmod +x /usr/local/bin/codeart-web

WORKDIR /home/project
USER node

ENV HOME=/home/node \
    WORKSPACE=/home/project \
    NODE_ENV=development \
    NPM_CONFIG_CACHE=/home/node/.npm

# Pre-warm npm cache with CodeArt starter packages so VPS & local workspace installs finish in seconds
RUN npm cache add \
    react@^18.3.1 \
    react-dom@^18.3.1 \
    framer-motion@^11.15.0 \
    lucide-react@^0.468.0 \
    recharts@^2.15.0 \
    clsx@^2.1.1 \
    tailwind-merge@^2.6.0 \
    sonner@^1.7.1 \
    vite@^6.0.5 \
    @vitejs/plugin-react@^4.3.4 \
    tailwindcss@^3.4.16 \
    postcss@^8.4.49 \
    autoprefixer@^10.4.20 \
    typescript@^5.7.2 \
    @types/react@^18.3.12 \
    @types/react-dom@^18.3.1 || true

EXPOSE 5173 3000 4173 8080

CMD ["sleep", "infinity"]
