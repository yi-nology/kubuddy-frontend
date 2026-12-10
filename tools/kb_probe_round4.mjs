// 第四轮复验探针：节点页工具条/筛选表单 + HPA 悬浮提示 + SA 计数配色。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:8080');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 90000 });
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 20000 });
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(1500);
const out = {};

// ① 节点页
await page
  .goto(BASE + '/k8s/api/nodes', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(40000);
out.nodes = await page.evaluate(() => {
  const form = document.querySelector('.kb-search-form');
  const labels = form
    ? [...form.querySelectorAll('.el-form-item__label')]
        .map((l) => (l.innerText || '').trim())
        .filter(Boolean)
    : [];
  const buttons = [...document.querySelectorAll('button, .el-button')]
    .map((b) => (b.innerText || '').trim())
    .filter(Boolean);
  return {
    formLabels: labels,
    hasBatchLabel: buttons.includes('批量打标签'),
    hasAddFilter: buttons.includes('添加筛选'),
    toolbar: buttons.slice(0, 10),
  };
});

// ② HPA 悬浮提示
await page
  .goto(BASE + '/k8s/autoscaling/horizontalpodautoscalers', {
    waitUntil: 'domcontentloaded',
  })
  .catch(() => {});
await page.waitForTimeout(40000);
out.hpa = await page.evaluate(async () => {
  const tag = [...document.querySelectorAll('main .el-tag')].find((t) =>
    /正常|已达副本上限|已缩到下限|状态待确认|异常|未知/.test(t.innerText || ''),
  );
  if (!tag) return { found: false };
  tag.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
  tag.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 1200));
  const tip = document.querySelector('.hpa-status-tooltip');
  return {
    found: true,
    tagText: (tag.innerText || '').trim(),
    tip: tip
      ? (tip.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200)
      : '',
  };
});

// ③ ServiceAccount 计数配色
await page
  .goto(BASE + '/k8s/api/serviceaccounts', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(40000);
out.sa = await page.evaluate(() => {
  const row = document.querySelector('.vxe-body--row');
  const cells = row
    ? [...row.querySelectorAll('td')].map((td) => ({
        t: (td.innerText || '').trim(),
        cls: [...td.querySelectorAll('span')].map((s) => s.className).join(' '),
      }))
    : [];
  return cells;
});

console.log(JSON.stringify(out, null, 1));
await browser.close();
