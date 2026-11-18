'use strict';

// Kiểm thử fixture server chỉ cần Node (không cần Electron):
//   node --test test/fixture-server.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { startFixtureServer } = require('../src/fixture-server');

test('fixture server: Set-Cookie có hạn, HttpOnly, echo cookie, chặn giá trị lạ, chặn path traversal', async (t) => {
  // Cổng 0 = cổng ngẫu nhiên, chỉ trong kiểm thử này.
  const { server, origin } = await startFixtureServer(0).then(({ server }) => ({
    server, origin: `http://127.0.0.1:${server.address().port}`,
  }));
  t.after(() => server.close());

  const page = await fetch(`${origin}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(await page.text(), /fixture\.js/);

  const set = await fetch(`${origin}/api/set-cookie?value=A-test123`, { method: 'POST' });
  assert.equal(set.status, 200);
  const sc = set.headers.get('set-cookie');
  assert.match(sc, /^no1td_http=A-test123;/);
  assert.match(sc, /Max-Age=2592000/);
  assert.match(sc, /HttpOnly/);

  const bad = await fetch(`${origin}/api/set-cookie?value=${encodeURIComponent('x\r\nSet-Cookie: evil=1')}`, { method: 'POST' });
  assert.equal(bad.status, 400);

  const echo = await fetch(`${origin}/api/echo-cookie`, { headers: { cookie: 'no1td_http=B-zzz; no1td_js=B-zzz' } });
  assert.deepEqual(await echo.json(), { httpOnlyCookie: 'B-zzz', cookieNames: ['no1td_http', 'no1td_js'] });

  for (const p of ['/../package.json', '/%2e%2e/package.json', '/src/main.js']) {
    const r = await fetch(`${origin}${p}`);
    assert.equal(r.status, 404, p);
  }
});
