#!/usr/bin/env node
/** 核验：两侧各页的「导出 CSV」按钮是否存在 + disabled 态（不点开，靠 testid/文案）。 */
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
const CASES = arg('cases', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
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
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2000);

const out = {};
for (const c of CASES) {
  await page.goto(BASE + c + '?clusterId=' + CLUSTER, {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  });
  await page.waitForTimeout(4500);
  for (let i = 0; i < 20; i++) {
    const ready = await page.evaluate(
      () =>
        document.querySelectorAll('.el-table__header th, .vxe-header--column')
          .length > 0 ||
        !!document.querySelector(
          '.el-empty__description, .el-table__empty-text',
        ),
    );
    if (ready) break;
    await page.waitForTimeout(1000);
  }
  const d = await page.evaluate(() => {
    const b =
      document.querySelector('[data-testid="kb-list-export-csv"]') ||
      Array.from(document.querySelectorAll('button, .el-button')).find((x) =>
        /导出\s*CSV/.test((x.innerText || '').trim()),
      );
    const rows = document.querySelectorAll(
      '.el-table__body tr, .vxe-body--row',
    ).length;
    const empty = !!document.querySelector(
      '.el-empty__description, .el-table__empty-text',
    );
    return {
      found: !!b,
      disabled: b ? b.disabled || b.classList.contains('is-disabled') : null,
      testid: b ? b.getAttribute('data-testid') : '',
      rows,
      empty,
    };
  });
  out[c] = d;
  console.log(SIDE, c, JSON.stringify(d));
}
writeFileSync('/tmp/expbtn-' + SIDE + '.json', JSON.stringify(out, null, 1));
await browser.close();
