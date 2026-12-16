#!/usr/bin/env node
/**
 * 资源全景图详情抽屉 —— 未覆盖项的 A/B 探针（两侧通用）。
 *
 * 采集：
 *   · 头部与页签（与 kb_rm_drawer_ab.mjs 相同口径）；
 *   · YAML 工具栏控件：两个复选框、跟随主题开关、主题下拉、复制按钮；
 *   · 勾掉「隐藏 ManagedFields」/「隐藏 Status」后 YAML 文本是否变化；
 *   · 换一个编辑器主题后编辑器根节点 class 是否变化；
 *   · 「复制」按钮：点完有没有提示、剪贴板有没有内容；
 *   · 「相关」页签的实际文本（需要挑一个真有 owner/selector 关联的对象）。
 *
 * env：BASE / KB_PASS / EXE / CLUSTER / NS / SRC / RELCATS / TARGET / OUT /
 *      VW / VH（视口，默认 1600×1000）/ DARK=1（切深色主题）
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const BASE = process.env.BASE;
const PASS = process.env.KB_PASS;
const EXE = process.env.EXE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'default,kuboard';
const SRC = process.env.SRC || 'pods,deployments,services,configmaps';
const RELCATS = process.env.RELCATS || 'owner,selector,reference';
const TARGET = process.env.TARGET || '';
const OUT = process.env.OUT || '/tmp/drawer2.json';
const VW = Number(process.env.VW || 1600);
const VH = Number(process.env.VH || 1000);

const b = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await b.newContext({
  viewport: { width: VW, height: VH },
  locale: 'zh-CN',
  permissions: ['clipboard-read', 'clipboard-write'],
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

const out = { base: BASE, viewport: { w: VW, h: VH }, target: TARGET };

// 找节点：有 TARGET 就按名字找，否则取画布上第一个 Pod/Service/ConfigMap 之外、名字最长的那个。
const pick = await p.evaluate((t) => {
  const isOurs = document.querySelectorAll('g.rm-node').length > 0;
  const els = isOurs
    ? [...document.querySelectorAll('g.rm-node')]
    : [...document.querySelectorAll('div.vue-flow__node-kubeObject')];
  const label = (e) =>
    isOurs
      ? (e.querySelector('title')?.textContent || '') +
        ' ' +
        (e.textContent || '')
      : e.textContent || '';
  const idx = els.findIndex((e) => (t ? label(e).includes(t) : true));
  return {
    sel: isOurs ? 'g.rm-node' : 'div.vue-flow__node-kubeObject',
    idx,
    count: els.length,
  };
}, TARGET);
out.pick = pick;

const node = p.locator(pick.sel).nth(Math.max(pick.idx, 0));
await node.scrollIntoViewIfNeeded().catch(() => {});
await node.click({ force: true }).catch(() => {});
await p.waitForTimeout(2500);

out.header = await p.evaluate(() => {
  const h = document.querySelector('.drawer-header, .el-drawer__header');
  if (!h) return null;
  return {
    text: (h.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    buttons: [...h.querySelectorAll('button')]
      .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean),
  };
});
out.tabs = await p.evaluate(() =>
  [...document.querySelectorAll('.el-drawer .el-tabs__item')]
    .filter((e) => e.getBoundingClientRect().width > 0)
    .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()),
);

// 打开 YAML 页签
await p
  .locator('.el-drawer .el-tabs__item', { hasText: 'YAML' })
  .first()
  .click({ timeout: 8000 })
  .catch(() => {});
await p.waitForTimeout(1500);

const readEditor = () =>
  p.evaluate(() => {
    const cm5 = document.querySelector('.el-tab-pane .CodeMirror, .CodeMirror');
    if (cm5) {
      return {
        kind: 'cm5',
        cls: cm5.className,
        theme: cm5.className,
        lines: cm5.querySelectorAll('.CodeMirror-line').length,
        text: [...cm5.querySelectorAll('.CodeMirror-line')]
          .map((l) => l.textContent || '')
          .join('\n'),
      };
    }
    const cm6 = document.querySelector('.el-tab-pane .cm-editor, .cm-editor');
    if (cm6) {
      return {
        kind: 'cm6',
        cls: cm6.className,
        theme: cm6.className,
        lines: cm6.querySelectorAll('.cm-line').length,
        text: [...cm6.querySelectorAll('.cm-line')]
          .map((l) => l.textContent || '')
          .join('\n'),
      };
    }
    return null;
  });

out.yamlToolbar = await p.evaluate(() => {
  const panel = [...document.querySelectorAll('.el-drawer .el-tab-pane')].find(
    (e) => e.getBoundingClientRect().width > 0,
  );
  if (!panel) return null;
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  return {
    buttons: [...panel.querySelectorAll('button')]
      .filter(vis)
      .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean),
    checkboxes: [...panel.querySelectorAll('.el-checkbox')]
      .filter(vis)
      .map((e) => ({
        text: (e.innerText || '').replace(/\s+/g, ' ').trim(),
        checked: e.classList.contains('is-checked'),
      })),
    switches: [...panel.querySelectorAll('.el-switch')]
      .filter(vis)
      .map((e) => e.classList.contains('is-checked')),
    selects: [...panel.querySelectorAll('.el-select')].filter(vis).map((e) => ({
      text: (e.innerText || '').replace(/\s+/g, ' ').trim(),
      disabled: !!e.querySelector('.is-disabled, [disabled]'),
    })),
    labels: [...panel.querySelectorAll('.theme-label, .yaml-hide-fields')]
      .filter(vis)
      .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()),
  };
});

{
  const ed = await readEditor();
  out.editorDefault = ed
    ? {
        kind: ed.kind,
        cls: ed.cls,
        lines: ed.lines,
        len: (ed.text || '').length,
        head: (ed.text || '').split('\n').slice(0, 6),
      }
    : null;
  out.yamlPanelText = await p.evaluate(() => {
    const panel = [
      ...document.querySelectorAll('.el-drawer .el-tab-pane'),
    ].find((e) => e.getBoundingClientRect().width > 0);
    return panel
      ? (panel.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 700)
      : null;
  });
}

// 勾掉「隐藏 ManagedFields」→ 看文本是否变化（Pod 一般有 managedFields）。
out.hideManaged = { before: null, after: null };
{
  const cb = p
    .locator('.el-tab-pane .el-checkbox', { hasText: 'ManagedFields' })
    .first();
  if ((await cb.count()) > 0) {
    const before = (await readEditor())?.text || '';
    await cb.click({ force: true }).catch(() => {});
    await p.waitForTimeout(1200);
    const after = (await readEditor())?.text || '';
    out.hideManaged = {
      before: before.length,
      after: after.length,
      changed: before !== after,
      hasManagedFieldsBefore: before.includes('managedFields'),
      hasManagedFieldsAfter: after.includes('managedFields'),
    };
    await cb.click({ force: true }).catch(() => {});
    await p.waitForTimeout(700);
  }
}

// 勾掉「隐藏 Status」→ 看文本是否变化。
out.hideStatus = { before: null, after: null };
{
  const cb = p
    .locator('.el-tab-pane .el-checkbox', { hasText: 'Status' })
    .first();
  if ((await cb.count()) > 0) {
    const before = (await readEditor())?.text || '';
    await cb.click({ force: true }).catch(() => {});
    await p.waitForTimeout(1200);
    const after = (await readEditor())?.text || '';
    out.hideStatus = {
      before: before.length,
      after: after.length,
      changed: before !== after,
      hasStatusBefore: /^status:/m.test(before),
      hasStatusAfter: /^status:/m.test(after),
    };
    await cb.click({ force: true }).catch(() => {});
    await p.waitForTimeout(700);
  }
}

// 主题下拉：选项列表 + 换一个主题后 class 是否变化。
{
  const sel = p.locator('.el-tab-pane .el-select').first();
  if ((await sel.count()) > 0) {
    const ed = await readEditor();
    // 默认「跟随界面主题」开着 ⇒ 下拉是禁用的。先关掉这个开关再展开。
    const sw = p.locator('.el-tab-pane .el-switch').first();
    if ((await sw.count()) > 0) {
      await sw.click({ force: true }).catch(() => {});
      await p.waitForTimeout(600);
    }
    await sel.click({ force: true }).catch(() => {});
    await p.waitForTimeout(800);
    const opts = await p.evaluate(() =>
      [...document.querySelectorAll('.el-select-dropdown__item')]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()),
    );
    out.themes = { options: opts, editorClassBefore: ed?.cls || null };
    const alt = opts.find((o) => /nord|neo|yonce|palenight|paraiso/.test(o));
    if (alt) {
      const pickOpt = p
        .locator('.el-select-dropdown__item')
        .filter({ hasText: alt })
        .first();
      await pickOpt.click({ force: true }).catch(() => {});
      await p.waitForTimeout(1200);
      const ed2 = await readEditor();
      out.themes.picked = alt;
      out.themes.editorClassAfter = ed2?.cls || null;
      out.themes.changed = (ed?.cls || '') !== (ed2?.cls || '');
    }
  }
}

// 复制按钮：点完看提示 + 剪贴板。
{
  const btn = p.locator('.el-tab-pane button', { hasText: '复制' }).first();
  if ((await btn.count()) > 0) {
    await btn.click({ force: true }).catch(() => {});
    await p.waitForTimeout(700);
    const toast = await p.evaluate(() =>
      [...document.querySelectorAll('.el-message, .el-notification')]
        .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    );
    const clip = await p
      .evaluate(() => navigator.clipboard.readText())
      .catch(() => null);
    out.copy = { toast, clipLen: clip ? clip.length : null };
  }
}

// 相关页签
{
  const tab = p
    .locator('.el-drawer .el-tabs__item', { hasText: '相关' })
    .first();
  if ((await tab.count()) > 0) {
    await tab.click({ force: true }).catch(() => {});
    await p.waitForTimeout(1400);
    out.related = await p.evaluate(() => {
      const panel = [
        ...document.querySelectorAll('.el-drawer .el-tab-pane'),
      ].find((e) => e.getBoundingClientRect().width > 0);
      if (!panel) return null;
      return {
        text: (panel.innerText || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 2500),
        cards: panel.querySelectorAll('.related-resources > *').length,
      };
    });
    out.relatedTabLabel = (await tab.innerText()).trim();
  }
}

writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1).slice(0, 3000));
await b.close();
