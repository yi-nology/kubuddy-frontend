#!/usr/bin/env node
/** 截原版新增用户弹窗（等 drawer 动画完成）+ 读标签的 ::after 内容。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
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
await page.goto(BASE + '/auth/users', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);

await page.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('button, .el-button')).find(
    (b) => /新增用户/.test(b.innerText || ''),
  );
  if (btn) btn.click();
});
await page.waitForTimeout(4000);

const info = await page.evaluate(() => {
  const all = Array.from(document.querySelectorAll('.el-drawer'));
  const d =
    all.find((x) => x.offsetWidth > 0 && x.offsetHeight > 0) ||
    all[all.length - 1];
  if (!d) return { opened: false, drawerCount: all.length };
  const r = d.getBoundingClientRect();
  const labels = Array.from(d.querySelectorAll('.el-form-item__label'))
    .slice(0, 8)
    .map((l) => {
      const kc = l.querySelector('.kb-colon');
      const after = kc ? getComputedStyle(kc, '::after') : null;
      return {
        t: (l.innerText || '').trim(),
        hasKbColon: !!kc,
        afterContent: after ? after.content : null,
        afterDisplay: after ? after.display : null,
      };
    });
  return {
    opened: true,
    drawerCount: all.length,
    cls: d.className.slice(0, 50),
    w: Math.round(r.width),
    h: Math.round(r.height),
    x: Math.round(r.x),
    y: Math.round(r.y),
    labels,
  };
});
console.log(SIDE + ':', JSON.stringify(info, null, 1));
if (info.opened && info.w > 0) {
  await page.screenshot({
    path: '/tmp/colon-dialog-' + SIDE + '.png',
    clip: {
      x: Math.max(info.x, 0),
      y: 0,
      width: Math.min(info.w, 1440),
      height: Math.min(info.h, 950),
    },
  });
  console.log('shot saved');
}
await browser.close();
