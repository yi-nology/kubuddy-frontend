import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill('Kuboard123');
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
  .catch(() => {});
await page.waitForTimeout(2000);
for (const route of [
  '/k8s/resource-map',
  '/k8s/api/pods',
  '/audit/event',
  '/auth/users',
  '/home/index',
]) {
  const t0 = Date.now();
  let bytes = 0,
    reqs = 0;
  const onReq = (r) => {
    reqs += 1;
  };
  const onRes = async (res) => {
    try {
      const b = await res.body();
      bytes += b.length;
    } catch {}
  };
  page.on('request', onReq);
  page.on('response', onRes);
  await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  const dt = Date.now() - t0;
  page.off('request', onReq);
  page.off('response', onRes);
  const m = await page.evaluate(() => ({
    nodes: document.getElementsByTagName('*').length,
    heap: performance.memory
      ? Math.round(performance.memory.usedJSHeapSize / 1048576)
      : -1,
  }));
  console.log(
    route.padEnd(20),
    'load=' + dt + 'ms',
    'reqs=' + reqs,
    'bytes=' + Math.round(bytes / 1024) + 'KB',
    'domNodes=' + m.nodes,
    'heap=' + m.heap + 'MB',
  );
}
await browser.close();
