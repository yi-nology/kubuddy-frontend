// 验证「检测到新版本」：拦截 GitHub Releases 响应喂一个更高版本，
// 断言通知出现 + 文案/链接 + 「忽略此版本」写 localStorage 且刷新后不再提示。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://10.10.10.21:30893');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const FAKE = arg('fake', 'v9.9.9');
const OUT = arg('out', '');

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

// 拦截最新版本接口：喂一个比当前(0.3.1)更高的版本
// 拦截最新版本接口：喂一个比当前(0.3.1)更高的版本。
// --mock=0 时不拦截 ⇒ 走真实 GitHub Releases ⇒ 验证「版本相同不误报 / 网络失败静默」。
const MOCK = arg('mock', '1') !== '0';
if (MOCK) {
  await page.route(
    '**/repos/yi-nology/kubuddy-service/releases/latest',
    (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          tag_name: FAKE,
          html_url: `https://github.com/yi-nology/kubuddy-service/releases/tag/${FAKE}`,
        }),
      }),
  );
}

async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 300000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 400000 });
await page.waitForTimeout(2000);
for (let round = 1; round <= 3; round++) {
  await fillStable('input[type="text"], input:not([type])', 'admin');
  await fillStable('input[type="password"]', PASS);
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 60000 })
    .catch(() => {});
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 180000 })
    .catch(() => {});
  if (!/\/login/.test(page.url())) break;
  await page.waitForTimeout(3000);
}
await page.waitForTimeout(6000);

const readNotify = () =>
  page.evaluate(() => {
    const items = [...document.querySelectorAll('.el-notification')].filter(
      (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      },
    );
    return items.map((el) => ({
      title:
        el.querySelector('.el-notification__title')?.textContent?.trim() ?? '',
      body: (el.querySelector('.el-notification__content')?.innerText ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
      href: el.querySelector('a')?.getAttribute('href') ?? '',
      linkText: (el.querySelector('a')?.textContent ?? '').trim(),
      cls: el.className,
    }));
  });

const first = await readNotify();
const ignoredBefore = await page.evaluate(() =>
  localStorage.getItem('kubuddy-ignored-version'),
);
// 点「忽略此版本」
const ignore = page
  .locator('.el-notification__content div', { hasText: '忽略此版本' })
  .last();
const hasIgnore = await ignore.count();
if (hasIgnore) await ignore.click({ timeout: 10000 }).catch(() => {});
await page.waitForTimeout(1500);
const afterIgnore = await readNotify();
const toast = await page.evaluate(() => {
  const t = [...document.querySelectorAll('.el-message')]
    .map((el) => (el.innerText || '').trim())
    .filter(Boolean);
  return t;
});
const ignoredAfter = await page.evaluate(() =>
  localStorage.getItem('kubuddy-ignored-version'),
);

// 刷新后应不再提示（同一版本被忽略）
await page
  .reload({ waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(12000);
const afterReload = await readNotify();

const out = {
  base: BASE,
  fake: FAKE,
  first,
  ignoredBefore,
  hasIgnore: hasIgnore > 0,
  toast,
  ignoredAfter,
  afterIgnore,
  afterReload,
};
console.log(JSON.stringify(out, null, 1));
if (OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
}
await browser.close();
