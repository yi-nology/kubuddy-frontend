// 第五轮复验探针：节点页是否只剩原版那三条占用条（汇总面板应已消失）。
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
await page
  .goto(BASE + '/k8s/api/nodes', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.waitForTimeout(45000);
const out = await page.evaluate(() => {
  const body = document.body.innerText || '';
  const bars = [...document.querySelectorAll('.node-capacity-progress')].map(
    (el) => (el.innerText || '').replace(/\s+/g, ' ').trim(),
  );
  const form = document.querySelector('.kb-search-form');
  return {
    capacityBars: bars,
    hasSummaryPanel: !!document.querySelector('.node-summary'),
    hasStrip: !!document.querySelector('.node-capacity-strip'),
    text: {
      allocatableCpu: body.includes('可分配 CPU'),
      allocatableMemory: body.includes('可分配内存'),
      cpuRequest: body.includes('CPU 请求'),
      memRequest: body.includes('内存请求'),
      scheduledPods: body.includes('已调度 Pods'),
      nodePool: body.includes('节点池：'),
    },
    formLabels: form
      ? [...form.querySelectorAll('.el-form-item__label')]
          .map((l) => (l.innerText || '').trim())
          .filter(Boolean)
      : [],
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
