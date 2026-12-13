#!/usr/bin/env node
/** 采两侧范围卡结构：分段控件 / 树节点层级 / 默认勾选态。 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side');
const USER = arg('user');
const PASS = arg('pass');
const CLUSTER = arg('cluster-id', '');
const P = arg('path', '/k8s/api/pods');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(1500);
await page.evaluate(() =>
  document
    .querySelectorAll('.el-notification, .el-message')
    .forEach((e) => e.remove()),
);

await page.goto(BASE + P + '?clusterId=' + CLUSTER, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(5000);
await page
  .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(1500);

const d = await page.evaluate(() => {
  // 范围卡：找含「多范围/单范围」或 scope 的容器
  const scopeBar = document.querySelector(
    '[class*=scope-bar], [class*=scopeBar], [class*=kb-scope]',
  );
  // 树通常在 scope-bar 的父容器里（或兄弟节点）
  const scopePanel = scopeBar ? scopeBar.parentElement : null;
  // 分段控件
  const modes = Array.from(document.querySelectorAll('[class*=mode]'))
    .map((m) => ({
      t: (m.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 30),
      cls: (m.className || '').toString().slice(0, 70),
      active:
        m.classList.contains('is-active') ||
        m.classList.contains('active') ||
        m.getAttribute('aria-selected') === 'true',
      visible: !!(m.offsetWidth || m.offsetHeight),
    }))
    .filter((m) => m.visible && m.t);
  // 树节点（树容器里的每一项）
  const treeRoot =
    (scopePanel &&
      (scopePanel.querySelector('ul, [role=tree], [class*=tree]') || null)) ||
    document.querySelector(
      '[class*=tree] ul, [class*=el-tree], [class*=vxe-tree], [class*=scope] ul, [class*=scope-bar] ~ * ul',
    );
  const nodes = [];
  if (treeRoot) {
    treeRoot
      .querySelectorAll('li, .el-tree-node, [role=treeitem], [class*=node]')
      .forEach((n) => {
        const t = (n.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        const depth = n.getAttribute('aria-level') || n.dataset.level || '';
        if (t && t.length < 40)
          nodes.push({
            t,
            depth,
            cls: (n.className || '').toString().slice(0, 50),
          });
      });
  }
  // 勾选态
  const checks = Array.from(
    document.querySelectorAll(
      '[class*=scope] input[type=checkbox], [class*=tree] input[type=checkbox]',
    ),
  ).map((c) => ({
    checked: c.checked,
    label: (c.closest('label,li,[class*=node]')?.innerText || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 30),
  }));
  // 请求参数
  return {
    scopeBarHtml: scopeBar ? scopeBar.outerHTML.slice(0, 2500) : null,
    scopePanelHtml: scopePanel ? scopePanel.outerHTML.slice(0, 8000) : null,
    scopePanelCls: scopePanel
      ? (scopePanel.className || '').toString().slice(0, 120)
      : null,
    siblings: scopeBar
      ? Array.from(scopeBar.parentElement.children).map((s) => ({
          cls: (s.className || '').toString().slice(0, 70),
          testid: s.getAttribute('data-testid') || '',
          text: (s.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 100),
          visible: !!(s.offsetWidth || s.offsetHeight),
        }))
      : [],
    modes: modes.slice(0, 8),
    nodes: nodes.slice(0, 25),
    checks: checks.slice(0, 25),
    checkCount: checks.length,
    checkedCount: checks.filter((c) => c.checked).length,
  };
});
console.log('== ' + SIDE + ' modes:', JSON.stringify(d.modes));
console.log('== checks:', d.checkCount, 'total,', d.checkedCount, 'checked');
console.log('== nodes:', JSON.stringify(d.nodes.slice(0, 15), null, 0));
console.log('== scopePanelCls:', d.scopePanelCls);
console.log('== siblings:', JSON.stringify(d.siblings, null, 1).slice(0, 2500));
console.log('== scopePanelHtml (first 3000):');
console.log((d.scopePanelHtml || 'NONE').slice(0, 3000));
writeFileSync('/tmp/scope-' + SIDE + '.json', JSON.stringify(d, null, 1));
await browser.close();
