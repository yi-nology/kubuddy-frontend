#!/usr/bin/env node
/**
 * KuBuddy —— 本地产物预览服务器（同源静态 + 反代到真实后端）。
 *
 * 为什么需要它：改前端后要在**不部署到共享环境**的前提下活体验证，
 * 而 `vite preview` 不带 /api、/k8s-api 代理，dev server 又是按路由懒编译（全站扫描太慢）。
 * 这个服务器把 dist 当同源静态站，并把 /api、/k8s-api、/k8s-proxy、/mcp 反代到
 * 指定后端（默认 43），行为与线上 NodePort 一致 ⇒ 探针可以直接跑全站。
 *
 * 用法：
 *   node tools/kb_preview.mjs --dist apps/web-ele/dist --port 19100 \
 *     --api http://10.60.226.43:30893
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const DIST = arg('dist', 'apps/web-ele/dist');
const PORT = Number(arg('port', '19100'));
const API = (arg('api', 'http://10.60.226.43:30893') || '').replace(/\/$/, '');
const PROXY_PREFIXES = ['/api', '/k8s-api', '/k8s-proxy', '/mcp'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

function serveFile(res, path) {
  const type = MIME[extname(path)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  createReadStream(path).pipe(res);
}

const server = createServer(async (req, res) => {
  const url = req.url || '/';
  const pathOnly = url.split('?')[0];

  if (
    PROXY_PREFIXES.some((p) => pathOnly === p || pathOnly.startsWith(p + '/'))
  ) {
    try {
      const target = API + url;
      const headers = { ...req.headers };
      delete headers.host;
      delete headers['accept-encoding'];
      const body = ['GET', 'HEAD'].includes(req.method || 'GET')
        ? undefined
        : await new Promise((resolve) => {
            const chunks = [];
            req.on('data', (c) => chunks.push(c));
            req.on('end', () => resolve(Buffer.concat(chunks)));
          });
      const upstream = await fetch(target, {
        body,
        headers,
        method: req.method,
        redirect: 'manual',
      });
      const out = {};
      upstream.headers.forEach((v, k) => {
        if (
          [
            'content-encoding',
            'content-length',
            'transfer-encoding',
            'connection',
          ].includes(k)
        )
          return;
        out[k] = v;
      });
      res.writeHead(upstream.status, out);
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.end(buf);
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('proxy error: ' + String(e));
    }
    return;
  }

  const safe = normalize(pathOnly).replace(/^(\.\.[/\\])+/, '');
  const file = join(DIST, safe);
  if (existsSync(file) && statSync(file).isFile()) {
    serveFile(res, file);
    return;
  }
  // SPA 回退
  const index = join(DIST, 'index.html');
  if (existsSync(index)) {
    serveFile(res, index);
    return;
  }
  res.writeHead(404);
  res.end('dist 不存在：' + DIST);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    'preview http://127.0.0.1:' + PORT + '  dist=' + DIST + '  api=' + API,
  );
});
