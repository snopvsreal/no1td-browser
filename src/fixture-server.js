'use strict';

// Máy chủ HTTP cục bộ phục vụ trang fixture. Chỉ lắng nghe trên 127.0.0.1.
// Cổng cố định (mặc định 47321) để origin giữ nguyên giữa các lần khởi động;
// nếu cổng đổi thì origin đổi và dữ liệu cũ sẽ "biến mất" dù vẫn còn trên đĩa.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const FIXTURE_DIR = path.join(__dirname, '..', 'fixtures');
const DEFAULT_PORT = 47321;
const HTTP_COOKIE = 'no1td_http';
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30 ngày
const VALUE_RE = /^[A-Za-z0-9_-]{1,128}$/;

// Danh sách trắng, không phục vụ tệp tùy ý => không có path traversal.
const STATIC = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/fixture.js': { file: 'fixture.js', type: 'text/javascript; charset=utf-8' },
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, ...extra });
  res.end(body);
}

function handler(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');

  if (url.pathname === '/api/set-cookie' && req.method === 'POST') {
    const value = url.searchParams.get('value') || '';
    if (!VALUE_RE.test(value)) {
      return send(res, 400, 'application/json', JSON.stringify({ error: 'invalid value' }));
    }
    return send(res, 200, 'application/json', JSON.stringify({ ok: true }), {
      'Set-Cookie': `${HTTP_COOKIE}=${value}; Max-Age=${COOKIE_MAX_AGE}; Path=/; HttpOnly; SameSite=Lax`,
    });
  }

  if (url.pathname === '/api/echo-cookie' && req.method === 'GET') {
    const cookies = parseCookies(req.headers.cookie);
    return send(res, 200, 'application/json', JSON.stringify({
      httpOnlyCookie: cookies[HTTP_COOKIE] ?? null,
      cookieNames: Object.keys(cookies).sort(),
    }));
  }

  const entry = req.method === 'GET' ? STATIC[url.pathname] : undefined;
  if (!entry) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  fs.readFile(path.join(FIXTURE_DIR, entry.file), (err, data) => {
    if (err) return send(res, 500, 'text/plain; charset=utf-8', 'Read error');
    send(res, 200, entry.type, data);
  });
}

function startFixtureServer(port = DEFAULT_PORT) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

module.exports = { startFixtureServer, DEFAULT_PORT, HTTP_COOKIE };
