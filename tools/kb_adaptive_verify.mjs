#!/usr/bin/env node
/** 现网双侧：自适应列逐档视口对比（可选列的显隐）。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const CASES = arg(
  'cases',
  '/k8s/apps/deployments,/k8s/apps/statefulsets,/k8s/rbac.authorization.k8s.io/roles',
).split(',');
const WIDTHS = arg('widths', '1920,1600,1280').split(',').map(Number);
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const out = { side: SIDE, cases: {} };
for (const W of WIDTHS) {
  const ctx = await browser.newContext({
    viewport: { width: W, height: 950 },
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
    .catch(() => {});
  // 隧道抖动时登录页可能加载不出来 ⇒ 重试
  for (let i = 0; i < 5; i++) {
    const ok = await page
      .locator('input[type="password"]')
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    if (ok) break;
    await page
      .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 60000 })
      .catch(() => {});
    await page.waitForTimeout(2000);
  }
  await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  await page.waitForTimeout(1500);
  await page
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill(USER);
  await page.locator('input[type="password"]').first().fill(PASS);
  await page.locator('button:has-text("登录")').first().click();
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
    .catch(() => {});
  await page.waitForTimeout(2000);
  await page.evaluate(() =>
    document
      .querySelectorAll('.el-notification, .el-message')
      .forEach((e) => e.remove()),
  );

  for (const c of CASES) {
    await page.goto(BASE + c + '?clusterId=' + CLUSTER, {
      waitUntil: 'domcontentloaded',
      timeout: 120000,
    });
    await page.waitForTimeout(3500);
    // 等表格主体就位（表头出现或空态出现）—— 原版渲染慢
    for (let i = 0; i < 25; i++) {
      const ready = await page.evaluate(() => {
        const th = document.querySelectorAll(
          '.el-table__header th, .vxe-header--column',
        );
        const empty = document.querySelector(
          '.el-table__empty-text, .el-empty__description',
        );
        return th.length > 0 || !!empty;
      });
      if (ready) break;
      await page.waitForTimeout(1000);
    }
    await page.waitForTimeout(1500);
    const d = await page.evaluate(() => {
      const heads = Array.from(
        document.querySelectorAll('.el-table__header th, .vxe-header--column'),
      )
        .map((th) => ({
          t: (th.innerText || '').trim(),
          visible: !!(th.offsetWidth || th.offsetHeight),
        }))
        .filter((h) => h.t);
      const scrollerSel = [
        '.el-table .el-scrollbar__wrap',
        '.vxe-table--body-wrapper',
        '.el-table__body-wrapper',
      ];
      const scroller = document.querySelector(
        '.el-table .el-scrollbar__wrap, .vxe-table--body-wrapper',
      );
      return {
        visibleHeads: heads.filter((h) => h.visible).map((h) => h.t),
        contentWidth: scroller ? Math.round(scroller.clientWidth) : null,
      };
    });
    const key = W + ' ' + c;
    out.cases[key] = d;
    console.log(
      SIDE,
      key,
      'width=' + d.contentWidth,
      JSON.stringify(d.visibleHeads),
    );
  }
  await ctx.close();
}
writeFileSync('/tmp/adaptive-' + SIDE + '.json', JSON.stringify(out, null, 1));
await browser.close();
