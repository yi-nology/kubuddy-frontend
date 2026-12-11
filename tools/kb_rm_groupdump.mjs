import { chromium } from 'playwright';
const EXE =
  '/Users/zhangyi/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const b = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const p = await ctx.newPage();
await p.goto('http://10.60.226.43:30893/login', {
  waitUntil: 'domcontentloaded',
});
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
    'http://10.60.226.43:30893/k8s/resource-map?clusterId=a1nexfdjki68&namespaces=alert-platform,argus&sources=pods,deployments,statefulsets,daemonsets,replicasets,persistentvolumeclaims,services,ingresses,configmaps,secrets&relCats=owner,selector,reference,rbac,gateway,storage,config',
    { waitUntil: 'networkidle', timeout: 60000 },
  )
  .catch(() => {});
await p.waitForTimeout(15000);
const out = await p.evaluate(() => {
  const T = (e) =>
    (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
  const groups = [...document.querySelectorAll('g[class*="group"]')];
  return {
    groupCount: groups.length,
    samples: groups.slice(0, 3).map((g) => ({
      cls: String(g.getAttribute('class')),
      text: T(g).slice(0, 300),
      html: g.outerHTML.slice(0, 1500),
    })),
  };
});
console.log(JSON.stringify(out, null, 1).slice(0, 6000));
await b.close();
