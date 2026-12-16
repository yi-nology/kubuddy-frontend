#!/usr/bin/env node
/**
 * 资源全景图「分组框清单」A/B 探针（两侧同口径，不带条数上限）：
 * 枚举画布上的分组框 → { 名称, 计数, 副标题 }，可按视图级别切换。
 *
 * 用法:
 *   VIEW=实例 BASE=http://10.60.226.43:30895 CLUSTER=a2mrz71m66f4 \
 *     OUT=/tmp/groups_orig.json KB_PASS=xxx EXE=<headless shell> \
 *     node tools/kb_rm_groups_ab.mjs
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.BASE;
const PASS = process.env.KB_PASS;
const EXE = process.env.EXE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'argocd,argus,default,kube-system,kuboard';
const OUT = process.env.OUT || '/tmp/groups_ab.json';

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=text], input:not([type])').first().fill('admin');
await page.locator('input[type=password]').first().fill(PASS);
await page
  .locator('button[type=submit], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(4000);
await page.goto(
  BASE +
    '/k8s/resource-map?clusterId=' +
    CLUSTER +
    '&namespaces=' +
    NS +
    '&sources=pods,deployments,replicasets,configmaps,services&relCats=owner,selector,reference',
  { waitUntil: 'domcontentloaded' },
);
await page.waitForTimeout(18000);

/** 复刻：SVG .rm-group-box；原版：.vue-flow__node-group 里的文本。 */
async function snapGroups() {
  return await page.evaluate(() => {
    const out = [];
    // 复刻
    for (const box of [...document.querySelectorAll('.rm-group-box')]) {
      const labelEl = box.querySelector('.group-label');
      const badgeEl = box.querySelector('.group-badge text');
      const subEl = box.querySelector('.group-subtitle');
      if (!labelEl) continue;
      out.push({
        kind: 'rm',
        label: (labelEl.textContent || '').trim(),
        count: (badgeEl?.textContent || '').trim(),
        subtitle: (subEl?.textContent || '').trim(),
      });
    }
    if (out.length) return out;
    // 原版
    for (const g of [...document.querySelectorAll('.vue-flow__node-group')]) {
      const t = (g.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      out.push({ kind: 'vf', text: t.slice(0, 160) });
    }
    return out;
  });
}

const out = { base: BASE };

out.namespace = await snapGroups();

// 切到「实例」视图
const selects = page.locator('.el-select');
const n = await selects.count();
let viewIdx = -1;
for (let i = 0; i < n; i += 1) {
  const box = await selects.nth(i).boundingBox();
  if (!box || box.width <= 0) continue;
  await selects
    .nth(i)
    .click({ force: true })
    .catch(() => {});
  await page.waitForTimeout(700);
  const opts = await page.evaluate(() =>
    [...document.querySelectorAll('.el-select-dropdown, .el-popper')]
      .filter((e) => e.getBoundingClientRect().height > 0)
      .flatMap((p) =>
        [...p.querySelectorAll('.el-select-dropdown__item, li')].map((e) =>
          (e.innerText || '').replace(/\s+/g, ' ').trim(),
        ),
      ),
  );
  if (
    opts.some((x) => /实例|Instance/.test(x)) &&
    opts.some((x) => /节点|Node/.test(x))
  ) {
    viewIdx = i;
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(250);
  if (viewIdx >= 0) break;
}
out.viewIdx = viewIdx;

if (viewIdx >= 0) {
  await selects
    .nth(viewIdx)
    .click({ force: true })
    .catch(() => {});
  await page.waitForTimeout(700);
  await page
    .locator('.el-select-dropdown__item:visible', { hasText: /实例|Instance/ })
    .first()
    .click({ force: true })
    .catch(() => {});
  await page.waitForTimeout(9000);
  out.instance = await snapGroups();

  await selects
    .nth(viewIdx)
    .click({ force: true })
    .catch(() => {});
  await page.waitForTimeout(700);
  await page
    .locator('.el-select-dropdown__item:visible', { hasText: /节点|Node/ })
    .first()
    .click({ force: true })
    .catch(() => {});
  await page.waitForTimeout(9000);
  out.node = await snapGroups();
}

writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(
  JSON.stringify(
    {
      base: BASE,
      ns: out.namespace.length,
      instance: (out.instance || []).length,
      node: (out.node || []).length,
    },
    null,
    1,
  ),
);
await browser.close();
