#!/usr/bin/env node
/**
 * KuBuddy —— 「被踢出」定点追踪（逐请求 + 响应体 code，定位真凶）。
 *
 * 与 kb_kick_probe.mjs 的分工：那个全站扫「哪些页被踢」，这个只盯少数几个页面，
 * 把导航期间的**每一个 API 请求/响应**都打出来（含 HTTP 200 + 信封 code 401 这种
 * 靠状态码看不见的失效形态），并记录 localStorage 里令牌长度与 /login 跳转时刻。
 *
 * 用法：
 *   KB_PASS=xxx node tools/kb_kick_trace.mjs --base http://10.60.226.43:30893 \
 *     --paths /k8s/api/pods,/k8s/apps/deployments
 */
import { existsSync, readdirSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const BASE = (arg('base', 'http://10.60.226.43:30893') || '').replace(
  /\/$/,
  '',
);
const USER = arg('user', 'admin');
const PASS = arg('pass', process.env.KB_PASS || '');
const PATHS = arg('paths', '/k8s/api/pods')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const SETTLE = Number(arg('settle', '5000'));
const EXE = arg('exe', '');

function resolveExe() {
  const cands = [
    EXE,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    chromium.executablePath(),
  ];
  try {
    const cache = process.env.HOME + '/Library/Caches/ms-playwright';
    for (const d of readdirSync(cache)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort()
      .reverse()) {
      cands.push(
        cache +
          '/' +
          d +
          '/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      );
    }
  } catch {}
  return cands.find((c) => c && existsSync(c)) || undefined;
}

const browser = await chromium.launch({
  headless: true,
  ...(resolveExe() ? { executablePath: resolveExe() } : {}),
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});

let log = [];
const t0 = Date.now();
const ts = () => ((Date.now() - t0) / 1000).toFixed(2) + 's';
const API = /\/(api|k8s-api)\//;

page.on('request', (r) => {
  if (!API.test(r.url())) return;
  const h = r.headers()['authorization'] || '';
  log.push({
    at: ts(),
    dir: 'REQ ',
    method: r.method(),
    url: r.url().replace(BASE, ''),
    bearerLen: h ? h.length - 7 : 0,
  });
});
page.on('response', async (r) => {
  if (!API.test(r.url())) return;
  const st = r.status();
  let note = '';
  const ct = r.headers()['content-type'] || '';
  if (/json/.test(ct)) {
    try {
      const txt = (await r.text()).slice(0, 4000);
      const m = txt.match(/"code"\s*:\s*(\d+)/);
      const msg = txt.match(/"message"\s*:\s*"([^"]{0,120})"/);
      if (m) note = 'code=' + m[1];
      if (msg) note += ' msg=' + msg[1];
      if (/Unauthorized|Malformed|token/i.test(txt) && !note)
        note = txt.slice(0, 120);
    } catch {}
  }
  log.push({
    at: ts(),
    dir: 'RESP',
    status: st,
    url: r.url().replace(BASE, ''),
    note,
  });
});
page.on('framenavigated', (f) => {
  if (f === page.mainFrame())
    log.push({ at: ts(), dir: 'NAV ', url: f.url().replace(BASE, '') });
});

async function tokenLen() {
  return await page
    .evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (/token|auth/i.test(k))
          return k + '=' + (localStorage.getItem(k) || '').length;
      }
      return 'none';
    })
    .catch(() => 'n/a');
}

async function login() {
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
    .catch(() => {});
  await page
    .evaluate(() => {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {}
    })
    .catch(() => {});
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  await page
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill(USER);
  await page.locator('input[type="password"]').first().fill(PASS);
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click();
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
  console.log(
    '[' +
      ts() +
      '] 登录后 URL=' +
      page.url().replace(BASE, '') +
      ' storage=' +
      (await tokenLen()),
  );
}

await login();
for (const p of PATHS) {
  console.log('\n===== ' + p + ' =====');
  log = [];
  await page
    .goto(BASE + p, { waitUntil: 'domcontentloaded' })
    .catch((e) => console.log('nav err ' + e));
  await page.waitForTimeout(SETTLE);
  console.log(
    'final=' + page.url().replace(BASE, '') + ' storage=' + (await tokenLen()),
  );
  for (const l of log) {
    if (l.dir === 'REQ ')
      console.log(
        l.at +
          ' ' +
          l.dir +
          ' ' +
          l.method +
          ' ' +
          l.url +
          '  bearer=' +
          l.bearerLen,
      );
    else if (l.dir === 'RESP')
      console.log(
        l.at +
          ' ' +
          l.dir +
          ' ' +
          (l.status || '') +
          ' ' +
          l.url +
          '  ' +
          (l.note || ''),
      );
    else console.log(l.at + ' NAV ' + l.url);
  }
  if (/\/login/.test(page.url())) {
    await login();
  }
}
await browser.close();
