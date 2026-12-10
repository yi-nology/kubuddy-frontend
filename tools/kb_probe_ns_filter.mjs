// 探针：namespaces 筛选区两态（收起/展开）+ 工具栏按钮清单。
// 用法: KB_PASS=xxx node tools/kb_probe_ns_filter.mjs --base http://…:30896 \
//         --exe '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
//         [--paths /k8s/api/namespaces] [--width 1440]
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const WIDTH = Number(arg('width', '1440'));
const PATHS = (arg('paths', '/k8s/api/namespaces') || '').split(',');

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: WIDTH, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();

// 登录（慢链路容错：与 kb_ab_capture 同款加宽等待）
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 150000 });
// 慢链路下 hydration 会在输入框可见后再整体重渲染一次，把已填的值清掉
// （实测报「请输入密码」）⇒ 等渲染稳定 + 填后校验，掉了就重填。
await page.waitForTimeout(3000);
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
// 整轮重试：慢链路下挂载/重渲染可能在「填完校验通过」之后才替换输入节点
// ⇒ 提交时 v-model 已空（实测「请输入密码」）。每轮都重填+点击+验 URL。
let loggedIn = false;
for (let round = 1; round <= 5 && !loggedIn; round++) {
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
console.error('[stage] after-login url=' + page.url());
if (/\/login/.test(page.url())) {
  const hint = await page
    .locator('.el-message, .el-form-item__error, [class*="error"]')
    .first()
    .innerText()
    .catch(() => '');
  console.error('[stage] still on login: ' + hint.slice(0, 200));
  process.exit(2);
}
await page.waitForTimeout(4000); // 避开登录成功后的自动跳转抢时序

const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error')
    pageErrors.push('[console] ' + m.text().slice(0, 300));
});

const snap = () =>
  page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const T = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();
    const formLabels = [...document.querySelectorAll('.el-form-item__label')]
      .filter(vis)
      .map(T)
      .filter(Boolean);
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
    const inputPlaceholders = [...document.querySelectorAll('input')]
      .filter(vis)
      .map((el) => (el.placeholder || '').trim())
      .filter(Boolean);
    return {
      formLabels,
      toolbar,
      inputPlaceholders,
      bodyTextLen: (document.body.innerText || '').length,
      mainChildren: document.querySelector('main, .vxe-table, .el-table')
        ? 1
        : 0,
    };
  });

const out = {};
for (const p of PATHS) {
  // 慢链路下首载常因 branding 等长请求失败把 #app 卡在空壳（appChildCount=0）
  // ⇒ 空白就重载，最多 --retries 轮。
  const waitMs = Number(arg('wait', '60000'));
  const retries = Number(arg('retries', '4'));
  let loaded = false;
  for (let t = 0; t < retries && !loaded; t++) {
    if (t === 0) {
      await page
        .goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 90000 })
        .catch(() => {});
    } else {
      console.error('[stage] 空白重载第 ' + t + ' 次');
      await page
        .reload({ waitUntil: 'domcontentloaded', timeout: 90000 })
        .catch(() => {});
    }
    await page.waitForTimeout(waitMs);
    const st = await page.evaluate(() => ({
      kids: document.querySelector('#app')?.childElementCount ?? -1,
      labels: document.querySelectorAll('.el-form-item__label').length,
    }));
    console.error(
      '[stage] ' +
        p +
        ' url=' +
        page.url() +
        ' appKids=' +
        st.kids +
        ' labels=' +
        st.labels,
    );
    // 原版（Java）没有 #app（kids=-1），只按「有筛选标签 + 非空壳」判加载。
    if (st.kids !== 0 && st.labels > 0) loaded = true;
  }
  if (!loaded) console.error('[stage] 警告：重载后仍未渲染出筛选区');
  const before = await snap();
  const btn = page.locator('button.search-isOpen, .search-isOpen').first();
  let after = null;
  if ((await btn.count()) && vis0(await btn)) {
    await btn.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1500);
    after = await snap();
    // 还原（合并），避免影响后续路径
    const back = page.locator('button.search-isOpen, .search-isOpen').first();
    if ((await back.count()) && (await back.innerText()).includes('合并')) {
      await back.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(800);
    }
  }
  out[p] = { width: WIDTH, before, after, pageErrors: pageErrors.slice(0, 6) };
  pageErrors.length = 0;
}
async function vis0(loc) {
  return loc.isVisible().catch(() => false);
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
