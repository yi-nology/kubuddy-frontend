#!/usr/bin/env node
/** 登录后路由报错的详细序列化（console.error 参数 + window 错误）。 */
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
function exe() {
  const c = [
    arg('exe', ''),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    chromium.executablePath(),
  ];
  const cache = process.env.HOME + '/Library/Caches/ms-playwright';
  try {
    for (const d of readdirSync(cache)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort()
      .reverse())
      c.push(
        cache +
          '/' +
          d +
          '/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      );
  } catch {}
  return c.find((x) => x && existsSync(x)) || undefined;
}
const BASE = arg('base', 'http://10.60.226.43:30893').replace(/\/$/, '');
const USER = arg('user', 'admin');
const PASS = arg('pass', '');
const b = await chromium.launch({
  headless: true,
  ...(exe() ? { executablePath: exe() } : {}),
});
const page = await b.newPage();
await page.addInitScript(() => {
  window.__errs = [];
  const ser = (v) => {
    try {
      if (v instanceof Error)
        return v.message + ' | ' + (v.stack || '').slice(0, 300);
      if (typeof v === 'object') return JSON.stringify(v).slice(0, 400);
      return String(v).slice(0, 300);
    } catch {
      return '[unser]';
    }
  };
  const orig = console.error.bind(console);
  console.error = (...a) => {
    window.__errs.push(a.map(ser).join(' '));
    orig(...a);
  };
  window.addEventListener('error', (e) =>
    window.__errs.push('window.error: ' + (e.message || '')),
  );
  window.addEventListener('unhandledrejection', (e) =>
    window.__errs.push('rejection: ' + ser(e.reason)),
  );
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  try {
    localStorage.clear();
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(6000);
const out = await page.evaluate(() => ({
  url: location.pathname,
  errs: (window.__errs || []).slice(-6),
}));
console.log(JSON.stringify(out, null, 1));
await b.close();
