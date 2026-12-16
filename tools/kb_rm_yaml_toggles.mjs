#!/usr/bin/env node
/**
 * 资源全景图抽屉 YAML 页：两个隐藏开关 × 四种组合，两侧同口径测编辑器全文。
 * 只采「顶层键序 + 文本长度 + 是否含 managedFields / status」。
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const BASE = process.env.BASE;
const OUT = process.env.OUT || '/tmp/toggles.json';
const b = await chromium.launch({
  headless: true,
  executablePath: process.env.EXE,
});
const ctx = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const p = await ctx.newPage();
await p.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
const radio = p.locator('.el-radio', { hasText: '内建用户库' }).last();
if ((await radio.count()) > 0) {
  await radio.click({ force: true }).catch(() => {});
  await p.waitForTimeout(600);
}
await p.locator('input[type=text], input:not([type])').first().fill('admin');
await p.locator('input[type=password]').first().fill(process.env.KB_PASS);
await p.locator('button[type=submit], button:has-text("登录")').first().click();
await p.waitForTimeout(4000);
await p.goto(
  BASE +
    '/k8s/resource-map?clusterId=' +
    process.env.CLUSTER +
    '&namespaces=kuboard&sources=pods,configmaps,services&relCats=owner,selector,reference',
  { waitUntil: 'domcontentloaded' },
);
await p.waitForTimeout(18000);

// 选 Pod kb-image-import（按标题匹配，找不到就取第一个）
const pickInfo = await p.evaluate(() => {
  const isOurs = document.querySelectorAll('g.rm-node').length > 0;
  const els = [
    ...document.querySelectorAll(
      isOurs ? 'g.rm-node' : 'div.vue-flow__node-kubeObject',
    ),
  ];
  const txt = (e) => (e.textContent || '').replace(/\s+/g, ' ');
  let i = els.findIndex((e) => txt(e).includes('kb-image-import'));
  return {
    sel: isOurs ? 'g.rm-node' : 'div.vue-flow__node-kubeObject',
    idx: i,
    name: i >= 0 ? txt(els[i]).slice(0, 80) : txt(els[0]).slice(0, 80),
  };
});
await p
  .locator(pickInfo.sel)
  .nth(Math.max(pickInfo.idx, 0))
  .click({ force: true });
await p.waitForTimeout(2600);
await p
  .locator('.el-drawer .el-tabs__item', { hasText: 'YAML' })
  .first()
  .click({ timeout: 8000 })
  .catch(() => {});
await p.waitForTimeout(1500);

/** 读编辑器全文（CM5 直读行；CM6 滚屏抓行并按文档 y 去重）。 */
const readFull = () =>
  p.evaluate(async () => {
    const cm5 = document.querySelector('.el-tab-pane .CodeMirror, .CodeMirror');
    if (cm5) {
      return {
        kind: 'cm5',
        text: [...cm5.querySelectorAll('.CodeMirror-line')]
          .map((l) => l.textContent || '')
          .join('\n'),
      };
    }
    const cm6 = document.querySelector('.el-tab-pane .cm-editor, .cm-editor');
    if (!cm6) return null;
    const sc = cm6.querySelector('.cm-scroller');
    if (!sc) return null;
    const lines = new Map();
    const grab = () => {
      for (const l of sc.querySelectorAll('.cm-line')) {
        const r = l.getBoundingClientRect();
        lines.set(Math.round(r.top + sc.scrollTop), l.textContent || '');
      }
    };
    grab();
    const step = Math.max(60, Math.floor(sc.clientHeight * 0.6));
    for (let y = 0; y <= sc.scrollHeight; y += step) {
      sc.scrollTop = y;
      await new Promise((r) => requestAnimationFrame(r));
      grab();
    }
    sc.scrollTop = 0;
    await new Promise((r) => requestAnimationFrame(r));
    return {
      kind: 'cm6',
      text: [...lines.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, t]) => t)
        .join('\n'),
    };
  });

const summarize = (text) => {
  const lines = text.split('\n');
  const top = lines
    .filter((l) => l && !l.startsWith(' '))
    .map((l) => l.split(':')[0]);
  return {
    len: text.length,
    lines: lines.length,
    topKeys: top,
    hasManagedFields: text.includes('managedFields'),
    hasStatus: /^status:/m.test(text),
  };
};

const stateOf = () =>
  p.evaluate(() =>
    [...document.querySelectorAll('.el-tab-pane .el-checkbox')].map((e) => ({
      label: (e.innerText || '').replace(/\s+/g, ' ').trim(),
      checked: e.classList.contains('is-checked'),
    })),
  );

const combos = {};
combos.initial = {
  checks: await stateOf(),
  ...summarize((await readFull()).text),
};

// 依次点两个复选框（每次点完取全文 + 状态）
const labels = ['ManagedFields', 'Status'];
for (const want of [
  ['off', 'on'],
  ['off', 'off'],
  ['on', 'off'],
  ['on', 'on'],
]) {
  for (let i = 0; i < labels.length; i += 1) {
    const cur = (await stateOf())[i].checked;
    const target = want[i] === 'on';
    if (cur !== target) {
      await p
        .locator('.el-tab-pane .el-checkbox', { hasText: labels[i] })
        .first()
        .click({ force: true });
      await p.waitForTimeout(1100);
    }
  }
  const full = await readFull();
  combos[`managed:${want[0]},status:${want[1]}`] = {
    checks: await stateOf(),
    ...summarize(full.text),
    text: full.text,
  };
}

writeFileSync(
  OUT,
  JSON.stringify({ base: BASE, pick: pickInfo, combos }, null, 1),
);
console.log(JSON.stringify({ base: BASE, pick: pickInfo, combos }, null, 1));
await b.close();
