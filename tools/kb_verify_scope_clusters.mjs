import { chromium } from 'playwright';
const B = process.argv[2];
const b = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const c = await b.newContext({
  viewport: { width: 1600, height: 1100 },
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
await p.waitForTimeout(2500);
await p.evaluate(() => {
  history.pushState({}, '', '/k8s/api/configmaps');
  window.dispatchEvent(new PopStateEvent('popstate'));
});
await p.waitForTimeout(6000);

// 切到「多范围」模式（data-testid=kb-scope-mode-tree）
const hasToggle = await p.locator('[data-testid="kb-scope-mode-tree"]').count();
if (hasToggle) {
  await p
    .locator('[data-testid="kb-scope-mode-tree"]')
    .first()
    .click()
    .catch(() => {});
  await p.waitForTimeout(2500);
}
// 打开范围树（找「选择范围」/树容器）
const opened = await p.evaluate(() => {
  const els = [
    ...document.querySelectorAll(
      'button, [role="button"], .el-button, [class*="scope"]',
    ),
  ];
  const t = els.find(
    (x) =>
      /选择范围|范围/.test((x.innerText || '').trim()) &&
      x.getBoundingClientRect().height > 0,
  );
  if (t) {
    t.click();
    return (t.innerText || '').trim().slice(0, 24);
  }
  return null;
});
await p.waitForTimeout(3500);

const info = await p.evaluate(() => {
  // el-tree 的顶层节点标签
  const labels = [
    ...document.querySelectorAll(
      '.el-tree-node__label, .el-tree .el-tree-node__content',
    ),
  ]
    .map((n) => (n.innerText || '').trim())
    .filter(Boolean);
  const uniq = [...new Set(labels)];
  return { count: uniq.length, sample: uniq.slice(0, 40) };
});
console.log('切模式按钮存在: ' + !!hasToggle + '  打开范围控件: ' + opened);
console.log('树里节点(含名称空间)去重数: ' + info.count);
console.log('前 40 个: ' + info.sample.join(' | '));

// 关键断言：三个特殊集群是否还在树里
const body = await p
  .locator('body')
  .innerText()
  .catch(() => '');
for (const name of [
  'k8s-226-100',
  'k8s-226-120',
  'k3s43-restricted',
  'k3s43',
]) {
  console.log('  含 ' + name + ': ' + body.includes(name));
}
await b.close();
