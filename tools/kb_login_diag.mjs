// 登录页诊断：抓 console 错误 / 失败请求 / DOM 状态 / 截图。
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
const errors = [];
const failed = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push((m.text() || '').slice(0, 200));
});
page.on('requestfailed', (r) =>
  failed.push(
    (r.url() || '').slice(0, 140) + ' :: ' + (r.failure()?.errorText || ''),
  ),
);
page.on('response', (r) => {
  if (r.status() >= 400)
    failed.push('HTTP ' + r.status() + ' ' + (r.url() || '').slice(0, 120));
});

const t0 = Date.now();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch((e) => errors.push('goto: ' + String(e).slice(0, 150)));
await page.waitForTimeout(WAIT);
const state = await page
  .evaluate(() => ({
    url: location.href,
    title: document.title,
    inputs: document.querySelectorAll('input').length,
    pwdVisible: (() => {
      const el = document.querySelector('input[type=password]');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    })(),
    bodyLen: (document.body.innerText || '').length,
    bodyHead: (document.body.innerText || '').slice(0, 200),
  }))
  .catch((e) => ({ evalErr: String(e).slice(0, 150) }));
await page
  .screenshot({ path: arg('shot', '/tmp/login-diag.png') })
  .catch(() => {});
console.log(
  JSON.stringify(
    {
      base: BASE,
      waitedMs: Date.now() - t0,
      state,
      errors: errors.slice(0, 8),
      failed: failed.slice(0, 8),
    },
    null,
    1,
  ),
);
await browser.close();
