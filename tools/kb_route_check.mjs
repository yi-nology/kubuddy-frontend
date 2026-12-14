#!/usr/bin/env node
/** 运行时路由核查：菜单里带/不带 component 的节点在 vue-router 里到底注册成什么。 */
import { chromium } from 'playwright';

const BASE = (process.argv[2] || '').replace(/\/+$/, '');
const TARGETS = process.argv.slice(3);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1600, height: 950 },
  locale: 'zh-CN',
});
await page.goto(BASE + '/login', {
  waitUntil: 'domcontentloaded',
  timeout: 90000,
});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill(process.env.KB_USER || 'admin');
await page.locator('input[type="password"]').first().fill(process.env.KB_PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 30000 })
  .catch(() => {});
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(3000);

const dump = await page.evaluate((targets) => {
  const app = document.querySelector('#app')?.__vue_app__;
  const router = app?.config?.globalProperties?.$router;
  if (!router) return { error: 'no router' };
  const routes = router.getRoutes().map((r) => ({
    path: r.path,
    name: r.name,
    hasComp: !!r.components?.default,
    children: (r.children || []).length,
    redirect:
      typeof r.redirect === 'string' ? r.redirect : r.redirect ? '(fn)' : '',
  }));
  const resolved = targets.map((t) => {
    const res = router.resolve(t);
    const m = res.matched || [];
    return {
      target: t,
      matched: m.map(
        (x) => x.path + (x.components?.default ? '' : ' [无组件]'),
      ),
      last: m.length ? m[m.length - 1].path : '(无匹配)',
    };
  });
  return { total: routes.length, routes, resolved };
}, TARGETS);

console.log('== 注册路由总数: ' + dump.total);
for (const t of TARGETS) {
  const r = (dump.resolved || []).find((x) => x.target === t);
  console.log('\n-- ' + t);
  if (!r) {
    console.log('   (无解析结果)');
    continue;
  }
  console.log('   命中链: ' + (r.matched.join('  →  ') || '(无匹配)'));
}
console.log('\n== 含这些路径前缀的注册路由 ==');
for (const r of dump.routes) {
  if (TARGETS.some((t) => r.path === t || r.path.startsWith(t + '/'))) {
    console.log(
      '  ' +
        r.path +
        '  name=' +
        r.name +
        '  有组件=' +
        r.hasComp +
        '  子路由=' +
        r.children +
        '  redirect=' +
        r.redirect,
    );
  }
}
await browser.close();
