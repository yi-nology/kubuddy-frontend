// 登录页诊断 v2：列出超时仍未完成的请求（in-flight）与已完成请求耗时 top。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://10.10.10.21:30893');
const EXE = arg('exe', '');
const WAIT = Number(arg('wait', '45000'));

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const started = new Map();
const finished = [];
page.on('request', (r) => started.set(r, Date.now()));
page.on('requestfinished', (r) => {
  const t = started.get(r);
  finished.push({
    url: (r.url() || '').slice(0, 120),
    ms: t ? Date.now() - t : -1,
  });
  started.delete(r);
});
page.on('requestfailed', (r) => {
  started.delete(r);
  finished.push({ url: (r.url() || '').slice(0, 120), failed: true });
});

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page.waitForTimeout(WAIT);
const inflight = [...started.entries()].map(([r, t]) => ({
  url: (r.url() || '').slice(0, 140),
  ageMs: Date.now() - t,
}));
const slow = finished
  .filter((f) => f.ms > 3000 || f.failed)
  .sort((a, b) => (b.ms || 0) - (a.ms || 0))
  .slice(0, 12);
const state = await page
  .evaluate(() => ({
    inputs: document.querySelectorAll('input').length,
    bodyLen: (document.body.innerText || '').length,
  }))
  .catch(() => ({}));
console.log(
  JSON.stringify(
    {
      base: BASE,
      state,
      inflight: inflight.slice(0, 12),
      slowOrFailed: slow,
      finishedCount: finished.length,
    },
    null,
    1,
  ),
);
await browser.close();
