// 本轮改动的 3 个页面：双侧整屏截图（目检）+ events「关联对象」跳转验证。
//
// 用法：
//   node tools/kb_r11_shots.mjs --side mine --base http://10.10.10.21:30893 \
//     --pass <口令> --exe '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
//
// 产出：/tmp/kb-r11-shots/<side>-<slug>.png + JSON（含跳转验证结果）。
import { chromium } from 'playwright';
import fs from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const SIDE = arg('side', 'mine');
const BASE = arg('base', 'http://10.10.10.21:30893');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const OUT_DIR = arg('out-dir', '/tmp/kb-r11-shots');

const PAGES = [
  { slug: 'helm', path: '/helm/releases/list' },
  { slug: 'events', path: '/k8s/api/events' },
  { slug: 'audit', path: '/audit/event' },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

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

const results = [];
for (const p of PAGES) {
  await page
    .goto(BASE + p.path, { waitUntil: 'domcontentloaded', timeout: 120000 })
    .catch(() => {});
  // 这两页要拉大量数据（events 全量、audit 滚动窗口）⇒ 等表格出现，最多 60s
  await page
    .locator('.vxe-table, .el-table, table')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(8000);
  const file = `${OUT_DIR}/${SIDE}-${p.slug}.png`;
  await page.screenshot({ path: file, fullPage: false });
  const info = await page.evaluate(() => {
    const footers = [
      ...document.querySelectorAll('.el-pagination, .vxe-pager'),
    ].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const toolbarTexts = [...document.querySelectorAll('button')]
      .map((b) => (b.innerText || '').trim())
      .filter(Boolean);
    const links = [
      ...document.querySelectorAll('.involved-link, td a, td button'),
    ].length;
    return {
      pagerCount: footers.length,
      pagerText: footers.map((f) =>
        (f.innerText || '').replace(/\s+/g, ' ').trim(),
      ),
      toolbarTexts,
      clickableInCells: links,
    };
  });
  results.push({ path: p.path, file, ...info });
}

// events「关联对象」跳转验证：
//   ① 等表格稳定后，点**首个**链接一次，断言 URL 变化并落到详情页；
//   ② 拦截接口，注入一条**未知 kind** 的事件，点它的关联对象，验证不抛 JS 异常、有明确兜底。
let nav = [];
if (SIDE === 'mine') {
  await page
    .goto(BASE + '/k8s/api/events', { waitUntil: 'domcontentloaded' })
    .catch(() => {});
  await page
    .locator('.involved-link')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(6000);

  const firstLink = page.locator('.involved-link').first();
  const firstText = (await firstLink.innerText().catch(() => '')).trim();
  const before = page.url();
  await firstLink.click({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(6000);
  const after = page.url();
  nav.push({
    case: 'first-link',
    text: firstText,
    changed: after !== before,
    landed: after,
  });

  // ② 未知 kind：拦下事件接口，在列表头部塞一条 kind="NotARealKind" 的事件
  await page.route('**/events*', async (route) => {
    const resp = await route.fetch().catch(() => null);
    if (!resp) return route.fulfill({ json: { items: [] } });
    try {
      const body = await resp.json();
      const list = body?.items ?? body?.data?.items;
      if (Array.isArray(list) && list.length > 0) {
        const sample = structuredClone(list[0]);
        sample.metadata = {
          ...(sample.metadata ?? {}),
          name: 'unknown-kind-probe.0001',
          namespace: 'default',
          uid: 'unknown-kind-probe-uid',
        };
        sample.involvedObject = {
          apiVersion: 'example.com/v1',
          kind: 'NotARealKind',
          name: 'no-such-object-xyz',
          namespace: 'default',
        };
        list.unshift(sample);
        return route.fulfill({ response: resp, json: body });
      }
    } catch {
      // 非 JSON 响应原样放行
    }
    return route.fulfill({ response: resp });
  });
  const errors = [];
  const onPageErr = (e) => errors.push(String(e));
  page.on('pageerror', onPageErr);
  await page
    .goto(BASE + '/k8s/api/events', { waitUntil: 'domcontentloaded' })
    .catch(() => {});
  await page
    .locator('.involved-link')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(5000);
  const unknownBefore = page.url();
  await page
    .locator('.involved-link')
    .first()
    .click({ timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(5000);
  const unknownAfter = page.url();
  const toast = await page.evaluate(() =>
    [...document.querySelectorAll('.el-message')]
      .map((el) => (el.innerText || '').trim())
      .filter(Boolean),
  );
  page.off('pageerror', onPageErr);
  nav.push({
    case: 'unknown-kind',
    changed: unknownAfter !== unknownBefore,
    landed: unknownAfter,
    toast,
    pageErrors: errors,
  });
}

const out = { side: SIDE, base: BASE, results, nav };
console.log(JSON.stringify(out, null, 1));
fs.writeFileSync(`${OUT_DIR}/${SIDE}.json`, JSON.stringify(out, null, 1));
await browser.close();
