#!/usr/bin/env node
/**
 * KuBuddy —— 资源全景图「抽屉 / 节点右键」定点探针（原版侧专用）。
 *
 * 为什么单独一个：原版的 Toolbar 会把命名空间**自动全选**（深链里的 namespaces 被覆盖回全量），
 * 在 41 命名空间的大图里节点多在视口外 ⇒ 入库的 kb_rm_probe.mjs 抓不到抽屉。
 * 本脚本用**小命名空间子集**把图压到 23 节点，点视口内节点即可稳定取到抽屉与右键菜单。
 *
 * 用法:
 *   KB_PASS=xxx node tools/kb_rm_drawer.mjs --base http://10.60.226.43:30895 \
 *     --cluster a2mrz71m66f4 --namespaces argocd,argus,default,kube-system,kuboard \
 *     --out /tmp/rm_orig_drawer.json --exe <headless shell>
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = (arg('base', 'http://10.60.226.43:30895') || '').replace(
  /\/$/,
  '',
);
const CLUSTER = arg('cluster', '');
const NAMESPACES = arg('namespaces', '');
const SOURCES = arg(
  'sources',
  'pods,deployments,statefulsets,daemonsets,replicasets,persistentvolumeclaims,services,ingresses,configmaps,secrets',
);
const REL = arg(
  'relcats',
  'owner,selector,reference,rbac,gateway,storage,config',
);
const OUT = arg('out', '');
const EXE = arg('exe', '');
const PASS = process.env.KB_PASS || '';
const SETTLE = Number(arg('settle', '20000'));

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
await page.waitForTimeout(900);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator(
    'button[type="submit"], button:has-text("登录"), button:has-text("Login")',
  )
  .first()
  .click();
await page.waitForTimeout(2500);

const target =
  BASE +
  '/k8s/resource-map?clusterId=' +
  CLUSTER +
  '&namespaces=' +
  NAMESPACES +
  '&sources=' +
  SOURCES +
  '&relCats=' +
  REL;
await page.goto(target, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(SETTLE);

const out = { url: page.url(), nodes: 0, drawer: {}, menus: {} };
out.nodes = await page.locator('div.vue-flow__node').count();

const menuOf = async (kind) => {
  const loc = page
    .locator('div.vue-flow__node')
    .filter({ hasText: kind })
    .first();
  if ((await loc.count()) === 0) return [];
  const b = await loc.boundingBox();
  if (!b) return [];
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, {
    button: 'right',
  });
  await page.waitForTimeout(900);
  const items = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const menus = [
      ...document.querySelectorAll(
        '[role="menu"], .el-dropdown-menu, [class*="context-menu"], [class*="node-menu"], .el-popper',
      ),
    ].filter(
      (el) =>
        vis(el) && !/el-menu|el-sub-menu/i.test(String(el.className || '')),
    );
    if (!menus.length) return [];
    const m = menus[menus.length - 1];
    return [
      ...m.querySelectorAll('li, [role="menuitem"], button, [class*="item"]'),
    ]
      .filter(vis)
      .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  });
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(400);
  return [...new Set(items)];
};

for (const kind of [
  'ConfigMap',
  'Secret',
  'Pod',
  'Deployment',
  'StatefulSet',
  'Service',
]) {
  const items = await menuOf(kind);
  if (items.length) out.menus[kind] = items;
}

// 点视口内节点 → 抽屉
const nodes = page.locator('div.vue-flow__node');
const total = await nodes.count();
let picked = -1;
for (let i = 0; i < Math.min(total, 80); i += 1) {
  const b = await nodes.nth(i).boundingBox();
  if (b && b.x > 4 && b.y > 4 && b.x + b.width < 1596 && b.y + b.height < 996) {
    picked = i;
    break;
  }
}
if (picked >= 0) await nodes.nth(picked).click({ force: true, timeout: 8000 });
await page.waitForTimeout(1800);
out.drawer = await page.evaluate(() => {
  const t = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
  const tail = t.slice(-1600);
  return {
    tabs: ['元数据', '状态', 'YAML'].filter((n) => tail.includes(n)),
    related: (tail.match(/相关\s*\(\d+\)/) || [''])[0],
    actions: [
      '查看详情',
      '编辑',
      '复制 YAML',
      '重启',
      '伸缩',
      '查看日志',
      '进入终端',
      'Debug Container',
    ].filter((a) => tail.includes(a)),
    rows: [
      '名称',
      '类型',
      '命名空间',
      'UID',
      '集群',
      '创建时间',
      '标签',
      '注解',
      'Annotations',
    ].filter((r) => tail.includes(r)),
    tail: tail.slice(-400),
  };
});

if (OUT) {
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.error('已写出 ' + OUT);
}
console.log(
  JSON.stringify(
    {
      nodes: out.nodes,
      drawerTabs: out.drawer.tabs,
      actions: out.drawer.actions,
      menus: out.menus,
    },
    null,
    1,
  ),
);
await browser.close();
