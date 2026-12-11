// resource-map 诊断：登录后进图页，抓请求状态 + 加载态变化（最多 waitMs）。
import { chromium } from 'playwright';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://10.10.10.21:30893');
const PASS = process.env.KB_PASS || '';
const EXE = arg('exe', '');
const CLUSTER = arg('cluster', 'a1epkbpw0buo');
const NS = arg('namespaces', 'argus');
const WAIT = Number(arg('wait', '300000'));

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const reqs = [];
page.on('response', async (r) => {
  const u = r.url() || '';
  if (u.includes('/api/')) {
    let size = 0;
    try {
      size = (await r.body()).length;
    } catch {}
    reqs.push({
      status: r.status(),
      ms: Date.now() - (r.request().timing()?.responseStart || Date.now()),
      size,
      url: u.replace(BASE, '').slice(0, 150),
    });
  }
});
page.on('requestfailed', (r) => {
  const u = r.url() || '';
  if (u.includes('/api/'))
    reqs.push({
      failed: true,
      url: u.replace(BASE, '').slice(0, 150),
      err: r.failure()?.errorText,
    });
});

async function fillStable(sel, val) {
  for (let i = 0; i < 6; i++) {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 300000 });
    await loc.fill(val).catch(() => {});
    await page.waitForTimeout(800);
    if ((await loc.inputValue().catch(() => '')) === val) return;
  }
}

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 400000 });
await page.waitForTimeout(2000);
await fillStable('input[type="text"], input:not([type])', 'admin');
await fillStable('input[type="password"]', PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 60000 })
  .catch(() => {});
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 180000 })
  .catch(() => {});
console.error('[diag] login -> ' + page.url());

const target = `${BASE}/k8s/resource-map?clusterId=${CLUSTER}&namespaces=${NS}&sources=pods,deployments,statefulsets,daemonsets,replicasets,persistentvolumeclaims,services,ingresses,configmaps,secrets&relCats=owner,selector,reference,rbac,gateway,storage,config`;
await page
  .goto(target, { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
const t0 = Date.now();
const states = [];
let last = '';
while (Date.now() - t0 < WAIT) {
  const s = await page
    .evaluate(() => {
      const T = (el) =>
        (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const texts = [...document.querySelectorAll('svg text')]
        .map(T)
        .filter(Boolean);
      const loading = [...document.querySelectorAll('*')].some(
        (el) => el.children.length === 0 && T(el) === '加载中...',
      );
      return { loading, svgTexts: texts.length, sample: texts.slice(0, 6) };
    })
    .catch(() => null);
  if (s) {
    const key = JSON.stringify(s);
    if (key !== last) {
      states.push({ at: Date.now() - t0, ...s });
      last = key;
    }
    if (!s.loading && s.svgTexts > 0) break;
  }
  await page.waitForTimeout(5000);
}
await page
  .screenshot({ path: arg('shot', '/tmp/rmap-diag.png') })
  .catch(() => {});
console.log(
  JSON.stringify(
    { base: BASE, waitedMs: Date.now() - t0, states, apiReqs: reqs.slice(-40) },
    null,
    1,
  ),
);
await browser.close();
