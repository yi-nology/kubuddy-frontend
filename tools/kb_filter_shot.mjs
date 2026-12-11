// 截图对比：资源列表筛选卡（可见布局，含项顺序）。
// 用法: KB_PASS=xxx node tools/kb_filter_shot.mjs --base http://… --paths /k8s/api/events \
//         --widths 1440,1920 --out-prefix /tmp/shot
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const WIDTHS = (arg('widths', '1440,1920') || '').split(',').map(Number);
const PATHS = (arg('paths', '/k8s/api/events') || '').split(',');
const PREFIX = arg('out-prefix', '/tmp/shot');
const READY_MS = Number(arg('ready', '90000'));
const TAG = arg('tag', 'x');

mkdirSync('/tmp', { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: WIDTHS[0], height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 150000 });
await page.waitForTimeout(3000);
async function fillStable(sel, val, label) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 150000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
    console.error('[stage] ' + label + ' 填充未保持，重填 ' + (i + 1));
  }
}
for (let round = 1; round <= 5; round++) {
  await fillStable('input[type="text"], input:not([type])', 'admin', '用户名');
  await fillStable('input[type="password"]', PASS, '密码');
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 30000 })
    .catch(() => {});
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 180000 })
    .catch(() => {});
  if (!/\/login/.test(page.url())) break;
  await page.waitForTimeout(3000);
}
await page.waitForTimeout(4000);

for (const width of WIDTHS) {
  await page.setViewportSize({ width, height: 900 });
  for (const p of PATHS) {
    await page
      .goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 90000 })
      .catch(() => {});
    const t0 = Date.now();
    while (Date.now() - t0 < READY_MS) {
      const has = await page
        .evaluate(() => !!document.querySelector('.el-form-item__label'))
        .catch(() => false);
      if (has) break;
      await page.waitForTimeout(1500);
    }
    await page.waitForTimeout(2500);
    const card = arg('full', '')
      ? page.locator('body')
      : page.locator('.table-search, .filter-card, .card.table-search').first();
    const file = `${PREFIX}-${TAG}-${width}-${p.replace(/\//g, '_')}.png`;
    if (await card.count()) {
      await card
        .screenshot({ path: file })
        .catch((e) => console.error('[shot-err]', String(e).slice(0, 120)));
      console.error('[stage] 已截图 ' + file);
    } else {
      console.error('[stage] 未找到筛选卡 ' + p);
    }
  }
}
await browser.close();
