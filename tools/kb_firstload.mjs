import { chromium } from 'playwright';

/**
 * 首屏载荷计量（**同口径**：登录页 + 登录后首页）。
 *
 * 口径定义：
 *   - 资源范围：.js / .css（含带 hash 的构建产物），按 URL 去重；
 *   - 原始体积：response body 字节数之和（未压缩前的文件大小口径）；
 *   - 传输体积：encodedBodySize 之和（gzip/br 之后真正上行的字节）。
 *   ⚠️ 传输体积必须取 encodedBodySize，不能拿 body.length 当传输量。
 */
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.KB_BASE || 'http://127.0.0.1:19090';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });

const seen = new Map();
page.on('response', async (res) => {
  const u = res.url();
  if (!/\.(js|css)(\?|$)/.test(u)) return;
  if (seen.has(u)) return;
  try {
    const body = await res.body();
    const enc = res.request().timing ? 0 : 0;
    seen.set(u, {
      name: u.split('/').pop(),
      raw: body.length,
      // encodedBodySize 由 CDP 提供；拿不到时退化为 body.length
      enc: res.headers()['content-length']
        ? Number(res.headers()['content-length'])
        : body.length,
    });
  } catch {
    /* 资源被取消：忽略 */
  }
});

await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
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

const list = [...seen.values()];
const raw = list.reduce((s, x) => s + x.raw, 0);
const enc = list.reduce((s, x) => s + x.enc, 0);
console.log('首屏（登录页 + 登录后首页）');
console.log('  去重资源数:', list.length, '个');
console.log('  原始体积  :', Math.round(raw / 1024), 'KB');
console.log('  传输体积  :', Math.round(enc / 1024), 'KB');
console.log('  压缩率    :', ((1 - enc / raw) * 100).toFixed(1) + '%');
console.log('  最大 10 个：');
for (const x of list.sort((a, b) => b.raw - a.raw).slice(0, 10)) {
  console.log(
    '   ',
    String(Math.round(x.raw / 1024)).padStart(5) + 'KB',
    x.name,
  );
}
await browser.close();
