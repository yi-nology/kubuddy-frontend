import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://127.0.0.1:19090';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const t0 = Date.now();
const list = [];
page.on('response', async (res) => {
  const u = res.url();
  if (!/\.(js|css)(\?|$)/.test(u)) return;
  try {
    const b = await res.body();
    list.push({
      at: Date.now() - t0,
      n: u.split('/').pop(),
      kb: Math.round(b.length / 1024),
    });
  } catch {}
});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
console.log('登录页加载的资源数:', list.length);
console.log(
  list
    .slice(0, 12)
    .map(
      (s) =>
        `  ${String(s.at).padStart(5)}ms ${String(s.kb).padStart(4)}KB ${s.n}`,
    )
    .join('\n'),
);
console.log('  ...');
console.log(
  list
    .slice(-12)
    .map(
      (s) =>
        `  ${String(s.at).padStart(5)}ms ${String(s.kb).padStart(4)}KB ${s.n}`,
    )
    .join('\n'),
);
const total = list.reduce((s, x) => s + x.kb, 0);
console.log('合计原始:', total, 'KB');
await browser.close();
