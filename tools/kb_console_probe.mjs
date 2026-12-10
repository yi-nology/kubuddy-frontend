#!/usr/bin/env node
/**
 * KuBuddy —— 控制台错误/失败请求探针（页面空白时定位用）。
 *
 * 用法：node tools/kb_console_probe.mjs --base http://… --path /login
 */
import { existsSync, readdirSync } from 'node:fs';

import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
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
const PATH = arg('path', '/login');
const browser = await chromium.launch({
  headless: true,
  ...(resolveExe() ? { executablePath: resolveExe() } : {}),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 240));
});
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 240)));
page.on('requestfailed', (r) =>
  errs.push(
    'failed: ' +
      r.url().replace(BASE, '') +
      ' ' +
      (r.failure()?.errorText || ''),
  ),
);
page.on('response', (r) => {
  if (r.status() >= 400 && !/\.(png|svg|ico|woff2?)($|\?)/.test(r.url()))
    errs.push(r.status() + ': ' + r.url().replace(BASE, ''));
});
await page.goto(BASE + PATH, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
const body = await page.evaluate(() =>
  (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 200),
);
console.log(
  JSON.stringify(
    {
      url: page.url().replace(BASE, ''),
      body,
      errors: [...new Set(errs)].slice(0, 10),
    },
    null,
    1,
  ),
);
await browser.close();
