// 原版顶栏结构取证：复刻与原版的顶栏高度差 6px，需查清原版顶栏的实际构成。
import { chromium } from 'playwright';

function arg(n, d) {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
}
const BASE = (arg('base', 'http://10.60.226.43:30895') || '').replace(
  /\/$/,
  '',
);
const PASS = process.env.KB_PASS || arg('pass', '');
const USER = arg('user', 'admin');

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

await page.goto(BASE + '/login', {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(3500);

await page
  .goto(BASE + '/k8s/api/nodes', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  })
  .catch(() => {});
await page.waitForTimeout(6000);

const info = await page.evaluate(() => {
  const pick = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      sel,
      top: Math.round(r.top),
      height: Math.round(r.height),
      bottom: Math.round(r.bottom),
      padding: cs.padding,
      background: cs.backgroundColor,
      borderBottom: cs.borderBottom,
      children: [...el.children].map((c) => {
        const cr = c.getBoundingClientRect();
        return {
          tag: c.tagName,
          cls: (c.className || '').toString().slice(0, 60),
          h: Math.round(cr.height),
          top: Math.round(cr.top),
        };
      }),
    };
  };
  const headers = [
    ...document.querySelectorAll(
      'header, [class*=header], [class*=Header], [class*=navbar], [class*=topbar]',
    ),
  ]
    .map((e) => {
      const r = e.getBoundingClientRect();
      return {
        cls: (e.className || '').toString().slice(0, 70),
        top: Math.round(r.top),
        h: Math.round(r.height),
      };
    })
    .filter((x) => x.h > 20 && x.h < 120)
    .slice(0, 12);
  return {
    title: document.title,
    headers,
    candidates: [
      'header',
      '.vben-layout-header',
      '.layout-header',
      '#app > div > div',
      '[class*=vben-layout]',
    ]
      .map(pick)
      .filter(Boolean),
    bodyFirstChildren: [...document.body.querySelectorAll('body > *')].map(
      (e) => ({
        tag: e.tagName,
        cls: (e.className || '').toString().slice(0, 60),
        h: Math.round(e.getBoundingClientRect().height),
      }),
    ),
  };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
