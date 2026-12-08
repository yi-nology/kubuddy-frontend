import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const c = {};
for (const l of readFileSync(
  '/Users/zhangyi/kuboard/.credentials/kubuddy-admin-k3s43',
  'utf8',
).split('\n')) {
  if (l.startsWith('#') || !l.includes('=')) continue;
  const [k, ...r] = l.split('=');
  c[k.trim()] = r.join('=').trim();
}
const BASE = 'http://10.60.226.43:30893';
const TARGET =
  '/k8s/resource-map?clusterId=a1nexfdjki68&namespaces=argocd,argus,bianque,deepflow,ingress-nginx,kube-system,default';
const results = [];
const known = [];
const checkKnown = (name, ok, detail) => {
  known.push({ name, ok, detail });
  console.log((ok ? 'KNOWN  ' : 'FAIL  ') + name + '  — ' + detail);
};
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(
    (ok ? 'PASS  ' : 'FAIL  ') +
      name +
      (detail === undefined ? '' : '  — ' + detail),
  );
};

const b = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
await p
  .locator(
    '[data-testid=username-input] input, input[data-testid=username-input]',
  )
  .first()
  .fill(c.KUBUDDY_ADMIN_USER);
await p
  .locator(
    '[data-testid=password-input] input, input[data-testid=password-input]',
  )
  .first()
  .fill(c.KUBUDDY_ADMIN_PASSWORD);
await p.locator('[data-testid=login-btn]').click();
await p
  .waitForURL((u) => !u.pathname.includes('login'), { timeout: 30000 })
  .catch(() => {});
await p
  .goto(BASE + TARGET, { waitUntil: 'networkidle', timeout: 60000 })
  .catch(() => {});
await p.waitForTimeout(8000);

const snap = () =>
  p.evaluate(() => {
    const svg = document.querySelector('svg.rm-svg');
    const g = svg?.querySelector('g');
    const tree = document.querySelector('.rm-tree-pane');
    const canvas = document.querySelector('.rm-canvas-pane');
    const mini = document.querySelector('.rm-minimap');
    const rects = [...document.querySelectorAll('.rm-node rect')];
    const names = [...document.querySelectorAll('.rm-node .node-name')];
    const ns = [...document.querySelectorAll('.rm-node .node-ns')];
    const hints = [...document.querySelectorAll('.rm-omitted')].map((e) =>
      e.innerText.replace(/\s+/g, ' ').slice(0, 40),
    );
    const box = (el) =>
      el ? Math.round(el.getBoundingClientRect().width) : -1;
    return {
      transform: g?.getAttribute('transform'),
      zoomText: document.querySelector('.zoom-value')?.textContent,
      hint: hints[0] ?? '',
      treeW: box(tree),
      canvasW: box(canvas),
      miniVisible: !!mini,
      nodeW: rects[0]?.getAttribute('width'),
      nodeH: rects[0]?.getAttribute('height'),
      nameFs: names[0] ? getComputedStyle(names[0]).fontSize : null,
      nsFs: ns[0] ? getComputedStyle(ns[0]).fontSize : null,
      nodeCount: rects.length,
      mode: localStorage.getItem('kuboard-resource-map-viewport-mode'),
      miniKey: localStorage.getItem('kuboard-resource-map-minimap'),
      firstNodeX: rects[0]?.getAttribute('x'),
      firstNodeY: rects[0]?.getAttribute('y'),
    };
  });

let s = await snap();
console.log('初始:', JSON.stringify(s));
// 断言 1：首屏视口（内容大 ⇒ 100% + 提示）
check(
  '1a 首屏按 100% 显示（fit<0.35 回退）',
  s.zoomText === '100%' && /scale\(1\)/.test(s.transform || ''),
  s.transform + ' / ' + s.zoomText,
);
check('1b 有「内容较多」提示', s.hint.includes('内容较多'), s.hint);
// 断言 2：小地图
const mini = p.locator('svg.rm-minimap');
check('2a 小地图可见', (await mini.count()) > 0);
const mb = await mini.boundingBox();
const miniBefore = await p.evaluate(() => {
  const r = document.querySelector('.minimap-viewport');
  return r ? r.getAttribute('x') + ',' + r.getAttribute('y') : null;
});
for (const frac of [0.75, 0.9]) {
  await p.mouse.move(mb.x + mb.width * frac, mb.y + mb.height * frac);
  await p.mouse.down();
  await p.mouse.move(
    mb.x + mb.width * (frac + 0.05),
    mb.y + mb.height * (frac + 0.05),
    { steps: 5 },
  );
  await p.mouse.up();
  await p.waitForTimeout(700);
}
const s2 = await snap();
const miniAfter = await p.evaluate(() => {
  const r = document.querySelector('.minimap-viewport');
  return r ? r.getAttribute('x') + ',' + r.getAttribute('y') : null;
});
check(
  '2b 点小地图后视口移动',
  s2.transform !== s.transform || miniBefore !== miniAfter,
  (s.transform || '') +
    ' → ' +
    (s2.transform || '') +
    ' | mini ' +
    miniBefore +
    '→' +
    miniAfter,
);
// 断言 3：树收起
const before = s2.canvasW;
await p.locator('.tree-toggle').click();
await p.waitForTimeout(600);
const s3 = await snap();
check(
  '3 树收起后画布变宽',
  s3.treeW <= 48 && s3.canvasW > before + 200,
  'tree ' + s3.treeW + 'px, canvas ' + before + '→' + s3.canvasW,
);
await p.screenshot({
  path: '/Users/zhangyi/kuboard/work/rm-p0p1-collapsed.png',
});
await p.locator('.tree-toggle').click();
await p.waitForTimeout(400);
// 断言 4：节点密度
check(
  '4a 节点 220×80',
  s3.nodeW === '220' && s3.nodeH === '80',
  s3.nodeW + '×' + s3.nodeH,
);
check(
  '4b 字号 13 / 11',
  s3.nameFs === '13px' && s3.nsFs === '11px',
  s3.nameFs + ' / ' + s3.nsFs,
);
// 断言 5：宽高比跟随容器（改宽后重排）
const pos1 = s3.firstNodeX + ',' + s3.firstNodeY;
await p.setViewportSize({ width: 1920, height: 1000 });
await p.waitForTimeout(3500);
const s5 = await snap();
check(
  '5 容器变宽触发重排（节点坐标变化）',
  pos1 !== s5.firstNodeX + ',' + s5.firstNodeY,
  pos1 + ' → ' + s5.firstNodeX + ',' + s5.firstNodeY,
);
// 断言 1c：100% 记忆
await p
  .locator('button:has-text("100%")')
  .click()
  .catch(() => {});
await p.waitForTimeout(500);
const modeAfter = await p.evaluate(() =>
  localStorage.getItem('kuboard-resource-map-viewport-mode'),
);
await p.reload({ waitUntil: 'domcontentloaded' });
// 等画布真正出节点 + 自动适配落地（zoom 初始值是 0.8，读太早会误判）
await p
  .waitForFunction(
    () => document.querySelectorAll('.rm-node').length > 0,
    null,
    { timeout: 40000 },
  )
  .catch(() => {});
await p.waitForTimeout(3000);
const s6 = await snap();
check(
  '1c 100% 模式被记忆（刷新后仍 100%）',
  modeAfter === '100%' && s6.zoomText === '100%',
  'mode=' + modeAfter + ' zoom=' + s6.zoomText,
);
await p.screenshot({ path: '/Users/zhangyi/kuboard/work/rm-p0p1-after.png' });

/* ===================== P2 五条（2026-12-08 追加） ===================== */

// P2-1 能力探测：43 装了 Gateway API（gatewayclasses 等），但**没有** JobSet CRD。
// 口径（capability.ts 文件头）：只有 404 才算「不存在」；缓存接口对未缓存资源返回
// 200+空列表 ⇒ 判定为存在。所以这里的期望是：
//   · Gateway 组可见 —— 与真实 CRD 一致（正确行为）
//   · JobSet 仍可见 —— 设计文档 §10.1 已记录的「意图不生效」偏差，不算回归
await p
  .locator('.toolbar-select', { hasText: '数据源' })
  .first()
  .click()
  .catch(() => {});
await p.waitForTimeout(700);
const picker = await p.evaluate(() => ({
  groups: [
    ...document.querySelectorAll('.source-picker .picker-group-title'),
  ].map((e) => e.innerText.trim()),
  sources: [
    ...document.querySelectorAll('.source-picker .source-item-label'),
  ].map((e) => e.innerText.trim()),
}));
await p.keyboard.press('Escape');
const all = picker.groups.concat(picker.sources);
check(
  'P2-1a 能力探测：Gateway 组可见（43 确有 gatewayclasses CRD）',
  all.some((t) => /gateway/i.test(t)),
  'groups=' + picker.groups.length,
);
checkKnown(
  'P2-1b JobSet（43 无 CRD）仍显示 —— 文档 §10.1 已知偏差，非回归',
  all.some((t) => /jobset/i.test(t)),
  '命中=' + JSON.stringify(all.filter((t) => /jobset/i.test(t))),
);

// P2-2 v1beta1 回退：43 是 v1.32（无 v1beta1）⇒ 只能做代码级断言
const src = readFileSync(
  '/Users/zhangyi/kuboard/kuboard-web-vben/apps/web-ele/src/views/k8s/resourceMap/index.vue',
  'utf8',
);
const hasFallback =
  src.includes('DIRECT_FALLBACK') &&
  src.includes("'networking.k8s.io/v1': 'networking.k8s.io/v1beta1'");
const has403Guard = /errorStatus\(error\) === 403/.test(src);
check(
  'P2-2 v1beta1 回退（STATIC：43 集群 v1.32 无 v1beta1，无法活体触发）',
  hasFallback && has403Guard,
  'DIRECT_FALLBACK=' + hasFallback + ' 403 不回退=' + has403Guard,
);

// 先在 100% 视口下「适应屏幕」，让节点都落进可视区（否则点不到）
await p
  .locator('button:has-text("适应屏幕")')
  .first()
  .click({ timeout: 5000 })
  .catch(() => {});
await p.waitForTimeout(1200);
const nodes = await p.evaluate(() => {
  const out = [];
  for (const n of document.querySelectorAll('.rm-node')) {
    const kind = n.querySelector('.node-kind')?.textContent.trim();
    const r = n.querySelector('rect')?.getBoundingClientRect();
    if (r && r.width > 2)
      out.push({ kind, cx: r.x + r.width / 2, cy: r.y + r.height / 2 });
  }
  return out;
});
const dep = nodes.find((n) => n.kind === 'Deployment');
const pod = nodes.find((n) => n.kind === 'Pod');

// P2-3 状态专属摘要：点节点 → 抽屉 → 状态页 → 对象信息（DetailPanel）有行
let statusOk = false;
let statusDetail = '未找到 Deployment 节点';
if (dep) {
  await p.mouse.click(dep.cx, dep.cy);
  await p.waitForTimeout(1500);
  await p
    .locator('.el-drawer .el-tabs__item', { hasText: '状态' })
    .first()
    .click()
    .catch(() => {});
  await p.waitForTimeout(800);
  const st = await p.evaluate(() => {
    // el-tabs 会把所有页签都渲染在 DOM 里 ⇒ 必须取**可见**的那个 pane
    const panes = [
      ...document.querySelectorAll('.el-drawer .el-tab-pane'),
    ].filter((el) => el.offsetParent !== null);
    const pane = panes[0];
    return {
      text: (pane?.innerText || '').replace(/\s+/g, ' ').slice(0, 160),
      paneCount: panes.length,
    };
  });
  statusOk = st.text.includes('期望副本') && st.text.includes('就绪副本');
  statusDetail = JSON.stringify(st);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
}
check(
  'P2-3 状态专属摘要：Deployment 状态页出「期望副本/就绪副本」',
  statusOk,
  statusDetail,
);

// P2-4 右键菜单：Deployment 有「伸缩」、Pod 有「Debug Container」
const readMenu = async (pt) => {
  await p.mouse.click(pt.cx, pt.cy, { button: 'right' });
  await p.waitForTimeout(500);
  const items = await p.evaluate(() =>
    [...document.querySelectorAll('.rm-node-menu__item')].map((e) =>
      e.innerText.trim(),
    ),
  );
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  return items;
};
const depMenu = dep ? await readMenu(dep) : [];
const podMenu = pod ? await readMenu(pod) : [];
check(
  'P2-4a Deployment 右键含「伸缩」',
  depMenu.some((t) => t.includes('伸缩')),
  JSON.stringify(depMenu),
);
check(
  'P2-4b Pod 右键含「Debug Container」',
  podMenu.some((t) => /debug container/i.test(t)),
  JSON.stringify(podMenu),
);

// P2-5 403 无权限提示：43 只有 admin ⇒ 只能做代码级断言
const hasPerm = src.includes('permissionErrors');
const hasPermText = src.includes('项无权限');
check(
  'P2-5 403 无权限提示（STATIC：43 只有 admin 账号，无法活体触发 403 横幅）',
  hasPerm && hasPermText,
  'permissionErrors=' + hasPerm + ' 文案=' + hasPermText,
);

await b.close();
const failed = results.filter((r) => !r.ok);
console.log(
  '\n== ' +
    (results.length - failed.length) +
    '/' +
    results.length +
    ' PASS ==',
);
process.exit(failed.length ? 1 : 0);
