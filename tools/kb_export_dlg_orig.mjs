#!/usr/bin/env node
/** 原版：导出对话框精确采集（与 kb_export_dlg_exact 同口径）。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const P = arg('path', '/k8s/api/configmaps');
const QUERY = arg('query', '');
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
for (let i = 0; i < 6; i++) {
  const ok = await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (ok) break;
  await page.waitForTimeout(2000);
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
}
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
await page.goto(
  BASE + P + '?clusterId=' + CLUSTER + (QUERY ? '&' + QUERY : ''),
  { waitUntil: 'domcontentloaded', timeout: 120000 },
);
await page.waitForTimeout(6000);
for (let i = 0; i < 20; i++) {
  const ready = await page.evaluate(
    () => document.querySelectorAll('.el-table__header th').length > 0,
  );
  if (ready) break;
  await page.waitForTimeout(1000);
}
await page.click('[data-testid="kb-list-export-csv"]').catch(() => {});
await page.waitForTimeout(3000);

const d = await page.evaluate(() => {
  // 原版容器：.export-csv
  const box = document.querySelector('.export-csv');
  if (!box) return { none: true };
  const cols = Array.from(box.querySelectorAll('.el-checkbox'))
    .map((c) => (c.innerText || '').trim())
    .filter(Boolean);
  const radios = Array.from(box.querySelectorAll('.el-radio')).map((c) => ({
    t: (c.innerText || '').trim(),
    disabled:
      c.classList.contains('is-disabled') ||
      !!c.querySelector('input')?.disabled,
  }));
  const meta = (box.querySelector('.export-csv__meta')?.innerText || '').trim();
  const hints = Array.from(
    box.querySelectorAll('.export-csv__hint, .export-csv__scope-hint'),
  )
    .map((h) => (h.innerText || '').trim())
    .filter(Boolean);
  const locked = Array.from(
    box.querySelectorAll('.export-csv__range-locked'),
  ).map((l) => (l.innerText || '').trim());
  return { cols, radios, meta, hints, locked };
});
console.log(JSON.stringify(d, null, 1));
await browser.close();
