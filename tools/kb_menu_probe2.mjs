#!/usr/bin/env node
/** 探针6：侧边栏 —— 只取含 helm / 导出 的菜单项 + 其层级。 */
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
  viewport: { width: 1440, height: 900 },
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
await page.waitForTimeout(2500);

const nav = await page.evaluate(() => {
  const out = [];
  const walk = (el, depth) => {
    for (const c of el.children) {
      const cls = typeof c.className === 'string' ? c.className : '';
      if (
        c.classList &&
        (c.classList.contains('el-menu-item') ||
          c.classList.contains('el-sub-menu'))
      ) {
        const title = c.querySelector('.el-sub-menu__title');
        const t = (title ? title.innerText : c.innerText) || '';
        const clean = t.trim().split('\n')[0];
        if (/helm|导出|常用操作/i.test(clean)) {
          out.push({ depth, t: clean, cls: cls.slice(0, 80) });
          const sub = c.querySelector('.el-menu');
          if (sub) walk(sub, depth + 1);
        }
      } else {
        walk(c, depth);
      }
    }
  };
  const root =
    document.querySelector('aside') ||
    document.querySelector('.el-menu') ||
    document.body;
  walk(root, 0);
  return out;
});
console.log(SIDE, JSON.stringify(nav, null, 1));
await browser.close();
