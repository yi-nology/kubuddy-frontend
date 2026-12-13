#!/usr/bin/env node
/** 扫原版多页：label 的 ::after content（CSS 冒号）+ innerText（文字冒号）⇒ 找原版无冒号的 label。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const USER = arg('user');
const PASS = arg('pass');
const PATHS = arg(
  'paths',
  '/auth/users,/auth/roles,/cluster/clusters,/config/system,/config/backup,/helm/marketplace/repos',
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
    const out = [];
    document.querySelectorAll('.el-form-item__label').forEach((l) => {
      const t = (l.innerText || '').trim();
      if (!t) return;
      const after = getComputedStyle(l, '::after').content;
      const kc = l.querySelector('.kb-colon');
      const kcAfter = kc ? getComputedStyle(kc, '::after').content : null;
      const hasColon =
        after !== 'none' ||
        (kcAfter !== null && kcAfter !== 'none' && kcAfter !== '""') ||
        /[：:]$/.test(t);
      out.push({ t, after, kcAfter, textColon: /[：:]$/.test(t), hasColon });
    });
    return out.slice(0, 10);
  });
  const noAny = d.filter((x) => !x.hasColon);
  console.log(
    p,
    'total=' + d.length,
    'withColon=' + (d.length - noAny.length),
    'NOcolon=' + noAny.length,
    JSON.stringify(noAny.slice(0, 6)),
  );
}
await browser.close();
