// A/B 探针：资源列表筛选区两态（收起/展开）+ 工具栏按钮 + 视口宽断点。
// 用法: KB_PASS=xxx node tools/kb_filter_ab.mjs --base http://… \
//         --exe '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
//         [--paths /k8s/api/namespaces,/k8s/api/pods] [--widths 1440,1920] [--out /tmp/x.json]
//
// 口径说明：滤选项取「可见的 el-form-item 标签」，工具栏取「可见按钮文本」，
// 折叠/展开两态分别采一次（点开关后），并记录开关按钮文案。
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const WIDTHS = (arg('widths', '1440,1920') || '').split(',').map(Number);
const PATHS = (arg('paths', '/k8s/api/namespaces') || '').split(',');
const OUT = arg('out', '');
const READY_MS = Number(arg('ready', '60000'));
/** 出现筛选项后再等多久才采样（慢链路下路由上下文可能晚于首帧就绪）。 */
const SETTLE_MS = Number(arg('settle', '1500'));

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: WIDTHS[0], height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

async function fillStable(selector, value, label) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(selector).first();
    await loc.waitFor({ state: 'visible', timeout: 150000 });
    await loc.fill(value).catch(() => {});
    await page.waitForTimeout(800);
    const v = await loc.inputValue().catch(() => '');
    if (v === value) return;
    console.error('[stage] ' + label + ' 填充未保持，重填 ' + (i + 1));
  }
  throw new Error(label + ' 填充失败');
}

let loggedIn = false;
for (let round = 1; round <= 5 && !loggedIn; round++) {
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
    .catch(() => {});
  await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 150000 });
  await page.waitForTimeout(3000);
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
  if (!/\/login/.test(page.url())) {
    loggedIn = true;
    break;
  }
  const hint = await page
    .locator('.el-form-item__error, .el-message')
    .first()
    .innerText()
    .catch(() => '');
  console.error(
    '[stage] 登录第 ' + round + ' 轮仍在 /login：' + hint.slice(0, 80),
  );
  await page.waitForTimeout(3000);
}
if (!loggedIn) {
  console.error('[stage] 登录失败（5 轮）');
  process.exit(2);
}
await page.waitForTimeout(4000);

const snap = () =>
  page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const T = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();
    // 按**视觉位置**排序（行内从左到右）—— 项序用 flex order 实现，
    // DOM 顺序 ≠ 视觉顺序 ⇒ 只按 DOM 排会误判。
    const formLabels = [...document.querySelectorAll('.el-form-item__label')]
      .filter(vis)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { text: T(el), x: r.x, y: r.y };
      })
      .filter((it) => it.text)
      .sort((a, b) => Math.round(a.y / 20) - Math.round(b.y / 20) || a.x - b.x)
      .map((it) => it.text);
    const inputs = [
      ...document.querySelectorAll(
        '.el-form-item input, .el-form-item textarea',
      ),
    ]
      .filter(vis)
      .map((el) => ({
        ph: el.getAttribute('placeholder') || '',
        type: el.getAttribute('type') || el.tagName.toLowerCase(),
        value: el.value || '',
      }));
    const toggleEl = document.querySelector('.search-isOpen');
    const toolbar = [
      ...document.querySelectorAll('button, a.el-button, .el-button'),
    ]
      .filter(vis)
      .filter((el) => !el.closest('.el-pagination, .vxe-pager'))
      .filter((el) => !el.closest('.el-table, .vxe-table'))
      .filter(
        (el) =>
          !el.closest(
            '.el-dialog, .el-message-box, .el-popover, [class*="guide"], [class*="onboard"], [class*="tour"]',
          ),
      )
      .map(T)
      .filter(Boolean);
    const blank = [
      ...document.querySelectorAll('.table-box__blank, [class*="blank"]'),
    ]
      .filter(vis)
      .map(T)
      .filter(Boolean);
    return {
      formLabels,
      inputs,
      toggle: toggleEl ? T(toggleEl) : null,
      toggleVisible: toggleEl ? vis(toggleEl) : false,
      toolbar,
      blank,
      title: document.title,
      url: location.pathname,
    };
  });

const out = { base: BASE, pages: {} };
for (const width of WIDTHS) {
  await page.setViewportSize({ width, height: 900 });
  for (const p of PATHS) {
    const key = width + ' ' + p;
    await page
      .goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 90000 })
      .catch(() => {});
    // 等筛选区/表格出现（原版分包冷加载慢，最多 READY_MS）
    const t0 = Date.now();
    while (Date.now() - t0 < READY_MS) {
      const has = await page
        .evaluate(
          () =>
            !!document.querySelector('.el-form-item__label, .search-isOpen'),
        )
        .catch(() => false);
      if (has) break;
      await page.waitForTimeout(1500);
    }
    await page.waitForTimeout(SETTLE_MS);
    const before = await snap();
    let after = null;
    const btn = page.locator('.search-isOpen').first();
    if ((await btn.count()) && (await btn.isVisible().catch(() => false))) {
      await btn.click({ timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1500);
      after = await snap();
      const back = page.locator('.search-isOpen').first();
      if (
        (await back.count()) &&
        ((await back.innerText().catch(() => '')) || '').includes('合并')
      ) {
        await back.click({ timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(800);
      }
    }
    out.pages[key] = { before, after };
    console.error(
      '[stage] ' + key + ' labels=' + JSON.stringify(before.formLabels),
    );
  }
}
if (OUT) {
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.error('[stage] 已写入 ' + OUT);
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
