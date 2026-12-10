// 探针：各页「创建时间」列的排序控件（sortBtn / sortLabel）。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const DEFAULT_PATHS =
  '/k8s/api/limitranges,/k8s/storage.k8s.io/storageclasses,/k8s/gateway.networking.k8s.io/gateways,/k8s/api/namespaces,/k8s/api/pods';
const PATHS = arg('paths', DEFAULT_PATHS).split(',');
const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 90000 });
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 20000 });
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(1500);
const out = {};
for (const p of PATHS) {
  await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(40000);
  out[p] = await page.evaluate(() => {
    const clone =
      '.vxe-table--fixed-left-wrapper, .vxe-table--fixed-right-wrapper';
    const ths = [...document.querySelectorAll('th')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !el.closest(clone);
    });
    const raw = ths.map((el) =>
      (el.innerText || '').replace(/\s+/g, ' ').trim(),
    );
    const i = raw.indexOf('创建时间');
    if (i < 0)
      return {
        col: false,
        url: location.pathname,
        thCount: ths.length,
        raw: raw.slice(0, 14),
        allTh: document.querySelectorAll('th').length,
        bodyLen: (document.body.innerText || '').length,
        head: (document.body.innerText || '')
          .replace(/\s+/g, ' ')
          .slice(0, 160),
      };
    const th = ths[i];
    const btn = th.querySelector(
      'button, [role="button"], .caret-wrapper, .vxe-cell--sort',
    );
    const label = (th.getAttribute('aria-label') || '').trim();
    const sortText = btn
      ? (btn.innerText || btn.getAttribute('aria-label') || '').trim()
      : '';
    return {
      col: true,
      sortBtn: !!btn,
      ariaSort: th.getAttribute('aria-sort') || '',
      sortText: sortText.slice(0, 40),
      label: label.slice(0, 40),
    };
  });
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
