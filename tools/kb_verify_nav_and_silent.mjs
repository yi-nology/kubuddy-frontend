// 本轮改动的定点验证：顶部导航对齐 + 集群代理失败静默。
//
// 1) 顶部导航：复刻侧应与原版一致 —— 无标签页栏、面包屑只显示当前页名；
// 2) 集群代理静默：受限集群代理失败时，页面**不应**再刷 [kb:api] 请求失败 日志
//    （浏览器层无法抑制 403/401 的网络错误，但应用层日志必须消失）。
//
// 用法：node tools/kb_verify_nav_and_silent.mjs --base http://10.60.226.43:30893
import { chromium } from 'playwright';

function arg(n, d) {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
}
const BASE = (arg('base', 'http://10.60.226.43:30893') || '').replace(
  /\/$/,
  '',
);
const EXE = arg('exe', '');
const PASS = process.env.KB_PASS || arg('pass', '');
const USER = arg('user', 'admin');

// 受限集群（代理会被 RBAC 拒绝）——静默验证的关键样本。
const RESTRICTED = 'a3572cfsc2kg';

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

const consoleErrors = [];
const failedReqs = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(String(m.text()).slice(0, 140));
});
page.on('response', (r) => {
  if (r.status() >= 400)
    failedReqs.push(r.status() + ' ' + r.url().replace(BASE, ''));
});

// 登录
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

const out = { base: BASE, pages: [] };

for (const path of [
  '/k8s/api/nodes',
  '/cluster/clusters',
  '/k8s/api/pods',
  '/helm/releases/list',
]) {
  consoleErrors.length = 0;
  failedReqs.length = 0;
  await page
    .goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(6000);
  const dom = await page.evaluate(() => {
    const tabEls = document.querySelectorAll('.vben-tabs-content');
    const crumb = document.querySelector('.vben-breadcrumb');
    return {
      tabCount: tabEls.length,
      tabVisible: [...tabEls].filter((e) => e.getClientRects().length > 0)
        .length,
      breadcrumb: crumb ? crumb.textContent.replace(/\s+/g, ' ').trim() : null,
      headerHeight: (() => {
        const h = document.querySelector('.vben-layout-header, header');
        return h ? h.getBoundingClientRect().height : null;
      })(),
      contentTop: (() => {
        const m = document.querySelector(
          'main, .vben-layout-content, #content',
        );
        return m
          ? Math.round(
              m.getBoundingRects?.().top ?? m.getBoundingClientRect().top,
            )
          : null;
      })(),
    };
  });
  out.pages.push({
    path,
    ...dom,
    consoleErrors: [...new Set(consoleErrors)],
    // 应用层日志（[kb:api] 请求失败）——静默修复的判定依据。
    appLevelLogs: consoleErrors.filter((e) => e.includes('[kb:api]')),
    failed: [...new Set(failedReqs)].slice(0, 5),
  });
}

// 受限集群代理的定点验证：直接走 ScopeTree 触发的代理路径。
out.restrictedProxy = { clusterId: RESTRICTED };
consoleErrors.length = 0;
failedReqs.length = 0;
await page
  .goto(BASE + '/k8s/resource-map?clusterId=' + RESTRICTED, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  })
  .catch(() => {});
await page.waitForTimeout(7000);
out.restrictedProxy.consoleErrors = [...new Set(consoleErrors)];
out.restrictedProxy.appLevelLogs = consoleErrors.filter((e) =>
  e.includes('[kb:api]'),
);
out.restrictedProxy.failed = [...new Set(failedReqs)].slice(0, 5);

console.log(JSON.stringify(out, null, 1));
await browser.close();
