#!/usr/bin/env node
/**
 * ISSUE-164 探针：量「适应屏幕」用到的量 —— 画布视口尺寸、当前缩放/平移、
 * 以及世界坐标里节点与分组框的实际极值包围盒。两侧同口径。
 *
 * 用法：
 *   BASE=… CLUSTER=… KB_PASS=… EXE=… OUT=/tmp/fit_orig.json node tools/kb_rm_fit_ab.mjs
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.BASE;
const PASS = process.env.KB_PASS;
const EXE = process.env.EXE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'argocd,argus,default,kube-system,kuboard';
const OUT = process.env.OUT || '/tmp/fit_ab.json';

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
// 复刻端登录页默认可能选中 OIDC，要先切回「内建用户库」才出现用户名/口令框。
const daoRadio = page.locator('.el-radio', { hasText: '内建用户库' }).first();
if ((await daoRadio.count()) > 0) {
  await daoRadio.click({ force: true }).catch(() => {});
  await page.waitForTimeout(600);
}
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
await page.waitForTimeout(20000);

const out = await page.evaluate(() => {
  const res = {};

  // ---------- 视口 + 变换 ----------
  const pane = document.querySelector('.vue-flow__transformationpane');
  if (pane) {
    const m =
      /matrix\(([-\d.]+),\s*[-\d.]+,\s*[-\d.]+,\s*([-\d.]+),\s*([-\d.]+),\s*([-\d.]+)\)/.exec(
        getComputedStyle(pane).transform,
      );
    res.kind = 'vue-flow';
    res.scale = m ? Number(m[1]) : null;
    res.tx = m ? Number(m[3]) : null;
    res.ty = m ? Number(m[4]) : null;
    const holder = pane.parentElement; // .vue-flow__viewport 或 .vue-flow
    res.viewport = holder
      ? { w: holder.clientWidth, h: holder.clientHeight }
      : null;
    res.paneRect = (() => {
      const r = pane.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    })();
  } else {
    const svg = document.querySelector('svg.rm-svg');
    const g = svg?.querySelector(':scope > g');
    const t = g?.getAttribute('transform') || '';
    const mm =
      /translate\(([-\d.]+)[ ,]+([-\d.]+)\)\s*scale\(([-\d.]+)\)/.exec(t) || [];
    res.kind = 'svg';
    res.scale = Number(mm[3]);
    res.tx = Number(mm[1]);
    res.ty = Number(mm[2]);
    const r = svg?.getBoundingClientRect();
    res.viewport = r
      ? { w: Math.round(r.width), h: Math.round(r.height) }
      : null;
    res.svgRect = r
      ? { w: Math.round(r.width), h: Math.round(r.height) }
      : null;
  }

  // ---------- 世界坐标：节点与分组框极值 ----------
  let nMinX = Infinity;
  let nMinY = Infinity;
  let nMaxX = -Infinity;
  let nMaxY = -Infinity;
  const addN = (x, y, w, h) => {
    nMinX = Math.min(nMinX, x);
    nMinY = Math.min(nMinY, y);
    nMaxX = Math.max(nMaxX, x + w);
    nMaxY = Math.max(nMaxY, y + h);
  };
  let gMinX = Infinity;
  let gMinY = Infinity;
  let gMaxX = -Infinity;
  let gMaxY = -Infinity;
  const addG = (x, y, w, h) => {
    gMinX = Math.min(gMinX, x);
    gMinY = Math.min(gMinY, y);
    gMaxX = Math.max(gMaxX, x + w);
    gMaxY = Math.max(gMaxY, y + h);
  };

  if (res.kind === 'vue-flow') {
    // 节点：style.transform translate(xpx, ypx)，尺寸 offsetWidth/Height
    for (const el of document.querySelectorAll('.vue-flow__node')) {
      const st = el.style.transform || '';
      const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(st);
      if (!m) continue;
      const x = Number(m[1]);
      const y = Number(m[2]);
      // vue-flow 节点默认以中心定位？ 实际上 .vue-flow__node 用 translate(x,y) 左上角
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (
        el.classList.contains('vue-flow__node-group') ||
        el.className.includes('node-group')
      ) {
        addG(x, y, w, h);
      } else {
        addN(x, y, w, h);
      }
    }
  } else {
    for (const g of document.querySelectorAll('.rm-group-box')) {
      const r = g.querySelector('rect.group-bg, rect') || g;
      const x = Number(r.getAttribute('x'));
      const y = Number(r.getAttribute('y'));
      const w = Number(r.getAttribute('width'));
      const h = Number(r.getAttribute('height'));
      if ([x, y, w, h].every(Number.isFinite)) addG(x, y, w, h);
    }
    for (const el of document.querySelectorAll('g.rm-node rect.node-box')) {
      addN(
        Number(el.getAttribute('x')),
        Number(el.getAttribute('y')),
        Number(el.getAttribute('width')),
        Number(el.getAttribute('height')),
      );
    }
  }
  res.nodes = Number.isFinite(nMinX)
    ? {
        x: nMinX,
        y: nMinY,
        w: nMaxX - nMinX,
        h: nMaxY - nMinY,
        n: document.querySelectorAll('.rm-node, .vue-flow__node-kubeObject')
          .length,
      }
    : null;
  res.groups = Number.isFinite(gMinX)
    ? { x: gMinX, y: gMinY, w: gMaxX - gMinX, h: gMaxY - gMinY }
    : null;

  // ---------- 由变换反推 fit 用的内容尺寸 ----------
  // 居中 ⇒ tx = (vw - contentW*scale)/2
  if (res.viewport && Number.isFinite(res.scale)) {
    res.impliedContent = {
      w: (res.viewport.w - 2 * res.tx) / res.scale,
      h: (res.viewport.h - 2 * res.ty) / res.scale,
    };
  }
  return res;
});

writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
await browser.close();
