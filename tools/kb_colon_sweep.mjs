#!/usr/bin/env node
/** 扫多页表单 label：检测重复冒号 / 冒号缺失。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const PATHS = arg(
  'paths',
  '/cluster/export,/cluster/clusters/create,/config/system',
).split(',');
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
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(1500);

for (const p of PATHS) {
  await page
    .goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 120000 })
    .catch(() => {});
  await page.waitForTimeout(3000);
  const d = await page.evaluate(() => {
    const labels = Array.from(
      document.querySelectorAll(
        '.el-form-item__label, .el-descriptions__label',
      ),
    )
      .map((l) => (l.innerText || '').trim())
      .filter(Boolean);
    const dbl = labels.filter((t) => /：：|::|：:|:：/.test(t));
    const noColon = labels.filter((t) => !/[：:]$/.test(t) && t.length <= 8);
    return {
      total: labels.length,
      dbl,
      sample: labels.slice(0, 6),
      noColonCount: noColon.length,
    };
  });
  console.log(SIDE, p, JSON.stringify(d));
}
await browser.close();
