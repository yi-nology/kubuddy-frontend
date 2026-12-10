#!/usr/bin/env node
/**
 * KuBuddy —— 「被踢出」全站探针（登录态 → 逐路由硬导航 → 抓 401 真凶）。
 *
 * 为什么需要它：用户报「有的页面会把我直接踢出去」。踢出链是
 *   response 401 ⇒ notifyUnauthorized ⇒ resetAllStores ⇒ 回 /login
 * 而**触发它的 401 往往不是页面主接口**（可能是某个次要请求、独立端口、
 * 或过期令牌的续期请求）⇒ 必须逐页记录「哪条 URL 的哪个状态码」把会话打掉。
 *
 * 输出（stdout + --out JSON）：
 *   kickers[]   : 被踢的页面 + 踢出时命中的 401/403 URL + 是否丢令牌
 *   status401[] : 全站所有 401/403（含未踢出的页面的噪音）
 *
 * 用法：
 *   KB_PASS=xxx node tools/kb_kick_probe.mjs --base http://10.60.226.43:30893 \
 *     --out /tmp/kick.json
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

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
const OUT = arg('out', '/tmp/kick.json');
const EXE = arg(
  'exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
);
const SETTLE = Number(arg('settle', '1500'));
const ONLY = arg('paths', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const MAX = Number(arg('max', '0'));

if (!PASS) {
  console.error('缺少口令：用 KB_PASS=xxx 或 --pass');
  process.exit(2);
}
mkdirSync(dirname(OUT), { recursive: true });

/** 浏览器解析：显式 --exe > 系统 Chrome > playwright 自带（含缓存里更高版本的 chromium-XXXX）。 */
function resolveExe() {
  const candidates = [
    EXE,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    chromium.executablePath(),
  ];
  try {
    const cache = `${process.env.HOME}/Library/Caches/ms-playwright`;
    for (const d of readdirSync(cache)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort()
      .reverse()) {
      candidates.push(
        `${cache}/${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`,
        `${cache}/${d}/chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`,
      );
    }
  } catch {}
  return candidates.find((c) => c && existsSync(c)) || undefined;
}
const CHROME_EXE = resolveExe();
if (CHROME_EXE) console.log('浏览器 ' + CHROME_EXE);
const browser = await chromium.launch({
  headless: true,
  ...(CHROME_EXE ? { executablePath: CHROME_EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
  extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
});
const page = await ctx.newPage();
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();

/** 当前页的 401/403 收集桶（每次导航前清空）。 */
let bucket = [];
let consoleErrors = [];
page.on('response', (r) => {
  const st = r.status();
  if (st === 401 || st === 403) {
    // 只收 API 面：静态资源/图片不可能是鉴权失败真凶
    const u = r.url();
    if (/\.(png|jpg|jpeg|svg|ico|woff2?|css|js)(\?|$)/.test(u)) return;
    bucket.push(st + ' ' + u.replace(BASE, ''));
  }
});
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(norm(m.text()).slice(0, 200));
});
page.on('pageerror', (e) =>
  consoleErrors.push('pageerror ' + norm(String(e)).slice(0, 200)),
);

const TOKEN_HINT = /token|auth/i;
async function storageSnapshot() {
  return await page.evaluate((re) => {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (!new RegExp(re, 'i').test(k)) continue;
        const v = localStorage.getItem(k) || '';
        out.push({
          k,
          len: v.length,
          hasToken: /accessToken|"token"/i.test(v),
        });
      }
    } catch {}
    return out;
  }, TOKEN_HINT.source);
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
  await page.evaluate(() => {
    try {
      localStorage.setItem('kuboard-global.language', 'zh');
    } catch {}
  });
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
    .locator(
      'button[type="submit"], button:has-text("登录"), button:has-text("Login")',
    )
    .first()
    .click();
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
  if (/\/login/.test(page.url())) throw new Error('登录失败：仍停在 /login');
}

/** 运行时真实路由（Vue router），排除动态段与错误页。 */
async function runtimeRoutes() {
  const raw = await page.evaluate(() => {
    const roots = [...document.querySelectorAll('*')].filter(
      (el) => el.__vue_app__ && el.__vue_app__.config,
    );
    const set = new Set();
    for (const el of roots) {
      const r = el.__vue_app__.config.globalProperties.$router;
      if (!r) continue;
      for (const rt of r.getRoutes()) {
        const p = rt.path;
        if (!p || p.includes(':') || p.includes('*')) continue;
        if (/^\/(login|redirect)/.test(p)) continue;
        set.add(p);
      }
    }
    return [...set].sort();
  });
  return raw;
}

const result = {
  base: BASE,
  startedAt: new Date().toISOString(),
  routes: [],
  kickers: [],
  status401: [],
  noise: [],
};
const sleep = (ms) => page.waitForTimeout(ms);

await login();
let routes = ONLY.length ? ONLY : await runtimeRoutes();
if (MAX > 0) routes = routes.slice(0, MAX);
console.log('路由数 ' + routes.length);

for (let i = 0; i < routes.length; i++) {
  const path = routes[i];
  bucket = [];
  consoleErrors = [];
  let before = await storageSnapshot();
  let navErr = '';
  try {
    await page.goto(BASE + path, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
  } catch (e) {
    navErr = norm(String(e)).slice(0, 120);
  }
  await sleep(SETTLE);
  let finalUrl = page.url().replace(BASE, '');
  let kicked = /^\/login/.test(finalUrl) || /\/login\?/.test(finalUrl);
  let after = await storageSnapshot();
  const lost =
    before.filter((b) => b.hasToken).length > 0 &&
    after.filter((b) => b.hasToken).length === 0;
  const hits = [...new Set(bucket)];
  const row = {
    path,
    finalUrl,
    kicked,
    lostToken: lost,
    hits,
    consoleErrors: [...new Set(consoleErrors)].slice(0, 5),
    navErr,
  };
  result.routes.push(row);
  if (hits.length)
    result.status401.push(...hits.map((h) => ({ path, hit: h })));
  if (kicked || lost) {
    result.kickers.push(row);
    console.log(
      'KICKED ' + path + ' → ' + finalUrl + '  401s=' + JSON.stringify(hits),
    );
  } else {
    console.log('ok     ' + path);
  }
  if (kicked) {
    // 重新登录，继续下一路由（否则后续全部被误判）
    await login();
  }
}

result.finishedAt = new Date().toISOString();
writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log('---');
console.log(
  '被踢页面数 ' + result.kickers.length + ' / ' + result.routes.length,
);
for (const k of result.kickers)
  console.log('  ' + k.path + '  ' + JSON.stringify(k.hits));
await browser.close();
