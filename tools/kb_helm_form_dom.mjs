#!/usr/bin/env node
/** dump 原版 helm 列表页筛选区（表单）完整 DOM 结构。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const WIDTH = Number(arg('width', '1024'));
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: WIDTH, height: 900 },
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
await page.goto(BASE + '/helm/releases/list?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4000);

const d = await page.evaluate(() => {
  const op = document.querySelector('.operation');
  const card = op
    ? op.closest(
        '.card, [class*=search], [class*=table-search], form, div[class*=form]',
      )
    : null;
  // 找包含选择器的容器
  const selects = Array.from(
    document.querySelectorAll(
      '.el-select, .el-select__wrapper, input[placeholder*=集群], input[placeholder*=命名空间]',
    ),
  );
  return {
    opHtml: op ? op.outerHTML.slice(0, 1500) : null,
    selectInfo: selects.slice(0, 6).map((s) => ({
      cls: (typeof s.className === 'string' ? s.className : '').slice(0, 60),
      ph: s.getAttribute ? s.getAttribute('placeholder') || '' : '',
      visible: !!(s.offsetWidth || s.offsetHeight),
      chain: (function () {
        const c = [];
        let n = s;
        for (let i = 0; i < 5 && n; i++) {
          c.push(
            typeof n.className === 'string'
              ? n.className.slice(0, 40)
              : n.tagName,
          );
          n = n.parentElement;
        }
        return c;
      })(),
    })),
    cardHtml: card ? card.outerHTML.slice(0, 800) : null,
  };
});
console.log(JSON.stringify(d, null, 1).slice(0, 4500));
await browser.close();
