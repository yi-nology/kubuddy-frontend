#!/usr/bin/env node
/**
 * ISSUE-163 探针 v2：逐个点开详情抽屉，抓「YAML」页签文本。
 * 与前版的差别：每抓一个对象后**真的关掉抽屉**，并先把画布上可见的节点名列出来。
 *
 * 用法:
 *   BASE=… CLUSTER=… KB_PASS=… EXE=… SRC=… OUT=… node tools/kb_rm_yaml_order.mjs
 *   （TARGETS 留空 ⇒ 自动取画布上前 N 个可见节点）
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

const BASE = process.env.BASE;
const PASS = process.env.KB_PASS;
const EXE = process.env.EXE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'argocd,argus,default,kube-system,kuboard';
const SRC =
  process.env.SRC || 'pods,deployments,replicasets,configmaps,services,nodes';
const LIMIT = Number(process.env.LIMIT || 6);
const OUT = process.env.OUT || '/tmp/yaml_order.json';

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
  permissions: ['clipboard-read', 'clipboard-write'],
});
const page = await ctx.newPage();

await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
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
  `${BASE}/k8s/resource-map?clusterId=${CLUSTER}&namespaces=${NS}&sources=${SRC}&relCats=owner,selector,reference`,
  { waitUntil: 'domcontentloaded' },
);
await page.waitForTimeout(18000);

/** 画布上可见节点（两侧两种 DOM）。 */
async function listNodes() {
  return await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    };
    const out = [];
    for (const g of document.querySelectorAll('g.rm-node')) {
      if (!vis(g)) continue;
      const t = (g.querySelector('title')?.textContent || '').trim();
      if (t) out.push({ name: t, sel: 'g.rm-node' });
    }
    for (const el of document.querySelectorAll(
      'div.vue-flow__node-kubeObject',
    )) {
      if (!vis(el)) continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const nm = t.split(' ')[0] || '';
      if (nm) out.push({ name: nm, sel: 'div.vue-flow__node-kubeObject' });
    }
    return out;
  });
}

const nodes = await listNodes();
const targets = nodes.slice(0, LIMIT).map((n) => n.name);

const out = {
  base: BASE,
  nodeCount: nodes.length,
  sampleNames: nodes.slice(0, 25).map((n) => n.name),
  targets: {},
};

/** 读 YAML 页签的 CodeMirror 文本（原版 CM5 / 复刻 CM6）。 */
async function readYaml() {
  return await page.evaluate(() => {
    const cm5 = document.querySelector('.el-tab-pane .CodeMirror, .CodeMirror');
    if (cm5) {
      return [...cm5.querySelectorAll('.CodeMirror-line')]
        .map((l) => l.textContent || '')
        .join('\n');
    }
    const cm6 = document.querySelector('.el-tab-pane .cm-editor, .cm-editor');
    if (cm6) {
      // ⚠️ CM6 只渲染可视行（Pod 的 YAML 有近百行，最少时只读到 36 行）。
      //    优先拿编辑器的完整文档：contentDOM.cmView.view.state.doc。
      const content = cm6.querySelector('.cm-content');
      const view = content?.cmView?.view;
      const doc = view?.state?.doc;
      if (doc && typeof doc.toString === 'function') return doc.toString();
      return [...cm6.querySelectorAll('.cm-line')]
        .map((l) => l.textContent || '')
        .join('\n');
    }
    return null;
  });
}

/**
 * 读 YAML 页签的**完整**文本。
 * 原版 30895 是 CodeMirror 5（.CodeMirror-line，渲染全部行）；
 * 复刻 30893 是 CodeMirror 6 —— **只渲染可视行**（Pod 的近百行只给 36 行），
 * 所以要滚动 .cm-scroller 逐屏抓，再按行在文档中的相对位置排序拼回全文。
 */
async function readYamlFull() {
  const isCm6 = await page.evaluate(
    () =>
      !!document.querySelector('.el-tab-pane .cm-editor, .cm-editor') &&
      !document.querySelector('.el-tab-pane .CodeMirror, .CodeMirror'),
  );
  if (!isCm6) return await readYaml();
  return await page.evaluate(async () => {
    const scroller = document.querySelector(
      '.el-tab-pane .cm-scroller, .cm-scroller',
    );
    if (!scroller) return null;
    const lines = new Map();
    const grab = () => {
      const base = scroller.getBoundingClientRect().top;
      for (const line of scroller.querySelectorAll('.cm-line')) {
        const rel = Math.round(
          line.getBoundingClientRect().top - base + scroller.scrollTop,
        );
        lines.set(rel, line.textContent || '');
      }
    };
    const tick = () =>
      new Promise((r) => {
        requestAnimationFrame(() => {
          setTimeout(r, 60);
        });
      });
    scroller.scrollTop = 0;
    await tick();
    grab();
    const step = Math.max(120, Math.floor(scroller.clientHeight * 0.6));
    for (let y = step; y <= scroller.scrollHeight; y += step) {
      scroller.scrollTop = y;
      await tick();
      grab();
    }
    scroller.scrollTop = 0;
    await tick();
    return [...lines.entries()]
      .toSorted((a, b) => a[0] - b[0])
      .map(([, t]) => t)
      .join('\n');
  });
}

async function closeDrawer() {
  // ⚠️ 不能用 `.el-drawer__header button`：那个 .first() 会先匹配到「查看详情」，
  //    结果跳到详情页、抽屉还停在原对象上（点第二个对象时看不出变化）。
  const btn = page.locator('.el-drawer__close-btn').first();
  if ((await btn.count()) > 0) await btn.click({ force: true }).catch(() => {});
  await page.waitForTimeout(600);
  if (
    await page
      .locator('.el-drawer')
      .first()
      .isVisible()
      .catch(() => false)
  ) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(600);
  }
  await page.waitForTimeout(500);
}

for (const target of targets) {
  const pid = await page.evaluate((t) => {
    const gs = [...document.querySelectorAll('g.rm-node')];
    for (let i = 0; i < gs.length; i += 1) {
      if ((gs[i].querySelector('title')?.textContent || '').trim() === t)
        return { i, sel: 'g.rm-node' };
    }
    const vs = [...document.querySelectorAll('div.vue-flow__node-kubeObject')];
    for (let i = 0; i < vs.length; i += 1) {
      if ((vs[i].textContent || '').replace(/\s+/g, ' ').trim().startsWith(t)) {
        return { i, sel: 'div.vue-flow__node-kubeObject' };
      }
    }
    return null;
  }, target);
  if (!pid) {
    out.targets[target] = { error: 'not-found' };
    continue;
  }
  const box = await page.locator(pid.sel).nth(pid.i).boundingBox();
  if (!box) {
    out.targets[target] = { error: 'no-box' };
    continue;
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(1800);
  const yamlTab = page.locator('.el-tabs__item', { hasText: 'YAML' }).first();
  await yamlTab.click({ force: true }).catch(() => {});
  await page.waitForTimeout(1300);
  const text = await readYamlFull();
  // ⚠️ CM6 只渲染可视行，长 YAML 会被截断。点「复制」拿完整文本
  //    （两侧的复制按钮文案相同，都是 YAML 页签工具栏的第一个按钮）。
  let full = null;
  const copyBtn = page
    .locator('.el-tab-pane button', { hasText: '复制' })
    .first();
  if ((await copyBtn.count()) > 0) {
    await copyBtn.click({ force: true }).catch(() => {});
    await page.waitForTimeout(700);
    full = await page
      .evaluate(() => navigator.clipboard.readText())
      .catch(() => null);
  }
  const head = await page.evaluate(() =>
    (document.querySelector('.el-drawer__header')?.innerText || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120),
  );
  out.targets[target] = { full, head, yaml: text };
  await closeDrawer();
}

writeFileSync(OUT, JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out.targets)) {
  const first = v.yaml
    ? v.yaml
        .split('\n')
        .filter((l) => l && !l.startsWith(' '))
        .slice(0, 8)
    : null;
  console.log(k, '|', v.head || v.error, '|', JSON.stringify(first));
}
await browser.close();
