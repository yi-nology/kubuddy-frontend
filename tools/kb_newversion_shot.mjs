// 「检测到新版本」提示的**截图目检**（与 kb_newversion_check.mjs 的语义探针双轨）。
// 语义探针能证明 DOM 里存在该通知，但通知的位置（左下角）、层级、遮挡关系
// 只有截图能确认 —— 语义探针在 buttons/header 等维度不可信。
//
// 用法：
//   KB_PASS=<口令> node tools/kb_newversion_shot.mjs --base http://10.10.10.21:30893 \
//     --exe '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' --fake v9.9.9
// 产出：--out 指定的 JSON（截图路径 + 通知框几何位置），截图落在 --shot-dir。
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
const SHOT_DIR = arg('shot-dir', '/tmp/kb-newversion-shots');

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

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

const fs = await import('node:fs');
fs.mkdirSync(SHOT_DIR, { recursive: true });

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
await page.waitForTimeout(8000);

const geo = await page.evaluate(() => {
  const el = [...document.querySelectorAll('.el-notification')].find((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    w: Math.round(r.width),
    h: Math.round(r.height),
    viewport: { w: window.innerWidth, h: window.innerHeight },
    cls: el.className,
    title:
      el.querySelector('.el-notification__title')?.textContent?.trim() ?? '',
    body: (el.querySelector('.el-notification__content')?.innerText ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
  };
});

const full = `${SHOT_DIR}/newversion-full.png`;
await page.screenshot({ path: full, fullPage: false });
let crop = '';
if (geo) {
  const pad = 24;
  const x = Math.max(0, geo.x - pad);
  const y = Math.max(0, geo.y - pad);
  const width = Math.min(geo.viewport.w - x, geo.w + pad * 2);
  const height = Math.min(geo.viewport.h - y, geo.h + pad * 2);
  crop = `${SHOT_DIR}/newversion-notify.png`;
  await page.screenshot({ path: crop, clip: { x, y, width, height } });
}

const out = { base: BASE, fake: FAKE, geo, full, crop };
console.log(JSON.stringify(out, null, 1));
if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
await browser.close();
