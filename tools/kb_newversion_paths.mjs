// 「检测到新版本」的**路径排除**验证（原版口径：`/logs/` 与 `/console/` 开头的路径跳过检测）。
//
// 测法（两处难点都要绕开）：
//   ① 两侧的 /logs/、/console/ 都由后端返回 404（不是 SPA 兜底路径），
//      直接访问浏览器进不到前端 ⇒ App 不 mount，测不到「按 pathname 跳过」。
//      办法：**同源 URL 改写** —— 让该路径的文档请求实际取 '/'，
//      浏览器地址栏/ location.pathname 仍是被测路径，App 正常 mount。
//      （不能用 route.fulfill 伪造 HTML：那样同源模块脚本会被 CORS 拦掉，App 根本不 mount。）
//   ② 未登录时路由守卫把任意路径 replace 到 /login?to=<path>，
//      pathname 被改写 ⇒ 判定不可复现。
//      办法：**先登录**（token 进 localStorage），守卫放行，pathname 保持不变。
//
// 对照组用一个正常路径（/dashboard）断言**会**弹 —— 保证探针本身有效。
//
// 用法：
//   KB_PASS=<口令> node tools/kb_newversion_paths.mjs \
//     --base http://10.10.10.21:30893 \
//     --exe '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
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

async function fillStable(page, sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 300000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}

// 第一步：登录（token 进 localStorage，后续页面复用同一 context 即带着登录态）。
const loginPage = await ctx.newPage();
await loginPage
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await loginPage
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 400000 });
await loginPage.waitForTimeout(2000);
for (let round = 1; round <= 3; round++) {
  await fillStable(loginPage, 'input[type="text"], input:not([type])', 'admin');
  await fillStable(loginPage, 'input[type="password"]', PASS);
  await loginPage
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 60000 })
    .catch(() => {});
  await loginPage
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 180000 })
    .catch(() => {});
  if (!/\/login/.test(loginPage.url())) break;
  await loginPage.waitForTimeout(3000);
}
const loggedIn = !/\/login/.test(loginPage.url());
await loginPage.close();

async function run(path) {
  const page = await ctx.newPage();
  const diag = { releaseHits: 0, errors: [] };
  page.on('console', (m) => {
    if (m.type() === 'error') diag.errors.push(m.text().slice(0, 140));
  });

  // 喂一个比当前版本高的版本 ⇒ 只要走到检测逻辑就一定会弹。
  await page.route('**/releases/latest', (route) => {
    diag.releaseHits += 1;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        tag_name: FAKE,
        html_url: `https://github.com/yi-nology/kubuddy-service/releases/tag/${FAKE}`,
      }),
    });
  });

  // 同源 URL 改写：文档请求实际取 '/'，浏览器仍处于被测路径。
  await page.route('**' + path, (route) => route.continue({ url: BASE + '/' }));

  await page
    .goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 120000 })
    .catch(() => {});
  await page.waitForTimeout(15000);

  const res = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.el-notification')].filter(
      (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      },
    );
    return {
      pathname: location.pathname,
      notified: items.length,
      title:
        items[0]
          ?.querySelector('.el-notification__title')
          ?.textContent?.trim() ?? '',
    };
  });
  await page.close();
  return { path, ...res, diag };
}

const results = [];
for (const p of ['/dashboard', '/logs/xxx', '/console/xxx']) {
  results.push(await run(p));
}

const out = { base: BASE, fake: FAKE, loggedIn, results };
console.log(JSON.stringify(out, null, 1));
if (OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
}
await browser.close();
