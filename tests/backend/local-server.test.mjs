import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer, appHeader } from '../../server/app.mjs';

const startScript = fileURLToPath(new URL('../../server/start.mjs', import.meta.url));

// fetchはHostヘッダーやパスを書き換えるため、生のリクエストを送る。
function raw(base, { path: target = '/', method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(base);
    const request = http.request({ hostname, port, path: target, method, headers }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() })
      );
    });
    request.on('error', reject);
    request.end(body);
  });
}

function launch(env) {
  const child = spawn(process.execPath, [startScript], { env: { ...process.env, RPG_NO_BROWSER: '1', ...env } });
  let output = '';
  child.stdout.on('data', chunk => (output += chunk));
  child.stderr.on('data', chunk => (output += chunk));
  const exited = new Promise(resolve => child.on('exit', code => resolve({ code, output })));
  const waitFor = async text => {
    for (let i = 0; i < 200 && !output.includes(text); i++) await new Promise(r => setTimeout(r, 50));
    assert.ok(output.includes(text), output);
  };
  return { child, exited, waitFor };
}

async function freePort() {
  const app = http.createServer();
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  await new Promise(resolve => app.close(resolve));
  return port;
}

test('画面・素材・APIを配信し、配信フォルダーの外は返さない', async () => {
  const app = await startServer({ port: 0, dbPath: ':memory:' });
  try {
    const page = await raw(app.url);
    assert.equal(page.status, 200);
    assert.match(page.body, /星灯りの旅団/);
    assert.equal(page.headers[appHeader], '1');
    assert.equal((await raw(app.url, { path: '/admin/' })).status, 200);
    const css = await raw(app.url, { path: '/fonts/fonts.css' });
    const font = css.body.match(/url\(\.\/(.+?)\)/)[1];
    assert.equal((await raw(app.url, { path: '/fonts/' + font })).headers['content-type'], 'font/woff2');
    assert.deepEqual(JSON.parse((await raw(app.url, { path: '/api/health' })).body), { ok: true, database: 'ready' });
    for (const target of ['/%2e%2e/package.json', '/..%2fpackage.json', '/missing.js', '/assets', '/%00'])
      assert.ok([403, 404].includes((await raw(app.url, { path: target })).status), target);
    assert.equal((await raw(app.url, { path: '/%zz' })).status, 400);
    assert.equal((await raw(app.url, { method: 'POST' })).status, 405);
  } finally {
    await app.close();
  }
});

test('localhostは127.0.0.1へそろえ、他のHostと他サイトからの書き込みを拒否する', async () => {
  const app = await startServer({ port: 0, dbPath: ':memory:' });
  try {
    const { port } = new URL(app.url);
    const redirect = await raw(app.url, { path: '/admin/?a=1', headers: { host: 'localhost:' + port } });
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.location, app.url + '/admin/?a=1');
    assert.equal((await raw(app.url, { path: '/api/save', headers: { host: 'evil.test:' + port } })).status, 403);
    const write = origin =>
      raw(app.url, { path: '/api/admin/drafts', method: 'POST', headers: { origin }, body: '{"label":"x"}' });
    assert.equal((await write('https://evil.test')).status, 403);
    assert.equal((await write(app.url)).status, 201);
  } finally {
    await app.close();
  }
});

test('起動コマンドは二重起動で既存のサーバーを使い、他アプリが使うポートでは失敗する', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'starlight-'));
  const env = { PORT: String(await freePort()), RPG_DB_PATH: path.join(directory, 'data', 'rpg.sqlite') };
  const first = launch(env);
  try {
    await first.waitFor('起動しました');
    assert.ok(fs.existsSync(env.RPG_DB_PATH));
    const second = await launch(env).exited;
    assert.equal(second.code, 0);
    assert.match(second.output, /すでに起動しています/);
  } finally {
    first.child.kill('SIGTERM');
    await first.exited;
  }
  const other = http.createServer((_, res) => res.end('other'));
  await new Promise(resolve => other.listen(Number(env.PORT), '127.0.0.1', resolve));
  try {
    const blocked = await launch(env).exited;
    assert.equal(blocked.code, 1);
    assert.match(blocked.output, /別のアプリが使っています/);
  } finally {
    other.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
