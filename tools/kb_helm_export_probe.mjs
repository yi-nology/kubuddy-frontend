#!/usr/bin/env node
/** 定向探针：原版/复刻 /helm/releases/list 页「导出入口」活体取证。 */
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
  .waitFor({ state: 'visible', timeout: 180000 });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator(
    'button[type="submit"], button:has-text("登录"), button:has-text("登 录")',
  )
  .first()
  .click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(1500);
console.log('logged in', page.url());

await page.goto(
  BASE +
    (CLUSTER
      ? '/helm/releases/list?clusterId=' + CLUSTER
      : '/helm/releases/list'),
  { waitUntil: 'domcontentloaded' },
);
await page.waitForTimeout(4000);

const dump = await page.evaluate(() => {
  const out = {
    url: location.href,
    buttons: [],
    exportTexts: [],
    headerRight: null,
    cardHeaders: [],
  };
  document
    .querySelectorAll('button, .el-button, a.el-link, [role=button]')
    .forEach((el) => {
      const t = (el.innerText || el.textContent || '').trim();
      if (!t) return;
      const chain = [];
      let n = el;
      for (let i = 0; i < 4 && n; i++) {
        chain.push(
          n.className && typeof n.className === 'string'
            ? n.className
            : n.tagName,
        );
        n = n.parentElement;
      }
      out.buttons.push({ t, chain });
    });
  document.querySelectorAll('*').forEach((el) => {
    const t = (el.innerText || '').trim();
    if (el.children.length === 0 && /导出|export|Export|下载/.test(t)) {
      out.exportTexts.push({
        t,
        tag: el.tagName,
        cls: el.className,
        chain: (function () {
          const c = [];
          let n = el;
          for (let i = 0; i < 5 && n; i++) {
            c.push(typeof n.className === 'string' ? n.className : n.tagName);
            n = n.parentElement;
          }
          return c;
        })(),
      });
    }
  });
  const hr = document.querySelector('.header-button-rf, .header-button-ri');
  if (hr) out.headerRight = hr.outerHTML.slice(0, 3000);
  document
    .querySelectorAll('.table-header')
    .forEach((h) => out.cardHeaders.push(h.outerHTML.slice(0, 4000)));
  return out;
});
dump.side = SIDE;
writeFileSync(
  '/tmp/helm-export-' + SIDE + '.json',
  JSON.stringify(dump, null, 1),
);
console.log(
  'buttons',
  dump.buttons.length,
  'exportTexts',
  JSON.stringify(dump.exportTexts),
);
console.log('headerRight', (dump.headerRight || '').slice(0, 600));
await browser.close();
