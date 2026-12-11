import { chromium } from 'playwright';
const EXE =
  '/Users/zhangyi/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const BASE = process.argv[2] || 'http://10.60.226.43:30895';
const CLUSTER = process.argv[3] || 'a2mrz71m66f4';
const NS = 'alert-platform,argus,manage';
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
      `/k8s/resource-map?clusterId=${CLUSTER}&namespaces=${NS}&sources=pods,deployments,statefulsets,daemonsets,replicasets,persistentvolumeclaims,services,ingresses,configmaps,secrets&relCats=owner,selector,reference,rbac,gateway,storage,config`,
    { waitUntil: 'networkidle', timeout: 60000 },
  )
  .catch(() => {});
await p.waitForTimeout(12000);
const out = await p.evaluate(() => {
  const T = (e) =>
    (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
  const vis = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const q = (s) => [...document.querySelectorAll(s)].filter(vis);
  const box = (e) => {
    const r = e.getBoundingClientRect();
    return [
      Math.round(r.x),
      Math.round(r.y),
      Math.round(r.width),
      Math.round(r.height),
    ];
  };
  const btns = q('button, [role="button"]').filter(
    (e) =>
      [
        '100%',
        '居中',
        '+',
        '−',
        '-',
        '适应屏幕',
        '锁定',
        '解锁',
        '放大',
        '缩小',
      ].includes(T(e)) || /^(zoom|fit|lock)/i.test(e.className || ''),
  );
  const mm = q('.vue-flow__minimap, [class*="minimap"]');
  const vp = q('.vue-flow__controls, [class*="controls"]');
  return {
    buttons: btns.map((e) => ({
      t: T(e),
      cls: String(e.className).slice(0, 80),
      box: box(e),
      title: e.getAttribute('title') || '',
    })),
    minimap: mm.map((e) => ({
      cls: String(e.className).slice(0, 60),
      box: box(e),
    })),
    controls: vp.map((e) => ({
      cls: String(e.className).slice(0, 60),
      box: box(e),
    })),
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
