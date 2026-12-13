#!/usr/bin/env node
/** 核验复刻侧非白名单资源导出对话框：列数 + 确认后 CSV 内容。 */
import { chromium } from 'playwright';
import { readFileSync, existsSync, rmSync } from 'node:fs';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id');
const P = arg('path', '/k8s/api/namespaces');
const DL = '/tmp/kb-dl-' + SIDE;
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
  acceptDownloads: true,
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
for (let i = 0; i < 6; i++) {
  const ok = await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (ok) break;
  await page.waitForTimeout(2000);
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
}
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2000);

await page.goto(BASE + P + '?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(5000);
for (let i = 0; i < 20; i++) {
  const ready = await page.evaluate(
    () =>
      document.querySelectorAll('.el-table__header th, .vxe-header--column')
        .length > 0 ||
      !!document.querySelector('.el-empty__description, .el-table__empty-text'),
  );
  if (ready) break;
  await page.waitForTimeout(1000);
}

// 导出按钮态
const btn = await page.evaluate(() => {
  const b =
    document.querySelector('[data-testid="kb-list-export-csv"]') ||
    Array.from(document.querySelectorAll('button, .el-button')).find((x) =>
      /导出\s*CSV/.test((x.innerText || '').trim()),
    );
  if (!b) return { found: false };
  return {
    found: true,
    disabled: b.disabled || b.classList.contains('is-disabled'),
    testid: b.getAttribute('data-testid') || '',
    hasIcon: !!b.querySelector('svg'),
    text: (b.innerText || '').trim(),
  };
});
console.log(SIDE, 'export button:', JSON.stringify(btn));

// 点开对话框
await page.evaluate(() => {
  const b =
    document.querySelector('[data-testid="kb-list-export-csv"]') ||
    Array.from(document.querySelectorAll('button, .el-button')).find((x) =>
      /导出\s*CSV/.test((x.innerText || '').trim()),
    );
  if (b && !b.disabled) b.click();
});
await page.waitForTimeout(2500);
const dlg = await page.evaluate(() => {
  // 用标题「导出 CSV」定位容器（vben 的 el-dialog 可能 teleport 到 body 下）
  let d = null;
  // 找「导出 CSV」文本节点，取其最近可见祖先（对话框容器）
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const t = (node.textContent || '').trim();
    if (t.startsWith('导出 CSV')) {
      let el = node.parentElement;
      // 向上找包含「导出范围」的祖先（对话框主体）
      while (el && el !== document.body) {
        if (/导出范围/.test(el.innerText || '') && el.children.length < 30) {
          d = el;
          break;
        }
        el = el.parentElement;
      }
      if (d) break;
    }
    node = walker.nextNode();
  }
  if (!d) {
    const pops = Array.from(
      document.querySelectorAll(
        '.el-overlay, .el-dialog, .el-drawer, [class*=dialog]',
      ),
    )
      .filter((e) => e.offsetWidth || e.offsetHeight)
      .map((e) => ({
        cls: (e.className || '').toString().slice(0, 50),
        t: (e.innerText || '').trim().replace(/\s+/g, '|').slice(0, 250),
      }));
    return { none: true, pops: pops.slice(0, 5) };
  }
  const title = (d.innerText || '').trim().split('\n')[0];
  const cols = Array.from(d.querySelectorAll('.el-checkbox'))
    .map((c) => (c.innerText || '').trim())
    .filter(Boolean);
  const radios = Array.from(d.querySelectorAll('.el-radio'))
    .map((c) => (c.innerText || '').trim())
    .filter(Boolean);
  const btns = Array.from(d.querySelectorAll('button'))
    .map((b) => (b.innerText || '').trim())
    .filter(Boolean);
  return {
    title,
    cols,
    radios,
    btns,
    text: (d.innerText || '').trim().replace(/\n+/g, ' | ').slice(0, 600),
  };
});
console.log(SIDE, 'dialog:', JSON.stringify(dlg));

// 点确认 → 抓下载
if (dlg) {
  try {
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      page.evaluate(() => {
        const d = document.querySelector('.el-dialog, .el-drawer');
        const b = Array.from(d.querySelectorAll('button')).find((x) =>
          /确认/.test((x.innerText || '').trim()),
        );
        if (b) b.click();
      }),
    ]);
    const path = DL + '-' + dl.suggestedFilename();
    await dl.saveAs(path);
    const buf = readFileSync(path);
    console.log(
      SIDE,
      'downloaded:',
      dl.suggestedFilename(),
      'bytes=',
      buf.length,
    );
    console.log(
      SIDE,
      'head:',
      JSON.stringify(buf.toString('utf8').slice(0, 300)),
    );
  } catch (e) {
    console.log(SIDE, 'download failed:', String(e).slice(0, 120));
  }
}
await browser.close();
