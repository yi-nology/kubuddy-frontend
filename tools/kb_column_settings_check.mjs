#!/usr/bin/env node
/**
 * KuBuddy —— 列设置抽屉自检：开抽屉 → 取消勾选一列 → 确定 → 表头应少一列 → 刷新复原。
 */
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
function exe() {
  const c = [
    arg('exe', ''),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    chromium.executablePath(),
  ];
  const cache = process.env.HOME + '/Library/Caches/ms-playwright';
  try {
    for (const d of readdirSync(cache)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort()
      .reverse())
      c.push(
        cache +
          '/' +
          d +
          '/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      );
  } catch {}
  return c.find((x) => x && existsSync(x)) || undefined;
}
const BASE = arg('base', 'http://10.60.226.43:30893').replace(/\/$/, '');
const PASS = arg('pass', '');
const PATH = arg('path', '/k8s/api/nodes');

const b = await chromium.launch({
  headless: true,
  ...(exe() ? { executablePath: exe() } : {}),
});
const page = await b.newPage({
  viewport: { width: 1600, height: 900 },
  locale: 'zh-CN',
});
const headers = () =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.vxe-table--header-wrapper th .vxe-cell--title, .vxe-table--header-wrapper th',
      ),
    ]
      .map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean),
  );
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  try {
    localStorage.clear();
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(1500);
await page.goto(BASE + PATH, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);

const before = await headers();
await page.locator('[data-testid="btn-column-settings"]').click();
await page.waitForTimeout(800);
const options = await page.evaluate(() =>
  [...document.querySelectorAll('.el-drawer .el-checkbox')]
    .map((e) => (e.textContent || '').trim())
    .filter(Boolean),
);
const target = options[options.length - 1];
// 取消最后一列的勾选
await page.locator('.el-drawer .el-checkbox').last().click();
await page.waitForTimeout(300);
await page.locator('[data-testid="column-settings-apply"]').click();
await page.waitForTimeout(1200);
const after = await headers();
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
const restored = await headers();

console.log(
  JSON.stringify(
    {
      beforeCount: before.length,
      options,
      unchecked: target,
      afterCount: after.length,
      removed: before.filter((h) => !after.includes(h)),
      restoredCount: restored.length,
    },
    null,
    1,
  ),
);
await b.close();
