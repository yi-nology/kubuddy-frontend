#!/usr/bin/env node
/**
 * 临时探针（用完即删）：按名字点同一个资源节点 → 采集抽屉全部页签。
 * TARGET= kube-root-ca.crt 之类的子串。
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const BASE = process.env.BASE;
const PASS = process.env.KB_PASS;
const EXE = process.env.EXE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'argocd,argus,default,kube-system,kuboard';
const TARGET = process.env.TARGET || 'kube-root-ca.crt';
const OUT = process.env.OUT || '/tmp/probe_same.json';

const b = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const p = await ctx.newPage();
await p.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
await p.locator('input[type=text], input:not([type])').first().fill('admin');
await p.locator('input[type=password]').first().fill(PASS);
await p.locator('button[type=submit], button:has-text("登录")').first().click();
await p.waitForTimeout(4000);
await p.goto(
  BASE +
    '/k8s/resource-map?clusterId=' +
    CLUSTER +
    '&namespaces=' +
    NS +
    '&sources=' +
    (process.env.SRC || 'pods,deployments,configmaps,secrets,services') +
    '&relCats=' +
    (process.env.RELCATS || 'owner,selector,reference'),
  { waitUntil: 'domcontentloaded' },
);
await p.waitForTimeout(18000);

const out = { base: BASE, target: TARGET };

// 节点：复刻 g.rm-node（含 <title>），原版 div.vue-flow__node-kubeObject
const idx = await p.evaluate((t) => {
  const gs = [...document.querySelectorAll('g.rm-node')];
  if (gs.length) {
    const i = gs.findIndex((g) =>
      (
        (g.querySelector('title')?.textContent || '') +
        ' ' +
        (g.textContent || '')
      ).includes(t),
    );
    return { sel: 'g.rm-node', i };
  }
  const vs = [...document.querySelectorAll('div.vue-flow__node-kubeObject')];
  const j = vs.findIndex((v) => (v.textContent || '').includes(t));
  return { sel: 'div.vue-flow__node-kubeObject', i: j };
}, TARGET);
out.node = idx;

if (idx.i >= 0) {
  await p.locator(idx.sel).nth(idx.i).click({ force: true });
  await p.waitForTimeout(2500);
}

out.header = await p.evaluate(() => {
  const h = document.querySelector('.drawer-header, .el-drawer__header');
  if (!h) return null;
  return {
    text: (h.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    buttons: [...h.querySelectorAll('button')]
      .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean),
    imgs: h.querySelectorAll('img').length,
  };
});
out.size = await p.evaluate(() => {
  const d = document.querySelector('.el-drawer.open, .el-drawer');
  const r = d ? d.getBoundingClientRect() : null;
  return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null;
});
out.tabs = await p.evaluate(() =>
  [...document.querySelectorAll('.el-drawer .el-tabs__item')]
    .filter((e) => e.getBoundingClientRect().width > 0)
    .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()),
);

out.panes = {};
for (let i = 0; i < out.tabs.length; i += 1) {
  await p
    .locator('.el-drawer .el-tabs__item')
    .nth(i)
    .click({ timeout: 8000 })
    .catch(() => {});
  await p.waitForTimeout(1300);
  const key = out.tabs[i].replace(/\s+/g, '_');
  out.panes[key] = await p.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const panel = [
      ...document.querySelectorAll('.el-drawer .el-tab-pane'),
    ].filter(vis)[0];
    if (!panel) return null;
    return {
      text: (panel.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 3500),
      labels: [...panel.querySelectorAll('.el-descriptions__label, th')]
        .filter(vis)
        .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 30),
      controls: [
        ...panel.querySelectorAll(
          'input, button, .el-checkbox, .el-switch, textarea',
        ),
      ]
        .filter(vis)
        .map((e) => {
          const label =
            (e.innerText || '').replace(/\s+/g, ' ').trim() ||
            e.getAttribute('placeholder') ||
            e.getAttribute('aria-label') ||
            '';
          return (
            e.tagName.toLowerCase() +
            ':' +
            label.slice(0, 40) +
            ':' +
            (e.getAttribute('aria-checked') ||
              (e.classList.contains('is-checked') ? 'true' : ''))
          );
        })
        .filter(Boolean)
        .slice(0, 25),
    };
  });
}

writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(
  JSON.stringify(
    {
      node: out.node,
      size: out.size,
      header: out.header,
      tabs: out.tabs,
      keys: Object.keys(out.panes),
    },
    null,
    1,
  ),
);
await b.close();
