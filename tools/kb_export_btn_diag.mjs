#!/usr/bin/env node
/** dump 导出按钮的实际 DOM 与可点性。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const P = arg('path', '/k8s/api/configmaps');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(1500);
await page.evaluate(() =>
  document
    .querySelectorAll('.el-notification, .el-message')
    .forEach((e) => e.remove()),
);

await page.goto(BASE + P + '?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4500);
await page
  .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(1500);
await page.evaluate(() =>
  document
    .querySelectorAll('.el-notification, .el-message')
    .forEach((e) => e.remove()),
);

const info = await page.evaluate(() => {
  const els = Array.from(document.querySelectorAll('*')).filter((el) => {
    const t = (el.innerText || '').trim();
    return t === '导出 CSV' || t === '导出';
  });
  return els.slice(0, 6).map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    // 谁挡在上面？
    const cx = r.x + r.width / 2,
      cy = r.y + r.height / 2;
    const top = document.elementFromPoint(cx, cy);
    return {
      tag: el.tagName,
      cls: (el.className || '').toString().slice(0, 70),
      text: (el.innerText || '').trim(),
      rect: {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      },
      display: cs.display,
      visibility: cs.visibility,
      opacity: cs.opacity,
      pointerEvents: cs.pointerEvents,
      inViewport: r.y >= 0 && r.y < 950,
      topElement: top
        ? {
            tag: top.tagName,
            cls: (top.className || '').toString().slice(0, 60),
          }
        : null,
      isSelf: top === el || (top && el.contains(top)),
      html: el.outerHTML.slice(0, 300),
    };
  });
});
console.log(JSON.stringify(info, null, 1).slice(0, 4000));
await browser.close();
