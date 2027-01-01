// PCで動かすサーバーの本体。遊ぶとき（start.mjs）と開発・テスト（dev.mjs）で共用する。
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.mjs';
import { openDatabase } from './local-db.mjs';

export const host = '127.0.0.1';
// 起動済みのゲームかどうかを見分けるための応答ヘッダー。
export const appHeader = 'x-starlight-rpg';
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const bodyLimit = 2_000_000;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, status, text, headers = {}) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...headers });
  res.end(text);
}

async function serveApi(req, res, url, db) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > bodyLimit) return send(res, 413, 'Too large');
    chunks.push(chunk);
  }
  // このPCの利用者を所有者とみなす。127.0.0.1だけで待ち受けるサーバー専用で、Workerでは使わない。
  const headers = new Headers(req.headers);
  headers.set('oai-authenticated-user-id', 'local-owner');
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const request = new Request(url, { method: req.method, headers, ...(hasBody ? { body: Buffer.concat(chunks) } : {}) });
  const response = await handleApi(request, { DB: db, OWNER_ID: 'local-owner' });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function serveFile(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Method not allowed');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin/index.html';
  const target = path.resolve(root, '.' + pathname);
  if (!target.startsWith(root)) return send(res, 403, 'Forbidden');
  let data;
  try {
    data = await fs.readFile(target);
  } catch (error) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR', 'ERR_INVALID_ARG_VALUE'].includes(error.code)) return send(res, 404, 'Not found');
    throw error;
  }
  const type = mime[path.extname(target)] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : data);
}

// 待ち受けを始めてから {url, close} を返す。ポートが使用中なら EADDRINUSE で拒否する（DBは開かない）。
export async function startServer({ port, dbPath }) {
  let db;
  const server = http.createServer(async (req, res) => {
    try {
      const origin = `http://${host}:${server.address().port}`;
      res.setHeader(appHeader, '1');
      const requested = req.headers.host;
      if (requested !== new URL(origin).host) {
        // ブラウザの保存はURLごとに分かれるため、localhostで開いても127.0.0.1へそろえる。
        if (requested === `localhost:${server.address().port}` && req.method === 'GET')
          return send(res, 302, '', { location: origin + (req.url.startsWith('/') ? req.url : '/') });
        // 他サイトのドメイン名を127.0.0.1へ向けて読み取る攻撃（DNS rebinding）を防ぐ。
        return send(res, 403, 'Forbidden');
      }
      // '//' で始まるパスを別ホストと解釈させないため、文字列として連結する。
      const url = new URL(origin + (req.url.startsWith('/') ? req.url : '/'));
      if (url.pathname.startsWith('/api/')) await serveApi(req, res, url, db);
      else await serveFile(req, res, url);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) send(res, 500, 'Server error');
      else res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const stop = () =>
    new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  try {
    db = openDatabase(dbPath);
  } catch (error) {
    await stop();
    throw error;
  }
  const close = async () => {
    await stop();
    db.close();
  };
  return { url: `http://${host}:${server.address().port}`, close };
}

export function closeOnSignal(app) {
  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(signal, async () => {
      if (closing) return;
      closing = true;
      await app.close();
      process.exit(0);
    });
}
