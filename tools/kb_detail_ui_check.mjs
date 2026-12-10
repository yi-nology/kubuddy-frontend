#!/usr/bin/env node
/**
 * KuBuddy —— 详情页新增能力活体自检（部署后跑）。
 *
 * 覆盖本轮复刻的四处「原版能力」：
 *   ① 头部副本数步进器（`2 / 2 ▲▼`）        —— data-testid=replica-stepper
 *   ② 「更多 6」数量徽标                       —— data-testid=more-count
 *   ③ 列表页高级筛选开关文案（无可折叠项时=展开）
 *   ④ YAML 保存前的「对比 YAML」确认框
 *
 * 用法：
 *   KB_PASS=xxx node tools/kb_detail_ui_check.mjs --base http://10.60.226.43:30893 \
 *     --deploy /k8s/<cid>/apps/v1/namespaces/<ns>/deployments/<name>
 */
import { existsSync, readdirSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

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
const USER = arg('user', 'admin');
const DEPLOY = arg('deploy', '');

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
await page.waitForTimeout(1500);

const out = { base: BASE };

// ① ② 详情页头部：步进器 + 更多徽标
if (DEPLOY) {
  await page.goto(BASE + DEPLOY, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const stepper = page.locator('[data-testid="replica-stepper"]');
  out.stepperPresent = (await stepper.count()) > 0;
  out.stepperText = out.stepperPresent
    ? (await stepper.first().innerText()).replace(/\s+/g, ' ').trim()
    : '';
  out.moreBadge = (
    await page
      .locator('[data-testid="more-count"]')
      .first()
      .innerText()
      .catch(() => '')
  ).trim();

  // ④ YAML 保存前对比确认
  const yamlBtn = page
    .getByRole('button', { name: 'YAML', exact: true })
    .first();
  if (await yamlBtn.count()) {
    await yamlBtn.click().catch(() => {});
    await page.waitForTimeout(2500);
    const editor = page.locator('.yaml-editor .cm-content').first();
    if (await editor.count()) {
      await editor.click();
      await page.keyboard.type(' '); // 产生一处改动
      await page
        .getByRole('button', { name: '保存', exact: true })
        .first()
        .click()
        .catch(() => {});
      await page.waitForTimeout(1200);
      out.diffDialog = await page
        .locator('[data-testid="yaml-diff-summary"]')
        .first()
        .innerText()
        .then((t) => t.replace(/\s+/g, ' ').trim())
        .catch(() => '');
      await page
        .getByRole('button', { name: '取消', exact: true })
        .last()
        .click()
        .catch(() => {});
      await page.waitForTimeout(600);
      await page
        .getByRole('button', { name: '取消', exact: true })
        .last()
        .click()
        .catch(() => {});
    } else {
      out.diffDialog = '(YAML 编辑器未打开)';
    }
  } else {
    out.diffDialog = '(无 YAML 按钮)';
  }
}

// ③ 列表页：节点页高级筛选开关文案 + 批量打标签入口
await page.goto(BASE + '/k8s/api/nodes', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);
out.nodesAdvancedToggle = (
  await page
    .locator('.search-isOpen')
    .first()
    .innerText()
    .catch(() => '')
)
  .replace(/\s+/g, ' ')
  .trim();
out.batchLabelPresent =
  (await page.locator('[data-testid="btn-batch-label"]').count()) > 0;

console.log(JSON.stringify(out, null, 1));
await browser.close();
