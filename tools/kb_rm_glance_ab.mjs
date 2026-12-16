#!/usr/bin/env node
/**
 * 资源全景图「悬停速览」A/B 探针（两侧同口径）：
 * 悬停一个资源节点 450ms+ → 采集速览层文本、位置、是否出现。
 *
 * 用法:
 *   KB_PASS=xxx BASE=http://10.60.226.43:30895 CLUSTER=a2mrz71m66f4 \
 *     TARGET=kube-root-ca.crt OUT=/tmp/glance_orig.json \
 *     EXE=<chrome-headless-shell> node tools/kb_rm_glance_ab.mjs
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.BASE;
const PASS = process.env.KB_PASS;
const EXE = process.env.EXE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'argocd,argus,default,kube-system,kuboard';
const TARGET = process.env.TARGET || 'kube-root-ca.crt';
const OUT = process.env.OUT || '/tmp/glance_ab.json';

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
    '&sources=pods,deployments,configmaps,secrets,services&relCats=owner,selector,reference',
  { waitUntil: 'domcontentloaded' },
);
await page.waitForTimeout(18000);

const out = { base: BASE, target: TARGET };

const pick = await page.evaluate((t) => {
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
out.pick = pick;

if (pick.i >= 0) {
  const box = await page.locator(pick.sel).nth(pick.i).boundingBox();
  out.box = box;
  if (box) {
    // 悬停到节点中心并保持
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(250);
    out.after250 = await page.evaluate(() => {
      const els = [
        ...document.querySelectorAll('[class*="glance"], [class*="Glance"]'),
      ];
      return els.map((e) =>
        (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      );
    });
    await page.waitForTimeout(900);
    out.after1150 = await page.evaluate(() => {
      const els = [
        ...document.querySelectorAll('[class*="glance"], [class*="Glance"]'),
      ];
      return els.map((e) => {
        const r = e.getBoundingClientRect();
        return {
          cls: String(e.className).slice(0, 60),
          text: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300),
          box: {
            x: Math.round(r.x),
            y: Math.round(r.y),
            w: Math.round(r.width),
            h: Math.round(r.height),
          },
        };
      });
    });
    // 鼠标移开 → 应该消失
    await page.mouse.move(5, 500);
    await page.waitForTimeout(600);
    out.afterLeave = await page.evaluate(() =>
      [...document.querySelectorAll('[class*="glance"], [class*="Glance"]')]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) =>
          (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100),
        ),
    );
  }
}

writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1).slice(0, 2500));
await browser.close();
