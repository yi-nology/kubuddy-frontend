#!/usr/bin/env node
/**
 * 资源全景图详情抽屉「复制」按钮 —— 复制文本 A/B 探针（两侧通用）。
 *
 * 内网 http 下页面没有 navigator.clipboard，所以用 addInitScript 注入假的
 * clipboard.writeText 把实参抓下来；同时记录 toast 文案与点击前后的开关状态。
 *
 * env：BASE / KB_PASS / EXE / CLUSTER / NS / SRC / RELCATS / TARGET / OUT
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const BASE = process.env.BASE;
const PASS = process.env.KB_PASS;
const EXE = process.env.EXE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'kuboard';
const SRC = process.env.SRC || 'pods,configmaps,services';
const RELCATS = process.env.RELCATS || 'owner,selector,reference';
const TARGET = process.env.TARGET || '';
const OUT = process.env.OUT || '/tmp/copy_ab.json';

const b = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
await ctx.addInitScript(() => {
  // 假 clipboard：记录每次 writeText 的实参
  const store = { calls: [] };
  Object.defineProperty(Navigator.prototype, 'clipboard', {
    configurable: true,
    get() {
      return {
        writeText(text) {
          store.calls.push(String(text));
          return Promise.resolve();
        },
        readText() {
          return Promise.resolve(store.calls.at(-1) || '');
        },
      };
    },
  });
  window.__copyStore = store;
});
const p = await ctx.newPage();
await p.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
const radio = p.locator('.el-radio', { hasText: '内建用户库' }).first();
if ((await radio.count()) > 0) {
  await radio.click({ force: true }).catch(() => {});
  await p.waitForTimeout(600);
}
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
    SRC +
    '&relCats=' +
    RELCATS,
  { waitUntil: 'domcontentloaded' },
);
await p.waitForTimeout(18000);

const pick = await p.evaluate((t) => {
  const isOurs = document.querySelectorAll('g.rm-node').length > 0;
  const els = isOurs
    ? [...document.querySelectorAll('g.rm-node')]
    : [...document.querySelectorAll('div.vue-flow__node-kubeObject')];
  const label = (e) =>
    (e.textContent || '') + ' ' + (e.querySelector('title')?.textContent || '');
  const idx = els.findIndex((e) => (t ? label(e).includes(t) : true));
  return {
    sel: isOurs ? 'g.rm-node' : 'div.vue-flow__node-kubeObject',
    idx,
    count: els.length,
  };
}, TARGET);

const node = p.locator(pick.sel).nth(Math.max(pick.idx, 0));
await node.scrollIntoViewIfNeeded().catch(() => {});
await node.click({ force: true }).catch(() => {});
await p.waitForTimeout(2500);

const out = {
  base: BASE,
  target: TARGET,
  pick,
  picked: null,
  copy: null,
  copyAfterToggles: null,
};
out.picked = await p.evaluate(() => {
  const h = document.querySelector('.drawer-header, .el-drawer__header');
  return h
    ? (h.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    : null;
});

await p
  .locator('.el-drawer .el-tabs__item', { hasText: 'YAML' })
  .first()
  .click({ timeout: 8000 })
  .catch(() => {});
await p.waitForTimeout(1500);

const clickCopy = async () => {
  await p.evaluate(() => {
    if (window.__copyStore) window.__copyStore.calls = [];
  });
  const btn = p.locator('.el-tab-pane button', { hasText: '复制' }).first();
  if ((await btn.count()) === 0) return { error: 'no copy button' };
  await btn.click({ force: true }).catch(() => {});
  await p.waitForTimeout(900);
  return await p.evaluate(() => ({
    calls: (window.__copyStore?.calls || []).map((s) => ({
      len: s.length,
      text: s,
    })),
    toasts: [...document.querySelectorAll('.el-message, .el-notification')]
      .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean),
  }));
};

out.copy = await clickCopy();

// 把两个隐藏开关都取消，再点一次复制：原版文本是否变化？
for (const label of ['ManagedFields', 'Status']) {
  const cb = p.locator('.el-tab-pane .el-checkbox', { hasText: label }).first();
  if ((await cb.count()) > 0) {
    await cb.click({ force: true }).catch(() => {});
    await p.waitForTimeout(700);
  }
}
out.copyAfterToggles = await clickCopy();

writeFileSync(OUT, JSON.stringify(out));
console.log(
  JSON.stringify(
    {
      picked: out.picked,
      copy: { len: out.copy?.calls?.[0]?.len, toasts: out.copy?.toasts },
      after: {
        len: out.copyAfterToggles?.calls?.[0]?.len,
        toasts: out.copyAfterToggles?.toasts,
      },
      sameText:
        out.copy?.calls?.[0]?.text === out.copyAfterToggles?.calls?.[0]?.text,
    },
    null,
    1,
  ),
);
await b.close();
