#!/usr/bin/env node
/**
 * KuBuddy —— 登录页报错诊断（复现用户看到的提示 + 抓登录请求响应体）。
 */
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';

function arg(n, d) {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
}
function resolveExe() {
  const cands = [
    arg('exe', ''),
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
const BASE = (arg('base', 'http://10.60.226.43:30893') || '').replace(
  /\/$/,
  '',
);
const USER = arg('user', 'admin');
const PASS = arg('pass', '');
const PATHQ = arg('redirect', '/');

const browser = await chromium.launch({
  headless: true,
  ...(resolveExe() ? { executablePath: resolveExe() } : {}),
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const log = [];
page.on('response', async (r) => {
  const u = r.url();
  if (!/\/login(\.kubuddy\.cn\/v4\/login)?($|\?)/.test(u)) return;
  let body = '';
  try {
    body = (await r.text()).slice(0, 300);
  } catch {}
  log.push({ status: r.status(), url: u.replace(BASE, ''), body });
});
page.on('console', (m) => {
  if (m.type() === 'error')
    log.push({ consoleError: (m.text() || '').slice(0, 200) });
});

await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  try {
    localStorage.clear();
    sessionStorage.clear();
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(4000);

const ui = await page.evaluate(() => {
  const pick = (sel) =>
    [...document.querySelectorAll(sel)]
      .map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  return {
    url: location.pathname + location.search,
    messages: pick(
      '.el-message, .el-message__content, .el-alert__title, .el-form-item__error',
    ).slice(0, 5),
    bodyHint: (document.body.innerText || '')
      .replace(/\s+/g, ' ')
      .slice(0, 200),
  };
});
console.log(JSON.stringify({ ui, network: log.slice(0, 6) }, null, 1));
await browser.close();
