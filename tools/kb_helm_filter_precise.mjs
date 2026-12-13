#!/usr/bin/env node
/** 精准口径：form.el-form 内每个筛选项的 label + 可见性（原版与复刻通用）。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const WIDTH = Number(arg('width', '1440'));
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
  const forms = Array.from(
    document.querySelectorAll('form.el-form, .search-card form, form'),
  );
  const form = forms.find((f) => f.querySelector('.el-form-item')) || forms[0];
  if (!form) return null;
  const items = Array.from(form.querySelectorAll('.el-form-item')).map((fi) => {
    const labelEl = fi.querySelector('.el-form-item__label, label');
    return {
      label: labelEl ? (labelEl.innerText || '').trim() : '',
      visible: !!(fi.offsetWidth || fi.offsetHeight),
      hasSelect: !!fi.querySelector('.el-select'),
      hasBtn: !!fi.querySelector('button, .el-button'),
    };
  });
  const op = document.querySelector('.operation');
  return {
    items,
    opBtns: op
      ? Array.from(op.querySelectorAll('button, .el-button'))
          .map((b) => (b.innerText || '').trim())
          .filter(Boolean)
      : [],
  };
});
console.log(SIDE + '@' + WIDTH, JSON.stringify(d));
await browser.close();
