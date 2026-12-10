#!/usr/bin/env node
/**
 * KuBuddy —— 详情页「副本数步进器」真实点击自检。
 *
 * 只验「按钮存在/文案」是不够的：步进器走 `PATCH .../scale`，请求形状错了（例如
 * request(url, config) 签名用错）页面照样渲染，点下去才炸。这个脚本真点：
 *   ▲ → 期望副本 +1 → 读步进器文案与 toast → ▼ 还原 → 再读一次。
 *
 * 用法：
 *   KB_PASS=xxx node tools/kb_replica_scale_check.mjs --base http://… \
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
const DEPLOY = arg('deploy', '');
if (!DEPLOY) {
  console.error('缺少 --deploy（要自检的 Deployment 详情路径）');
  process.exit(2);
}

const browser = await chromium.launch({
  headless: true,
  ...(resolveExe() ? { executablePath: resolveExe() } : {}),
});
const page = await browser.newPage({
  viewport: { width: 1600, height: 900 },
  locale: 'zh-CN',
});
const text = (sel) =>
  page
    .locator(sel)
    .first()
    .innerText()
    .then((t) => (t || '').replace(/\s+/g, ' ').trim())
    .catch(() => '');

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
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(1200);

await page.goto(BASE + DEPLOY, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);

const out = { base: BASE, deploy: DEPLOY };
out.before = await text('[data-testid="replica-stepper"]');
if (!out.before) {
  out.result = '未找到步进器';
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
  process.exit(0);
}

/** 点一次 ▲，读 toast + 文案。 */
await page.locator('[data-testid="replica-step-up"]').first().click();
await page.waitForTimeout(3500);
out.afterUp = await text('[data-testid="replica-stepper"]');
out.upToast = await text('.el-message');

/** 还原：点一次 ▼。 */
await page.locator('[data-testid="replica-step-down"]').first().click();
await page.waitForTimeout(3500);
out.afterDown = await text('[data-testid="replica-stepper"]');
out.downToast = await text('.el-message');

out.result =
  out.afterUp !== out.before && out.afterDown === out.before
    ? 'PASS（增减都生效并已还原）'
    : 'CHECK（文案未按预期变化）';
console.log(JSON.stringify(out, null, 1));
await browser.close();
