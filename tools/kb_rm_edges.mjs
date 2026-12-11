import { chromium } from 'playwright';
const EXE =
  '/Users/zhangyi/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const BASE = process.argv[2],
  CLUSTER = process.argv[3];
const b = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const p = await ctx.newPage();
await p.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(800);
await p.locator('input[type="text"], input:not([type])').first().fill('admin');
await p.locator('input[type="password"]').first().fill(process.env.KB_PASS);
await p
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await p.waitForTimeout(2500);
await p
  .goto(
    BASE +
      '/k8s/resource-map?clusterId=' +
      CLUSTER +
      '&namespaces=argus,manage&sources=pods,deployments,statefulsets,daemonsets,replicasets,persistentvolumeclaims,services,ingresses,configmaps,secrets&relCats=owner,selector,reference,rbac,gateway,storage,config',
    { waitUntil: 'networkidle', timeout: 60000 },
  )
  .catch(() => {});
await p.waitForTimeout(14000);
const out = await p.evaluate(() => {
  const vis = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const edges = [
    ...document.querySelectorAll('.vue-flow__edge, [class*="edge"]'),
  ].filter(vis);
  const nodes = [...document.querySelectorAll('.vue-flow__node')].filter(vis);
  const groups = nodes.filter((n) => /node-group/.test(String(n.className)));
  const collapsed = groups.filter((n) =>
    n.querySelector('.group-node.collapsed'),
  );
  const cc = groups.filter((n) => n.querySelector('.cc-icon'));
  return {
    edgeCount: edges.length,
    nodeCount: nodes.length,
    groupCount: groups.length,
    collapsedGroups: collapsed.length,
    ccGroups: cc.length,
    sampleEdges: edges.slice(0, 3).map((e) => String(e.className).slice(0, 60)),
    groupSample: groups.slice(0, 3).map((g) => ({
      id: g.getAttribute('data-id'),
      text: (g.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      collapsed: !!g.querySelector('.group-node.collapsed'),
      cc: !!g.querySelector('.cc-icon'),
    })),
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
