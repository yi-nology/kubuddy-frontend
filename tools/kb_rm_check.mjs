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
await p.mouse.move(mb.x + mb.width * 0.75, mb.y + mb.height * 0.75);
await p.mouse.down();
await p.mouse.move(mb.x + mb.width * 0.85, mb.y + mb.height * 0.85, {
  steps: 4,
});
await p.mouse.up();
await p.waitForTimeout(600);
const s2 = await snap();
check(
  '2b 点小地图后视口移动',
  s2.transform !== s.transform,
  (s.transform || '') + ' → ' + (s2.transform || ''),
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
