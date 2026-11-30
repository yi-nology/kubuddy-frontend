#!/usr/bin/env node
import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.argv.includes('--base')
  ? process.argv[process.argv.indexOf('--base') + 1]
  : 'http://127.0.0.1:5173';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(m.text().slice(0, 200));
});
page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));

await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill('Kuboard123');
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(2500);

const invalid = [
  ...new Set(
    logs
      .filter((l) => l.includes('route component is invalid'))
      .map((l) => l.match(/invalid: ([^ ]+)/)?.[1])
      .filter(Boolean),
  ),
];
console.log('=== 缺页面的 component ===');
console.log(invalid.join('\n') || '(无)');

logs.length = 0;
errors.length = 0;
await page.goto(BASE + '/k8s/api/nodes', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
const html = await page.content();
console.log('=== /k8s/api/nodes ===');
console.log('html length:', html.length);
console.log(
  'has vxe:',
  html.includes('vxe-'),
  '| has el-table:',
  html.includes('el-table'),
);
console.log('pageerrors:', errors.slice(0, 5));
console.log('console errors:', [...new Set(logs)].slice(0, 6));
const bodyText = await page
  .locator('body')
  .innerText()
  .catch(() => '');
console.log('body text:', JSON.stringify(bodyText.slice(0, 300)));
await browser.close();
