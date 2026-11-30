import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const list = [];
page.on('response', async (res) => {
  const u = res.url();
  if (!/\.js(\?|$)/.test(u)) return;
  try {
    const b = await res.body();
    list.push({
      at: Date.now(),
      n: u.split('/').pop(),
      kb: Math.round(b.length / 1024),
    });
  } catch {}
});
const t0 = Date.now();
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
const routeChunks = [
  'home-',
  'health-',
  'license-',
  'systemconfigs-',
  'K8sTerminal',
  'backup-',
  'index-index',
  'login-',
  'bootstrap-',
  'vxe-table-',
  'element-plus-',
  'button-',
];
console.log(
  '登录页 JS 总数:',
  list.length,
  ' 合计',
  list.reduce((s, x) => s + x.kb, 0),
  'KB',
);
for (const p of routeChunks) {
  const hit = list.filter((x) => x.n.startsWith(p));
  console.log(
    '  ',
    p.padEnd(16),
    hit.length ? `${hit[0].kb}KB @${hit[0].at - t0}ms` : '未加载',
  );
}
await browser.close();
