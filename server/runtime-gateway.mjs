import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { WebSocketServer } from 'ws';

const SESSION_COOKIE_NAME = 'codeart_session';

function parseCookies(cookieHeader) {
  const map = {};

  if (!cookieHeader) {
    return map;
  }

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');

    if (idx === -1) {
      continue;
    }

    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();

    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }

  return map;
}

export function buildDeterministicContainerName(ownerKey, workspaceId) {
  const safeWs = (String(workspaceId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_') || 'default')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .slice(0, 20);
  const hash = createHash('sha256')
    .update(`${ownerKey}:${String(workspaceId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_') || 'default'}`)
    .digest('hex')
    .slice(0, 14);

  return `codeart-ws-${safeWs}-${hash}`;
}

export function parsePreviewRoute(pathname) {
  const match = pathname.match(/^\/preview\/([^/]+)\/(\d+)(\/.*)?$/);

  if (!match) {
    return null;
  }

  const workspaceId = decodeURIComponent(match[1]);
  const containerPort = Number(match[2]);
  const forwardPath = match[3] || '/';

  if (!workspaceId || !Number.isInteger(containerPort) || containerPort < 1 || containerPort > 65535) {
    return null;
  }

  return { workspaceId, containerPort, forwardPath };
}

let cachedPgPool = null;
let cachedPgDsn = null;

async function getGatewayPgPool(dsn) {
  if (!cachedPgPool || cachedPgDsn !== dsn) {
    const { Pool } = await import('pg');
    cachedPgPool = new Pool({ connectionString: dsn, max: 5 });
    cachedPgDsn = dsn;
  }

  return cachedPgPool;
}

export async function resolveGatewayOwner(req, env = process.env) {
  const dsn = env.DATABASE_URL?.trim();
  const billingMode = (env.CODEART_BILLING_MODE || 'credits').trim().toLowerCase();

  if (!dsn || dsn.includes('your_') || billingMode === 'open') {
    return { ownerKey: 'local-workspace' };
  }

  const authHeader = req.headers.authorization;

  let token = null;

  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    token = authHeader.slice(7).trim() || null;
  }

  if (!token) {
    const cookies = parseCookies(req.headers.cookie);
    token = cookies[SESSION_COOKIE_NAME] || null;
  }

  if (!token) {
    return null;
  }

  const secret = env.SESSION_SECRET || env.CODEART_SESSION_SECRET || 'codeart-dev-session-secret';
  const tokenHash = createHash('sha256').update(`${secret}:${token}`).digest('hex');

  try {
    const pool = await getGatewayPgPool(dsn);

    const res = await pool.query(
      `SELECT u.id
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.is_active = TRUE
       LIMIT 1`,
      [tokenHash],
    );

    if (res.rows.length === 0) {
      return null;
    }

    return { ownerKey: res.rows[0].id };
  } catch {
    return null;
  }
}

const portCache = new Map();

export async function resolveHostPreviewPort(ownerKey, workspaceId, containerPort) {
  const containerName = buildDeterministicContainerName(ownerKey, workspaceId);
  const cacheKey = `${containerName}:${containerPort}`;
  const cached = portCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.hostPort;
  }

  return new Promise((resolve) => {
    const child = spawn('docker', ['port', containerName, `${containerPort}/tcp`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });

    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      if (code !== 0) {
        resolve(null);
        return;
      }

      const m = stdout.match(/:(\d+)/);
      const hostPort = m ? Number(m[1]) : null;

      if (hostPort) {
        portCache.set(cacheKey, { hostPort, expiresAt: Date.now() + 3000 });
      }

      resolve(hostPort);
    });
  });
}

export async function handlePreviewHttpRequest(req, res, env = process.env) {
  if (!req.url) {
    return false;
  }

  const parsed = new URL(req.url, 'http://localhost');
  const route = parsePreviewRoute(parsed.pathname);

  if (!route) {
    return false;
  }

  const owner = await resolveGatewayOwner(req, env);

  if (!owner) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: true, message: 'برای مشاهده پیش‌نمایش پروژه وارد حساب کاربری خود شوید.' }));

    return true;
  }

  const hostPort = await resolveHostPreviewPort(owner.ownerKey, route.workspaceId, route.containerPort);

  if (!hostPort) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(
      '<!doctype html><html lang="fa" dir="rtl"><body style="font-family:sans-serif;padding:24px;background:#111;color:#eee;"><h3>سرور پیش‌نمایش روی این پورت آماده نیست</h3><p>لطفاً منتظر بمانید تا سرور توسعه درون کانتینر Docker اجرا شود و سپس دوباره تلاش کنید.</p></body></html>',
    );

    return true;
  }

  const previewUpstreamHost = env.CODEART_PREVIEW_UPSTREAM_HOST?.trim() || '127.0.0.1';
  const targetPath = `${route.forwardPath}${parsed.search}`;
  const previewBasePrefix = `/preview/${encodeURIComponent(route.workspaceId)}/${route.containerPort}`;
  const proxyHeaders = { ...req.headers };
  delete proxyHeaders.host;
  delete proxyHeaders.cookie;
  delete proxyHeaders.authorization;

  const proxyReq = http.request(
    {
      hostname: previewUpstreamHost,
      port: hostPort,
      path: targetPath,
      method: req.method,
      headers: {
        ...proxyHeaders,
        host: `${previewUpstreamHost}:${hostPort}`,
        'x-forwarded-host': req.headers.host || '',
        'x-forwarded-prefix': previewBasePrefix,
      },
    },
    (proxyRes) => {
      const headers = { ...proxyRes.headers };
      delete headers['x-frame-options'];

      if (typeof headers['content-security-policy'] === 'string') {
        headers['content-security-policy'] = headers['content-security-policy']
          .replace(/frame-ancestors[^;]*;?/gi, '')
          .trim();

        if (!headers['content-security-policy']) {
          delete headers['content-security-policy'];
        }
      }

      if (typeof headers.location === 'string' && headers.location.startsWith('/')) {
        headers.location = `${previewBasePrefix}${headers.location}`;
      }

      const contentType = String(headers['content-type'] || '');
      const contentEncoding = String(headers['content-encoding'] || '');

      if (contentType.includes('text/html') && (!contentEncoding || contentEncoding === 'identity')) {
        const chunks = [];

        let totalLen = 0;

        proxyRes.on('data', (chunk) => {
          totalLen += chunk.length;

          if (totalLen <= 2 * 1024 * 1024) {
            chunks.push(chunk);
          }
        });

        proxyRes.on('end', () => {
          if (totalLen > 2 * 1024 * 1024) {
            res.writeHead(proxyRes.statusCode || 200, headers);
            res.end(Buffer.concat(chunks));

            return;
          }

          let html = Buffer.concat(chunks).toString('utf8');

          const tag = '<script src="/inspector-script.js" defer></script>';

          if (!html.includes('/inspector-script.js')) {
            if (html.includes('</body>')) {
              html = html.replace('</body>', `${tag}</body>`);
            } else if (html.includes('</head>')) {
              html = html.replace('</head>', `${tag}</head>`);
            } else {
              html += tag;
            }
          }

          const outBuf = Buffer.from(html, 'utf8');
          delete headers['transfer-encoding'];
          headers['content-length'] = String(outBuf.byteLength);
          res.writeHead(proxyRes.statusCode || 200, headers);
          res.end(outBuf);
        });

        return;
      }

      res.writeHead(proxyRes.statusCode || 200, headers);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Preview target unreachable');
    }
  });

  req.pipe(proxyReq);

  return true;
}

function writeResizeSequence(ptyProcess, cols, rows) {
  if (!ptyProcess?.stdin || !ptyProcess.stdin.writable) {
    return;
  }

  if (Number.isInteger(cols) && Number.isInteger(rows) && cols > 10 && rows > 4) {
    // Pass out-of-band resize command via control prefix understood by container PTY shim
    const payload = `\x1b]6540;resize;${cols};${rows}\x07`;
    ptyProcess.stdin.write(payload);
  }
}

function runDockerSimple(args) {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });
    child.on('error', (err) => resolve({ exitCode: 1, stdout, stderr: err.message }));
    child.on('close', (code) => resolve({ exitCode: code ?? 1, stdout, stderr }));
  });
}

async function attachPtyWebSocket(ws, containerName, initialCols, initialRows, enableOsc = false) {
  const inspect = await runDockerSimple(['inspect', '-f', '{{.State.Running}}', containerName]);

  if (inspect.exitCode !== 0) {
    if (ws.readyState === ws.OPEN) {
      ws.send('\r\n[کانتینر این پروژه هنوز ایجاد نشده است]\r\n');
      ws.close(1000, 'exit:1');
    }

    return;
  }

  if (inspect.stdout.trim() !== 'true') {
    const started = await runDockerSimple(['start', containerName]);

    if (started.exitCode !== 0) {
      if (ws.readyState === ws.OPEN) {
        ws.send('\r\n[راه‌اندازی کانتینر متوقف‌شده ناموفق بود]\r\n');
        ws.close(1000, 'exit:1');
      }

      return;
    }
  }

  const pyCheck = await runDockerSimple(['exec', containerName, 'sh', '-c', 'command -v python3 >/dev/null 2>&1']);
  const hasPty = pyCheck.exitCode === 0;

  /*
   * Python inside Alpine/Bookworm spawns a true Linux PTY inside the container and interprets
   * ESC ] 6540 ; resize ; cols ; rows BEL control sequences for TIOCSWINSZ without exposing
   * anything to stdout or needing native node-pty binaries on the host.
   */
  const pyBootstrap = [
    'import fcntl, os, pty, select, signal, struct, sys, termios',
    'cols, rows = int(sys.argv[1]), int(sys.argv[2])',
    'os.environ.setdefault("TERM", "xterm-256color")',
    'pid, master = pty.fork()',
    'if pid == 0:',
    '  os.execvp("/bin/sh", ["/bin/sh"])',
    'def set_winsize(c, r):',
    '  try: fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))',
    '  except Exception: pass',
    'set_winsize(cols, rows)',
    'stdin_fd = sys.stdin.fileno()',
    'stdout_fd = sys.stdout.fileno()',
    'buf = b""',
    'while True:',
    '  rlist, _, _ = select.select([master, stdin_fd], [], [])',
    '  if master in rlist:',
    '    try:',
    '      data = os.read(master, 8192)',
    '    except OSError:',
    '      break',
    '    if not data: break',
    '    os.write(stdout_fd, data)',
    '  if stdin_fd in rlist:',
    '    chunk = os.read(stdin_fd, 4096)',
    '    if not chunk: break',
    '    buf += chunk',
    '    while b"\\x1b]6540;resize;" in buf:',
    '      pre, rest = buf.split(b"\\x1b]6540;resize;", 1)',
    '      if pre: os.write(master, pre)',
    '      if b"\\x07" not in rest:',
    '        buf = b"\\x1b]6540;resize;" + rest',
    '        break',
    '      cmd, buf = rest.split(b"\\x07", 1)',
    '      parts = cmd.decode("ascii", "ignore").split(";")',
    '      if len(parts) == 2:',
    '        try: set_winsize(int(parts[0]), int(parts[1]))',
    '        except Exception: pass',
    '    else:',
    '      if buf:',
    '        os.write(master, buf)',
    '        buf = b""',
  ].join('\n');

  const cols = Math.max(20, Math.min(400, Number(initialCols) || 80));
  const rows = Math.max(5, Math.min(200, Number(initialRows) || 24));

  const ps1Value = enableOsc ? '\x1b]654;exit=0:$?\x07\x1b]654;prompt\x07/home/project $ ' : '/home/project $ ';

  const envLoadPrefix =
    'if ls /home/project/node_modules/.bin/*.cmd /home/project/node_modules/*win32* /home/project/node_modules/@*/*win32* >/dev/null 2>&1; then echo "[CodeArt] Cleaning Windows host node_modules so Linux native dependencies install cleanly..."; rm -rf /home/project/node_modules /home/project/package-lock.json; fi; if [ -f /home/project/.env ]; then set -a; . /home/project/.env 2>/dev/null || true; set +a; fi; ';
  const shellEntry = hasPty
    ? `${envLoadPrefix}exec python3 -c '${pyBootstrap.replace(/'/g, "'\"'\"'")}' ${cols} ${rows}`
    : `${envLoadPrefix}exec /bin/sh -i`;

  const child = spawn(
    'docker',
    ['exec', '-i', '-w', '/home/project', '-e', `PS1=${ps1Value}`, containerName, 'sh', '-c', shellEntry],
    {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );

  if (ws.readyState === ws.OPEN) {
    ws.send('\x1b]654;interactive\x07');
  }

  child.stdout.on('data', (chunk) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(chunk.toString('utf8'));
    }
  });

  child.stderr.on('data', (chunk) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(chunk.toString('utf8'));
    }
  });

  child.on('close', (code) => {
    if (ws.readyState === ws.OPEN) {
      ws.close(1000, `exit:${code ?? 0}`);
    }
  });

  const writeShellInput = (rawText) => {
    if (!child.stdin.writable) {
      return;
    }

    /*
     * Without a kernel PTY line discipline, literal Ctrl-C (\x03) on stdin corrupts BusyBox ash input;
     * translate it into a clean newline so PS1 prompt re-emits safely.
     */
    const normalized = !hasPty ? rawText.replace(/\x03/g, '\n') : rawText;

    if (normalized) {
      child.stdin.write(normalized);
    }
  };

  ws.on('message', (raw) => {
    const text = raw.toString('utf8');

    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const msg = JSON.parse(text);

        if (msg?.type === 'resize') {
          if (hasPty) {
            writeResizeSequence(child, Number(msg.cols), Number(msg.rows));
          }

          return;
        }

        if (msg?.type === 'input' && typeof msg.data === 'string') {
          writeShellInput(msg.data);
          return;
        }
      } catch {
        /* fall through as raw terminal input */
      }
    }

    writeShellInput(text);
  });

  ws.on('close', () => {
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  });
}

export function attachRuntimeWebSocketGateway(httpServer, env = process.env) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', async (req, socket, head) => {
    if (!req.url) {
      socket.destroy();
      return;
    }

    const parsed = new URL(req.url, 'http://localhost');

    if (parsed.pathname === '/ws/runtime/terminal') {
      const owner = await resolveGatewayOwner(req, env);

      if (!owner) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();

        return;
      }

      const workspaceId = parsed.searchParams.get('workspaceId') || 'default';
      const cols = Number(parsed.searchParams.get('cols') || 80);
      const rows = Number(parsed.searchParams.get('rows') || 24);
      const enableOsc = parsed.searchParams.get('osc') === '1';
      const containerName = buildDeterministicContainerName(owner.ownerKey, workspaceId);

      wss.handleUpgrade(req, socket, head, (ws) => {
        void attachPtyWebSocket(ws, containerName, cols, rows, enableOsc).catch(() => {
          if (ws.readyState === ws.OPEN) {
            ws.close(1011, 'exit:1');
          }
        });
      });

      return;
    }

    const previewRoute = parsePreviewRoute(parsed.pathname);

    if (previewRoute) {
      const owner = await resolveGatewayOwner(req, env);

      if (!owner) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();

        return;
      }

      const hostPort = await resolveHostPreviewPort(
        owner.ownerKey,
        previewRoute.workspaceId,
        previewRoute.containerPort,
      );

      if (!hostPort) {
        socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
        socket.destroy();

        return;
      }

      const previewUpstreamHost = env.CODEART_PREVIEW_UPSTREAM_HOST?.trim() || '127.0.0.1';

      const upstream = net.connect(hostPort, previewUpstreamHost, () => {
        const targetPath = `${previewRoute.forwardPath}${parsed.search}`;
        const lines = [`${req.method || 'GET'} ${targetPath} HTTP/${req.httpVersion || '1.1'}`];

        for (const [k, v] of Object.entries(req.headers)) {
          if (k === 'host') {
            lines.push(`host: ${previewUpstreamHost}:${hostPort}`);
          } else if (k !== 'cookie' && k !== 'authorization' && v !== undefined) {
            lines.push(`${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
          }
        }

        lines.push('', '');
        upstream.write(lines.join('\r\n'));

        if (head && head.length > 0) {
          upstream.write(head);
        }

        socket.pipe(upstream);
        upstream.pipe(socket);
      });

      upstream.on('error', () => socket.destroy());
      socket.on('error', () => upstream.destroy());

      return;
    }

    // Leave unrelated upgrades (e.g. Vite HMR on dev server) untouched unless unmatched
  });

  return wss;
}

export async function closeRuntimeGateway() {
  if (cachedPgPool) {
    await cachedPgPool.end().catch(() => undefined);
    cachedPgPool = null;
    cachedPgDsn = null;
  }
}
