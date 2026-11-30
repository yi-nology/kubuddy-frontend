import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const scripts = [];
page.on('response', async (res) => {
  if (res.request().resourceType() !== 'script') return;
  try {
    const b = await res.body();
    scripts.push({
      n: res.url().split('/').pop(),
      kb: Math.round(b.length / 1024),
    });
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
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
await page.waitForTimeout(4000);
const byKind = {};
for (const s of scripts) {
  const kind = s.n.replace(/-[A-Za-z0-9_-]{8}\.js$/, '').replace(/\.js$/, '');
  byKind[kind] = byKind[kind] || { n: 0, kb: 0 };
  byKind[kind].n += 1;
  byKind[kind].kb += s.kb;
}
const rows = Object.entries(byKind).sort((a, b) => b[1].kb - a[1].kb);
console.log('脚本 chunk 分类（按原始字节）:');
for (const [k, v] of rows.slice(0, 18))
  console.log(String(v.kb).padStart(6) + 'KB  x' + String(v.n).padStart(3), k);
console.log(
  '总:',
  scripts.length,
  'chunk /',
  scripts.reduce((s, x) => s + x.kb, 0),
  'KB 原始',
);
await browser.close();
