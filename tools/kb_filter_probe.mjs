#!/usr/bin/env node
/**
 * KuBuddy —— 列表页筛选区形态探针（原版 ↔ 复刻）。
 *
 * 为什么需要它：点击对拍只能看到「按钮标签有没有」，看不出**默认展开态**与
 * **筛选项集合**（原版高级筛选展开/收起时，标签集合会变，且折叠态多一个「添加筛选」入口）。
 * 这里直接 dump：表单标签集合、可见按钮、是否出现「添加筛选 / 批量打标签」。
 *
 * 用法：
 *   KB_PASS=xxx node tools/kb_filter_probe.mjs --base http://…:30895 --path /k8s/api/nodes
 */
import { existsSync, readdirSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

/** 浏览器解析：--exe > 系统 Chrome > playwright 缓存里最新的 chromium-XXXX。 */
function resolveExe() {
  const cands = [
    arg('exe', ''),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    chromium.executablePath(),
  ];
  try {
    const cache = process.env.HOME + '/Library/Caches/ms-playwright';
    for (const d of readdirSync(cache)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort()
      .reverse()) {
      cands.push(
        cache +
          '/' +
          d +
          '/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      );
    }
  } catch {}
  return cands.find((c) => c && existsSync(c)) || undefined;
}

const BASE = (arg('base', 'http://10.60.226.43:30893') || '').replace(
  /\/$/,
  '',
);
const PASS = arg('pass', process.env.KB_PASS || '');
const PATH = arg('path', '/k8s/api/nodes');
const USER = arg('user', 'admin');
const SETTLE = Number(arg('settle', '6000'));

const browser = await chromium.launch({
  headless: true,
  ...(resolveExe() ? { executablePath: resolveExe() } : {}),
});
const page = await browser.newPage({
  viewport: { width: 1600, height: 900 },
  locale: 'zh-CN',
});

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page.evaluate(() => {
  try {
    localStorage.clear();
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(1200);
await page.goto(BASE + PATH, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(SETTLE);

// `--toggle`：先点一次高级筛选开关，再取样（用于判定「展开 ↔ ?」的对侧文案）。
if (process.argv.includes('--toggle')) {
  const toggle = page.locator('.search-isOpen').first();
  if (await toggle.count()) {
    const before = (await toggle.innerText()).replace(/\s+/g, ' ').trim();
    await toggle.click().catch(() => {});
    await page.waitForTimeout(1200);
    const after = await page
      .locator('.search-isOpen')
      .first()
      .innerText()
      .then((t) => t.replace(/\s+/g, ' ').trim())
      .catch(() => '');
    console.log(JSON.stringify({ toggleBefore: before, toggleAfter: after }));
  } else {
    console.log(JSON.stringify({ toggleBefore: '(无开关)', toggleAfter: '' }));
  }
}

// `--add-filter`：点「添加筛选」，把弹出的选项集合 dump 出来（原版 chip 式筛选的字段清单）。
if (process.argv.includes('--add-filter')) {
  const btn = page.getByRole('button', { name: '添加筛选' }).first();
  if (await btn.count()) {
    await btn.click().catch(() => {});
    await page.waitForTimeout(900);
    const menu = await page.evaluate(() => {
      const visible = [
        ...document.querySelectorAll(
          '.el-dropdown-menu, .el-select-dropdown, .el-popover, .el-popper',
        ),
      ]
        .filter((el) => el.getBoundingClientRect().height > 2)
        .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      return [...new Set(visible)].slice(0, 6);
    });
    console.log(JSON.stringify({ addFilterMenu: menu }));
  } else {
    console.log(JSON.stringify({ addFilterMenu: '(无「添加筛选」按钮)' }));
  }
}

// `--circles`：逐个点圆形图标按钮，报「弹出面板标题 / 是否可见」（原版 ProTable toolButton）。
if (process.argv.includes('--circles')) {
  const total = await page.locator('.el-button.is-circle').count();
  const actions = [];
  for (let i = 0; i < total; i += 1) {
    await page
      .locator('.el-button.is-circle')
      .nth(i)
      .click()
      .catch(() => {});
    await page.waitForTimeout(1000);
    const panel = await page.evaluate(() => {
      const title = document.querySelector(
        '.el-drawer__title, .el-dialog__title, .el-drawer__header',
      );
      const box = document.querySelector('.el-drawer, .el-dialog');
      return {
        title: (title?.textContent || '').replace(/\s+/g, ' ').trim(),
        visible: Boolean(box && box.getBoundingClientRect().height > 40),
      };
    });
    actions.push({ index: i, ...panel });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(600);
  }
  console.log(JSON.stringify({ circleActions: actions }));
}

// `--text`：dump 正文里含指定关键词的片段（用于验证「资源占用条」这类无按钮的块）。
if (process.argv.includes('--text')) {
  const keys = (arg('keys', '') || '').split(',').filter(Boolean);
  const hits = await page.evaluate((words) => {
    const text = (document.body.innerText || '').replace(/\s+/g, ' ');
    return words.map((w) => {
      const i = text.indexOf(w);
      return i < 0
        ? { found: false, word: w }
        : {
            found: true,
            word: w,
            around: text.slice(Math.max(0, i - 20), i + 60),
          };
    });
  }, keys);
  console.log(JSON.stringify({ textHits: hits }));
}

const info = await page.evaluate(() => {
  const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
  const labels = [...document.querySelectorAll('.el-form-item__label')]
    .map((e) => (e.textContent || '').trim())
    .filter(Boolean);
  const buttons = [
    ...new Set(
      [...document.querySelectorAll('button')]
        .filter((e) => e.getBoundingClientRect().width > 2)
        .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    ),
  ];
  const links = [
    ...new Set(
      [...document.querySelectorAll('.search-isOpen')].map((e) =>
        (e.innerText || '').replace(/\s+/g, ' ').trim(),
      ),
    ),
  ];
  return {
    labels,
    buttons: buttons.slice(0, 40),
    advancedToggle: links,
    hasAddFilter: text.includes('添加筛选'),
    hasBatchLabel: text.includes('批量打标签'),
    hasExportCsv: text.includes('导出 CSV'),
  };
});
console.log(JSON.stringify({ base: BASE, path: PATH, ...info }, null, 1));
await browser.close();
