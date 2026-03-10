/**
 * hifi-proxy — Node.js server
 *
 * Serves the player HTML and proxies Tidal CDN requests server-side,
 * bypassing the CORS restrictions that block direct browser access.
 *
 * Routes:
 *   GET /           → serves index.html (the player)
 *   GET /proxy      → ?url=<tidal-cdn-url>  streams audio back to browser
 *   GET /api/*      → proxies to hifi-api backend (avoids CORS on API calls too)
 */

const express = require('express');
const https   = require('https');
const http    = require('http');
const path    = require('path');
const url     = require('url');

const app  = express();
const PORT = process.env.PORT || 3000;

// The hifi-api backend (can be overridden via env)
const HIFI_API = (process.env.HIFI_API_URL || 'https://api.monochrome.tf').replace(/\/$/, '');

// ─── CORS headers for all responses ──────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ─── Serve static player file ─────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ─── Proxy: hifi-api endpoints (/api/*) ──────────────────────────────────────
// So the browser can call /api/search, /api/track, etc. without CORS issues.
app.get('/api/*', (req, res) => {
  // Strip /api prefix and forward to hifi-api
  const apiPath = req.url.replace(/^\/api/, '');
  const targetUrl = HIFI_API + apiPath;

  console.log(`[API] ${apiPath}`);
  proxyRequest(targetUrl, req, res, { isJson: true });
});

// ─── Proxy: Tidal CDN audio streams (/proxy) ─────────────────────────────────
// Browser calls /proxy?url=https://lgf.audio.tidal.com/...
// Server fetches it and streams back — no CORS, full Range support for seeking.
app.get('/proxy', (req, res) => {
  const targetUrl = req.query.url;

  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing ?url= parameter' });
  }

  // Safety: only allow Tidal CDN domains
  let parsed;
  try { parsed = new URL(targetUrl); } catch {
    return res.status(400).json({ error: 'Invalid URL' });
  }

  const allowed = [
    'audio.tidal.com',
    'sp-ad-cf.audio.tidal.com',
    'lgf.audio.tidal.com',
    'resources.tidal.com',
  ];

  const isAllowed = allowed.some(d => parsed.hostname === d || parsed.hostname.endsWith('.' + d));
  if (!isAllowed) {
    return res.status(403).json({ error: `Domain not allowed: ${parsed.hostname}` });
  }

  console.log(`[PROXY] ${parsed.hostname}${parsed.pathname.slice(0, 60)}…`);
  proxyRequest(targetUrl, req, res, { isJson: false });
});

// ─── Core proxy function ──────────────────────────────────────────────────────
function proxyRequest(targetUrl, req, res, { isJson }) {
  const parsed   = url.parse(targetUrl);
  const client   = parsed.protocol === 'https:' ? https : http;
  const options  = {
    hostname: parsed.hostname,
    port:     parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
    path:     parsed.path,
    method:   'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0',
      // Forward Range header so audio seeking works
      ...(req.headers.range ? { Range: req.headers.range } : {}),
    },
  };

  const proxyReq = client.request(options, proxyRes => {
    const status = proxyRes.statusCode;

    // Pass through relevant headers
    const forward = [
      'content-type', 'content-length', 'content-range',
      'accept-ranges', 'cache-control', 'last-modified', 'etag',
    ];
    forward.forEach(h => {
      if (proxyRes.headers[h]) res.setHeader(h, proxyRes.headers[h]);
    });

    // For downloads, tell browser to save the file
    if (!isJson && !req.query.stream) {
      const filename = req.query.filename || 'track.flac';
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }

    res.status(status);
    proxyRes.pipe(res);
  });

  proxyReq.on('error', err => {
    console.error('[PROXY ERROR]', err.message);
    if (!res.headersSent) {
      res.status(502).json({ error: 'Upstream fetch failed', detail: err.message });
    }
  });

  proxyReq.end();
}

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_, res) => res.json({ status: 'ok', api: HIFI_API }));

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n  hifi-proxy running at http://localhost:${PORT}`);
  console.log(`  Proxying hifi-api: ${HIFI_API}\n`);
});
