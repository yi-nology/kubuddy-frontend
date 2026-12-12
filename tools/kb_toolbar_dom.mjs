// 探针：资源全景图工具条的可交互元素结构（tag / role / tabindex / aria）—— 两侧对照。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://10.10.10.21:30893');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const CLUSTER = arg('cluster', 'a1epkbpw0buo');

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
await page.waitForTimeout(4000);
await page
  .goto(BASE + '/k8s/resource-map?clusterId=' + CLUSTER + '&namespaces=argus', {
    waitUntil: 'domcontentloaded',
    timeout: 120000,
  })
  .catch(() => {});
await page.waitForTimeout(45000);
const info = await page.evaluate(() => {
  const T = (el) =>
    (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // 工具条 = 顶部一行控件（含「数据源/集群/命名空间/状态/关系类别/搜索/刷新/全部展开」）
  const out = [];
  const cands = [
    ...document.querySelectorAll(
      'button, [role="button"], .el-select, .el-input, input',
    ),
  ].filter(vis);
  for (const el of cands.slice(0, 60)) {
    const r = el.getBoundingClientRect();
    const t = T(el);
    if (!t || t.length > 40) continue;
    if (r.y > 220) continue; // 只看顶部工具条区
    out.push({
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || '',
      tabindex: el.getAttribute('tabindex') ?? '',
      aria: el.getAttribute('aria-label') || '',
      cls: el.className.toString().slice(0, 46),
      text: t.slice(0, 24),
      y: Math.round(r.y),
      x: Math.round(r.x),
    });
  }
  return out;
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
