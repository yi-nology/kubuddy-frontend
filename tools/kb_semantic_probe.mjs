// 跨实现通用的资源全景图 DOM 探针（不依赖任一侧的框架类名）。
//
// 为什么不用 kb_rm_probe.mjs 的选择器：那一版按**复刻**的 vben/vue-flow 结构取
//   （.vxe-*、.kb-op-actions 等），在**原版**（自研 div 网格 + Element Plus 控件）
//   侧几乎采空 ⇒ 两侧数据不可比。本版只依赖「可见文本 + 视觉位置 + 通用 EP 类名」，
//   两侧都能采到 ⇒ 差��清单才有意义。
//
// 用法: KB_PASS=xxx node tools/kb_semantic_probe.mjs --base http://… --exe '<chrome>' \
//         --cluster <uid> [--namespaces argus] --out /tmp/x.json [--shot /tmp/x.png]
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const CLUSTER = arg('cluster', '');
const NS = arg('namespaces', '');
const OUT = arg('out', '');
const SHOT = arg('shot', '');
const SETTLE = Number(arg('settle', '12000'));

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push((m.text() || '').slice(0, 160));
});

const T = (el) =>
  (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
const vis = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 300000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}

// 登录：等真正离开 /login（慢链路上固定等 3s 会误判）
for (let round = 1; round <= 3; round++) {
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
    .catch(() => {});
  if (!/\/login/.test(page.url())) break;
  await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 400000 });
  await page.waitForTimeout(2000);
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
if (/\/login/.test(page.url())) {
  console.error('[semantic] 登录失败');
  process.exit(2);
}
await page.waitForTimeout(4000);

const target = arg('path', '')
  ? BASE + arg('path', '')
  : BASE +
    '/k8s/resource-map' +
    (CLUSTER ? '?clusterId=' + CLUSTER : '') +
    (NS ? (CLUSTER ? '&' : '?') + 'namespaces=' + NS : '');
await page
  .goto(target, { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(SETTLE);

const snap = await page.evaluate(() => {
  const T = (el) =>
    (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const pos = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y };
  };
  const short = (el) => {
    const t = T(el);
    return t.length > 0 && t.length <= 40 ? t : '';
  };

  // ① 表单标签（Element Plus 通用类名，两侧都用）
  const labels = [...document.querySelectorAll('.el-form-item__label')]
    .filter(vis)
    .map((el) => ({ t: T(el), ...pos(el) }))
    .filter((i) => i.t)
    .sort((a, b) => Math.round(a.y / 20) - Math.round(b.y / 20) || a.x - b.x)
    .map((i) => i.t);

  // ② 可见按钮（文本 + aria-label + title），按视觉位置
  const buttons = [...document.querySelectorAll('button, [role="button"]')]
    .filter(vis)
    .map((el) => ({
      t: short(el),
      a: el.getAttribute('aria-label') || '',
      ti: el.getAttribute('title') || '',
      ...pos(el),
    }))
    .filter((i) => i.t || i.a || i.ti)
    .sort((a, b) => Math.round(a.y / 20) - Math.round(b.y / 20) || a.x - b.x)
    .map((i) => i.t || i.a || i.ti);

  // ③ 表头行：找到含「名称」的最窄可见祖先行，取其可见子文本
  let header = [];
  const leaves = [...document.querySelectorAll('*')].filter(
    (el) => vis(el) && el.children.length === 0 && short(el),
  );
  const nameLeaf = leaves.find((el) => /名称/.test(T(el)));
  if (nameLeaf) {
    let node = nameLeaf;
    for (let d = 0; d < 8; d++) {
      const p = node.parentElement;
      if (!p) break;
      const kids = [...p.children]
        .filter((c) => vis(c))
        .map((c) => short(c))
        .filter(Boolean);
      if (kids.length >= 3 && kids.some((k) => /名称/.test(k))) {
        header = kids;
        break;
      }
      node = p;
    }
  }

  // ④ 行内操作：取含「删除」「编辑」「YAML」等动作词的可见短文本
  const actionWords = /删除|编辑|YAML|日志|终端|访问|副本|重启|扩缩容|标签/;
  const rowActions = [
    ...new Set(
      leaves.filter((el) => actionWords.test(T(el))).map((el) => T(el)),
    ),
  ];

  // ⑤ 空态 / 分页 / 计数
  const empty = [...document.querySelectorAll('*')]
    .filter((el) => vis(el) && el.children.length === 0)
    .map((el) => T(el))
    .filter((t) => /没有|暂无|无数据|empty/i.test(t))
    .slice(0, 3);
  const pager = [...document.querySelectorAll('*')]
    .filter((el) => vis(el) && el.children.length === 0)
    .map((el) => T(el))
    .filter((t) => /共 ?\d+ 条|\d+ 条|页$/i.test(t))
    .slice(0, 3);

  return {
    url: location.pathname,
    title: document.title,
    labels,
    buttons,
    header,
    rowActions,
    empty,
    pager,
  };
});

if (SHOT)
  await page.screenshot({ path: SHOT, fullPage: false }).catch(() => {});
const out = { base: BASE, ...snap, consoleErrors: errors.slice(0, 6) };
if (OUT) writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
await browser.close();
