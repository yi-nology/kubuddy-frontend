#!/usr/bin/env node
/** 探针8：原版 —— 从后端菜单接口取 helm 相关菜单项（导出入口是否在菜单里）。 */
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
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
await page.waitForTimeout(2000);

const res = await page.evaluate(async () => {
  const paths = [];
  const push = (p) => {
    if (!paths.includes(p)) paths.push(p);
  };
  // 观察页面启动时实际调用过的 api（从 performance 资源名）
  performance.getEntriesByType('resource').forEach((e) => {
    if (/\/api\//.test(e.name)) push(new URL(e.name).pathname);
  });
  const probes = [];
  for (const p of [
    '/api/menu.kuboard.cn/v4/menus',
    '/api/menu.kuboard.cn/v4/menu',
    '/api/auth.kuboard.cn/v4/menus',
    '/api/user.kuboard.cn/v4/menus',
    '/api/system.kuboard.cn/v4/menus',
  ]) {
    try {
      const r = await fetch(p);
      const t = await r.text();
      probes.push({
        p,
        status: r.status,
        len: t.length,
        head: t.slice(0, 120),
      });
    } catch (e) {
      probes.push({ p, err: String(e) });
    }
  }
  return { paths, probes };
});
console.log(JSON.stringify(res, null, 1).slice(0, 3000));
await browser.close();
