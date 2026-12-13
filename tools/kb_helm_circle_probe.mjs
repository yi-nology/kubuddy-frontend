#!/usr/bin/env node
/** 探针2：原版 helm 列表页 —— 逐枚点开表头右侧圆钮，dump 弹出层内容 + 左侧菜单「导出」项上下文。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082').replace(/\/$/, '');
const SIDE = arg('side', 'orig');
const USER = arg('user', 'admin');
const PASS = arg('pass', '');
const CLUSTER = arg('cluster-id', '');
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
await page.waitForTimeout(1500);
console.log('login ->', page.url());

await page.goto(BASE + '/helm/releases/list?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);

const out = { side: SIDE, url: page.url(), circles: [], menuExport: null };

// 左侧菜单里的「导出」项上下文
out.menuExport = await page.evaluate(() => {
  const hits = Array.from(
    document.querySelectorAll('.el-menu-item, .el-sub-menu__title, a'),
  ).filter((e) => /导出/.test(e.innerText || ''));
  return hits.map((e) => {
    const parent = e.closest('.el-sub-menu');
    return {
      t: (e.innerText || '').trim().slice(0, 80),
      cls: e.className,
      href:
        e.getAttribute('href') ||
        e.querySelector('a')?.getAttribute('href') ||
        '',
      subTitle: parent
        ? (parent.querySelector('.el-sub-menu__title')?.innerText || '').trim()
        : '',
      visible: !!(e.offsetWidth || e.offsetHeight),
    };
  });
});

// 逐枚点开表头右侧圆钮
const n = await page.locator('.header-button-ri > button').count();
out.circleCount = n;
for (let i = 0; i < n; i++) {
  const btn = page.locator('.header-button-ri > button').nth(i);
  await btn.click({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const popup = await page.evaluate(() => {
    const pops = Array.from(
      document.querySelectorAll(
        '.el-popper, .el-dropdown-menu, .el-dialog, .el-drawer, .el-message-box',
      ),
    );
    return pops
      .filter((p) => p.offsetWidth || p.offsetHeight)
      .map((p) => ({
        cls: (p.className || '').toString().slice(0, 120),
        text: (p.innerText || '').trim().replace(/\n+/g, ' | ').slice(0, 900),
        html: p.outerHTML.slice(0, 1200),
      }));
  });
  out.circles.push({ idx: i, popup });
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(600);
  // 关闭弹层
  await page
    .locator('.el-popper .el-popper__close, .el-dialog__headerbtn')
    .first()
    .click({ timeout: 3000 })
    .catch(() => {});
  await page.waitForTimeout(500);
}
writeFileSync(
  '/tmp/helm-circle-' + SIDE + '.json',
  JSON.stringify(out, null, 1),
);
console.log(
  JSON.stringify(
    {
      circles: n,
      menuExport: out.menuExport,
      popups: out.circles.map((c) => c.popup.map((p) => p.text.slice(0, 300))),
    },
    null,
    1,
  ),
);
await browser.close();
