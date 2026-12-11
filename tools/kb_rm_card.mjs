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
await p
  .goto(
    BASE +
      `/k8s/resource-map?clusterId=${CLUSTER}&namespaces=${NS}&sources=${SRC}&relCats=${REL}`,
    { waitUntil: 'networkidle', timeout: 60000 },
  )
  .catch(() => {});
await p.waitForTimeout(Number(arg('settle', '20000')));
const data = await p.evaluate(() => {
  const T = (e) =>
    (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
  const vis = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const q = (s) => [...document.querySelectorAll(s)].filter(vis);
  const cands = q('[class*="group"]').filter(
    (e) => e.children.length && T(e).includes('命名空间'),
  );
  const pick = cands[0];
  const nsGroup = pick
    ? {
        cls: String(pick.className).slice(0, 120),
        text: T(pick).slice(0, 400),
        html: pick.outerHTML.slice(0, 2500),
      }
    : null;
  // 子组（工作负载组）：文本里带 '×' 且不是命名空间组
  const subs = q('[class*="group"]')
    .filter(
      (e) =>
        T(e).includes('×') && !T(e).includes('命名空间') && T(e).length < 200,
    )
    .slice(0, 2);
  const subSamples = subs.map((e) => ({
    cls: String(e.className).slice(0, 120),
    text: T(e).slice(0, 300),
    html: e.outerHTML.slice(0, 1800),
  }));
  // 单体资源卡
  const leaf = q('[class*="node"],[class*="card"]')
    .filter((e) =>
      /^\s*(Pod|ConfigMap|Secret|Service|Deployment)\s*\//.test(T(e)),
    )
    .slice(0, 1);
  const leafSample = leaf.map((e) => ({
    cls: String(e.className).slice(0, 120),
    text: T(e).slice(0, 200),
    html: e.outerHTML.slice(0, 1800),
  }));
  // 面板：整页所有 class 含 panel/sidebar/tree 的可见容器
  const panels = q(
    '[class*="panel"],[class*="sidebar"],[class*="tree"],[class*="aside"]',
  )
    .slice(0, 10)
    .map((e) => ({
      cls: String(e.className).slice(0, 90),
      rect: [
        Math.round(e.getBoundingClientRect().x),
        Math.round(e.getBoundingClientRect().y),
        Math.round(e.getBoundingClientRect().width),
        Math.round(e.getBoundingClientRect().height),
      ],
      text: T(e).slice(0, 80),
    }));
  return { nsGroup, subSamples, leafSample, panels };
});
console.log(JSON.stringify({ side: SIDE, data }, null, 1));
await b.close();
