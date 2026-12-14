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
await p.waitForTimeout(2000);
await p.evaluate(() => {
  history.pushState({}, '', '/k8s/api/configmaps');
  window.dispatchEvent(new PopStateEvent('popstate'));
});
await p.waitForTimeout(7000);
// 打开范围树/范围栏，读集群节点
const clicked = await p.evaluate(() => {
  const btns = [
    ...document.querySelectorAll('button, .el-button, [class*="scope"]'),
  ];
  const target = btns.find((x) =>
    /选择范围|切换范围|范围/.test((x.innerText || '').trim()),
  );
  if (target) {
    target.click();
    return (target.innerText || '').trim().slice(0, 20);
  }
  return null;
});
await p.waitForTimeout(3000);
const labels = await p.evaluate(() => {
  const nodes = [
    ...document.querySelectorAll(
      '.el-tree-node__label, .el-tree .el-tree-node__content, [class*="tree"] [class*="label"]',
    ),
  ];
  return [
    ...new Set(nodes.map((n) => (n.innerText || '').trim()).filter(Boolean)),
  ].slice(0, 40);
});
console.log('点击了: ' + clicked);
console.log('树里前 40 个标签:');
for (const l of labels) console.log('   ' + l);
console.log(
  '含 k3s43-restricted: ' + labels.some((l) => /restricted/i.test(l)),
);
console.log('含 k8s-226-100: ' + labels.some((l) => l.includes('226-100')));
await b.close();
