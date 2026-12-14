import { chromium } from 'playwright';
const B = process.argv[2];
const b = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const c = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
});
const p = await c.newPage();
const fails = [];
const consoleErrs = [];
p.on('response', async (r) => {
  if (r.status() < 400) return;
  if (!/\/api\/|\/k8s-api\//.test(r.url())) return;
  let body = '';
  try {
    body = (await r.text()).slice(0, 110);
  } catch {}
  fails.push(
    r.status() +
      ' ' +
      decodeURIComponent(r.url().replace(B, '')) +
      '  ' +
      body.replace(/\s+/g, ' '),
  );
});
p.on('console', (m) => {
  if (m.type() === 'error') consoleErrs.push((m.text() || '').slice(0, 130));
});
await p.goto(B + '/login', { waitUntil: 'domcontentloaded' });
await p.locator('input[type=password]').first().waitFor({ state: 'visible' });
await p.waitForTimeout(1200);
await p
  .locator('input[type=text], input:not([type])')
  .first()
  .fill(process.env.KB_USER || 'admin');
await p.locator('input[type=password]').first().fill(process.env.KB_PASS);
await p
  .locator('button[type=submit], button:has-text("登录")')
  .first()
  .click()
  .catch(() => {});
await p
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await p.waitForTimeout(2500);

// 1) 只选失联集群（URL 的 ?scopes= 只读支持）
fails.length = 0;
consoleErrs.length = 0;
await p.goto(B + '/k8s/api/configmaps?scopes=a34hv8mco4cg', {
  waitUntil: 'domcontentloaded',
});
await p.waitForTimeout(9000);
const st = await p.evaluate(() => {
  const rows = [
    ...document.querySelectorAll('.vxe-body--row, .el-table__row, tbody tr'),
  ].filter((r) => r.getClientRects().length > 0);
  const t = (document.body.innerText || '').replace(/\s+/g, ' ');
  return {
    rows: rows.length,
    hasEmpty: /暂无数据|没有资源|没有数据/.test(t),
    toast: /失败|错误|异常/.test(t),
    tail: t.slice(-200),
  };
});
console.log('=== 只选失联集群 k8s-226-100 ===');
console.log(
  '  可见行=' +
    st.rows +
    '  空态文案=' +
    st.hasEmpty +
    '  页面含失败字样=' +
    st.toast,
);
console.log('  尾部: ' + st.tail);
console.log('  失败请求 ' + fails.length + ' 条:');
for (const f of fails.slice(0, 3)) console.log('    ' + f.slice(0, 150));
console.log('  控制台 error ' + consoleErrs.length + ' 条:');
for (const e of consoleErrs.slice(0, 3)) console.log('    ' + e);
await b.close();
