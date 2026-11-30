#!/usr/bin/env node
/**
 * Kuboard vben 版 —— 壳层专项自测（通知浮层 + 顶栏集群选择器 + 菜单图标）。
 *
 * 用法: node tools/kb_shell_check.mjs [--base http://127.0.0.1:19090]
 *
 * ⚠️ 本脚本**必须以退出码表态**（2026-11-29 修）：
 *   此前它只打印 JSON、恒退出 0 ⇒ verify_fe.sh 里这一步是「永远绿」的假绿门禁。
 *   现在任何断言失败都会 process.exit(1)，verify_fe.sh 才会真的红。
 *
 * 验收点:
 *  1. 登录后落到 /home/index
 *  2. 顶栏铃铛（lucide Bell 离线图标）渲染出 svg
 *  3. 点击铃铛弹出浮层，含「K8S事件 (N)」/「待办 (M)」两个页签
 *  4. 顶栏集群选择器渲染出
 *  5. 菜单图标：可见菜单项必须都渲染出**有尺寸**的 svg（防「图标空白」假绿）
 *  6. 控制台错误 / 失败请求清单（判据取证）
 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = arg('base', 'http://127.0.0.1:19090');

const consoleErrors = [];
const failedRequests = [];
const failures = [];
const assert = (cond, msg) => {
  if (!cond) {
    failures.push(msg);
  }
};

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300));
});
page.on('requestfailed', (req) => {
  failedRequests.push(
    `REQFAIL ${req.method()} ${req.url().slice(0, 160)} :: ${req.failure()?.errorText}`,
  );
});
page.on('response', (res) => {
  if (res.status() >= 400) {
    failedRequests.push(`HTTP ${res.status()} ${res.url().slice(0, 160)}`);
  }
});

const out = { base: BASE, checks: [] };

// 1) 登录
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill('Kuboard123');
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(2500);
const landed = page.url().replace(BASE, '');
out.checks.push({ step: 'login', url: landed });
assert(!landed.includes('/login'), `登录后仍停在登录页：${landed}`);

// 2) 铃铛图标
const bellSvg = await page.locator('.notice-trigger svg').count();
const badgeText = await page
  .locator('.notice-trigger .el-badge__content')
  .first()
  .innerText()
  .catch(() => '');
out.checks.push({ step: 'bell-icon', svgCount: bellSvg, badge: badgeText });
assert(bellSvg >= 1, '顶栏铃铛没有渲染出 svg');

// 3) 打开浮层
await page.locator('.notice-trigger').first().click();
await page.waitForTimeout(1200);
const popText = await page
  .locator('.el-popover')
  .last()
  .innerText()
  .catch(() => '');
out.checks.push({
  step: 'notice-popover',
  open: /K8S事件/.test(popText),
  hasTodosTab: /待办/.test(popText),
  sample: popText.replace(/\s+/g, ' ').slice(0, 200),
});
assert(/K8S事件/.test(popText), '铃铛浮层没有「K8S事件」页签');
assert(/待办/.test(popText), '铃铛浮层没有「待办」页签');
await page.screenshot({ path: '/tmp/kb_shell_notice.png' });
await page.keyboard.press('Escape');
await page.waitForTimeout(500);

// 4) 集群选择器
const pickerCount = await page.locator('.cluster-picker').count();
out.checks.push({ step: 'cluster-picker', count: pickerCount });
assert(pickerCount >= 1, '顶栏集群选择器没有渲染出来');

await page.screenshot({
  path: '/tmp/kb_shell_header.png',
  clip: { x: 0, y: 0, width: 1440, height: 120 },
});

// 5) 菜单图标：可见菜单项必须都有**有尺寸**的 svg
//    （图标注册面与打包面漂移的症状就是「图标空白」，路由探针发现不了）
const menuPages = ['/home/index', '/k8s/api/pods', '/cluster/clusters'];
const menuReport = [];
for (const route of menuPages) {
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.vben-menu-item')];
    const visible = items.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const noIcon = visible
      .filter((el) => {
        const s = el.querySelector('svg');
        if (!s) {
          return true;
        }
        const r = s.getBoundingClientRect();
        return r.width === 0 || r.height === 0;
      })
      .map((el) =>
        (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 16),
      );
    return {
      visible: visible.length,
      noIcon,
      svgIcons: document.querySelectorAll('svg.iconify--svg').length,
      lucideIcons: document.querySelectorAll('svg.iconify--lucide').length,
    };
  });
  menuReport.push({ route, ...info });
  assert(info.visible >= 1, `${route}：侧边栏没有可见菜单项`);
  assert(
    info.noIcon.length === 0,
    `${route}：${info.noIcon.length} 个可见菜单项没有图标（图标空白）⇒ ${info.noIcon.join(',')}`,
  );
  assert(
    info.svgIcons >= 1,
    `${route}：没有渲染出任何本地 svg 图标（iconify--svg）⇒ kb-*.svg 注册面可能被打包裁掉`,
  );
}
out.menuIcons = menuReport;

// 6) 未解析组件检测
//    ① 字面量 el-* 标签 = Element Plus 组件没全局注册；
//    ② 字面量 <lucide:xxx> / <mdi:xxx> 标签 = 把 iconify 字符串喂给了 <component :is>，
//       Vue 当成原生标签渲染 ⇒ 图标空白（ISSUE-072 ⑰ 实测：首页 5 个快捷入口全中）。
const unresolved = await page.evaluate(() => {
  const tags = {};
  document.querySelectorAll('*').forEach((el) => {
    const t = el.tagName.toLowerCase();
    const isEl = t.startsWith('el-');
    const isIconPrefix = t.includes(':');
    if (isEl || isIconPrefix) {
      tags[t] = (tags[t] || 0) + 1;
    }
  });
  return tags;
});
out.unresolved = unresolved;
out.unresolvedCount = Object.values(unresolved).reduce((a, b) => a + b, 0);
assert(
  out.unresolvedCount === 0,
  `页面上出现未解析组件（字面量 el-* / <xxx:yyy> 标签）：${JSON.stringify(unresolved)}`,
);

out.consoleErrors = consoleErrors.slice(0, 20);
out.failedRequests = failedRequests.slice(0, 20);
out.consoleErrorCount = consoleErrors.length;
out.failedRequestCount = failedRequests.length;
assert(
  out.consoleErrorCount === 0,
  `控制台有 ${out.consoleErrorCount} 条错误：${out.consoleErrors.join(' | ')}`,
);
assert(
  out.failedRequestCount === 0,
  `有 ${out.failedRequestCount} 个失败请求：${out.failedRequests.join(' | ')}`,
);

out.failures = failures;
console.log(JSON.stringify(out, null, 2));
await browser.close();

if (failures.length > 0) {
  console.error(`\nSHELL_CHECK_FAIL（${failures.length} 条）：`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('SHELL_CHECK_OK');
