import { chromium } from 'playwright';
function arg(n, d) {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
}
const BASE = arg('base'),
  SIDE = arg('side'),
  CLUSTER = arg('cluster');
const EXE =
  '/Users/zhangyi/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const NS =
  'alert-platform,argocd,argus,bianque,deepflow,deepflow-ingress-demo,default,ework,filecodebox,fuxi,iam,ingress-nginx,insights-catalog,jumpserver-system,kafka,kube-node-lease,kube-public,kube-system,kubesphere-controls-system,kubesphere-devops-system,kubesphere-devops-worker,kubesphere-system,kuboard,kylin-delivery-copilot,kylin-delivery-copilot-dev,kylin-insights,kynet-press,manage,monitoring,mysql,n8n-dev,n8n-prod,octopus,oekit-docs,open-telemetry,rainbow-bridge,rb-sidecar-20261101-01,rb-web-20261030-01,review-service,zeus';
const SRC =
  'pods,deployments,statefulsets,daemonsets,replicasets,persistentvolumeclaims,services,ingresses,configmaps,secrets';
const REL = 'owner,selector,reference,rbac,gateway,storage,config';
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
const url =
  BASE +
  `/k8s/resource-map?clusterId=${CLUSTER}&namespaces=${NS}&sources=${SRC}&relCats=${REL}`;
await p.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
await p.waitForTimeout(Number(arg('settle', '20000')));
const data = await p.evaluate(() => {
  const T = (e) =>
    (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
  const vis = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const q = (s) => [...document.querySelectorAll(s)].filter(vis);
  // 顶层布局：找覆盖大部分视口的容器
  const top = q('div,main,aside,section')
    .filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 600 && r.height > 400 && r.width < 1800;
    })
    .slice(0, 12)
    .map((e) => ({
      cls: String(e.className).slice(0, 90),
      tag: e.tagName,
      rect: [
        Math.round(e.getBoundingClientRect().x),
        Math.round(e.getBoundingClientRect().y),
        Math.round(e.getBoundingClientRect().width),
        Math.round(e.getBoundingClientRect().height),
      ],
      text: T(e).slice(0, 60),
    }));
  const toolbar = q('header,nav,.toolbar,[class*="toolbar"],[class*="header"]')
    .slice(0, 8)
    .map((e) => ({
      cls: String(e.className).slice(0, 70),
      text: T(e).slice(0, 200),
    }));
  // 分组卡片：取前两个“组”节点内部结构
  const gSel = [
    '[class*="group"]',
    '[class*="node-group"]',
    '[class*="rm-group"]',
  ];
  let groups = [];
  for (const s of gSel) {
    groups = q(s);
    if (groups.length) break;
  }
  const groupSample = groups.slice(0, 2).map((g) => ({
    cls: String(g.className).slice(0, 80),
    text: T(g).slice(0, 220),
    kids: [...g.children].slice(0, 6).map((c) => ({
      cls: String(c.className).slice(0, 60),
      tag: c.tagName,
      text: T(c).slice(0, 120),
    })),
  }));
  return { top, toolbar, groupCount: groups.length, groupSample };
});
console.log(JSON.stringify({ side: SIDE, data }, null, 1).slice(0, 9000));
await b.close();
