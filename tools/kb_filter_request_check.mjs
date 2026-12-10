// 功能验：events 页的「失效时间 / 类型」筛选项 ⇒ 请求参数是否真带上。
// 用法: KB_PASS=xxx node tools/kb_filter_request_check.mjs --base http://… --exe '<chrome>'
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:5175');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const PATH = arg('path', '/k8s/api/events');

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const reqs = [];
page.on('request', (r) => {
  const u = r.url();
  if (u.includes('/cluster-cache')) reqs.push(u);
});

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 150000 });
await page.waitForTimeout(3000);
async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 150000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}
for (let round = 1; round <= 5; round++) {
  await fillStable('input[type="text"], input:not([type])', 'admin');
  await fillStable('input[type="password"]', PASS);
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
await page
  .goto(BASE + PATH, { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page.waitForTimeout(12000);

const steps = [];
async function snap(tag) {
  // 原版口径：筛选变更不自动发请求，按「查询」才取数 ⇒ 每次快照前点查询。
  const go = page.locator('.operation button', { hasText: '查询' }).first();
  if (await go.count()) await go.click({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(4000);
  const last = reqs[reqs.length - 1] || '';
  const q = last.includes('?') ? last.slice(last.indexOf('?') + 1) : '';
  const pick = (k) => {
    const m = q.match(new RegExp('(?:^|&)' + k + '=([^&]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  };
  steps.push({
    tag,
    aliveType: pick('aliveType'),
    column1: pick('column1'),
    deleteTimeStart: pick('deleteTimeStart'),
    deleteTimeEnd: pick('deleteTimeEnd'),
    abnormalWorkloadFirst: pick('abnormalWorkloadFirst'),
    requests: reqs.length,
  });
}
await snap('初始');

// 展开筛选区（类型项默认收起）
const toggle = page.locator('.search-isOpen').first();
if (await toggle.count()) {
  await toggle.click({ timeout: 10000 }).catch(() => {});
}
await page.waitForTimeout(1500);

// 点「已失效」
const dead = page
  .locator('.kb-delete-time .el-radio', { hasText: '已失效' })
  .first();
if (await dead.count()) {
  await dead.click({ timeout: 10000 }).catch(() => {});
}
await snap('点已失效');

// 填失效时间区间
const rangeInputs = page.locator('.kb-delete-time .el-date-editor input');
if ((await rangeInputs.count()) >= 2) {
  await rangeInputs
    .nth(0)
    .fill('2026-12-01 00:00:00')
    .catch(() => {});
  await rangeInputs
    .nth(0)
    .press('Enter')
    .catch(() => {});
  await page.waitForTimeout(800);
  await rangeInputs
    .nth(1)
    .fill('2026-12-07 23:59:59')
    .catch(() => {});
  await rangeInputs
    .nth(1)
    .press('Enter')
    .catch(() => {});
}
await snap('填失效时间区间');

// 类型选「警告」
const sel = page.locator('.kb-search-type').first();
if (await sel.count()) {
  await sel.click({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const opt = page
    .locator('.el-select-dropdown__item', { hasText: '警告' })
    .first();
  if (await opt.count()) {
    await opt.click({ timeout: 10000 }).catch(() => {});
  }
}
await snap('选类型警告');

console.log(JSON.stringify({ base: BASE, path: PATH, steps }, null, 1));
await browser.close();
