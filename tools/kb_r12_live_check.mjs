// r12 上线后的两项交互实测：
//   ① /cluster/modify-version：选 Deployment + fuxi → 查询 → 点「名称」→ 断言升序/降序行序；
//   ② /config/backup：上传 .yaml 快照文件 → 断言解析成功（出现「差异预检」按钮）。
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://10.10.10.21:30893';
const PASS = process.env.KB_PASS || '';
const EXE =
  process.argv[3] ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 240000 });
await page.waitForTimeout(1500);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});

async function pickSelect(labelText, optionText) {
  const item = page.locator('.el-form-item', { hasText: labelText }).first();
  await item.locator('.el-select').click();
  await page.waitForTimeout(800);
  await page
    .locator('.el-select-dropdown:visible .el-select-dropdown__item', {
      hasText: optionText,
    })
    .first()
    .click();
  await page.waitForTimeout(1200);
}

// ---------- ① modify-version 排序 ----------
await page.goto(BASE + '/cluster/modify-version', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(4000);
await pickSelect('类型', 'Deployment');
await pickSelect('名称空间', 'fuxi');
await page
  .locator('button:has-text("查询"), button:has-text("搜索")')
  .first()
  .click();
await page
  .locator('.el-table__body-wrapper .el-table__row')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(2000);

const readNames = () =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll('.el-table__body-wrapper .el-table__row'),
    ].map((tr) => (tr.querySelectorAll('td')[1]?.innerText || '').trim()),
  );
const before = await readNames();
const sortBtn = page
  .locator('.el-table__header th', { hasText: '名称' })
  .locator('.caret-wrapper')
  .first();
await sortBtn.click();
await page.waitForTimeout(1000);
const asc = await readNames();
await sortBtn.click();
await page.waitForTimeout(1000);
const desc = await readNames();
await page.screenshot({ path: '/tmp/kb-mv-sorted.png' });

// Element Plus 默认排序按码元比较（不是 localeCompare：后者会忽略连字符）
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// 初始可能已是升序（接口按名称返回）⇒ 第 1 次点击为降序、第 2 次回到升序；
// 方向无关断言：两次点击必须各自有序且互为逆序。
const ascOk =
  JSON.stringify(asc) === JSON.stringify([...asc].sort(cmp)) ||
  JSON.stringify(asc) === JSON.stringify([...asc].sort((a, b) => cmp(b, a)));
const descOk =
  JSON.stringify(desc) === JSON.stringify([...desc].sort(cmp)) ||
  JSON.stringify(desc) === JSON.stringify([...desc].sort((a, b) => cmp(b, a)));
const sortResult = {
  count: before.length,
  beforeHead: before.slice(0, 3),
  click1Head: asc.slice(0, 3),
  click2Head: desc.slice(0, 3),
  ascOk,
  descOk,
  reversed: JSON.stringify(asc) === JSON.stringify([...desc].reverse()),
};

// ---------- ② backup 上传 YAML ----------
await page.goto(BASE + '/config/backup', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page
  .locator('.el-form')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(2000);
const yamlText = [
  'apiVersion: config.kuboard.cn/v1',
  'kind: KuboardConfigSnapshot',
  'metadata:',
  '  createTime: "2026-12-12T10:00:00Z"',
  '  sections:',
  '    - users',
  'spec:',
  '  users: []',
  '',
].join('\n');
const accept = await page.locator('input[type="file"]').getAttribute('accept');
await page.locator('input[type="file"]').setInputFiles({
  name: 'snapshot.yaml',
  mimeType: 'application/yaml',
  buffer: Buffer.from(yamlText),
});
await page.waitForTimeout(1500);
const precheckVisible = await page
  .locator('button:has-text("差异预检")')
  .first()
  .isVisible()
  .catch(() => false);
const fileLabel = await page
  .locator('.file-name')
  .first()
  .innerText()
  .catch(() => '');
await page.screenshot({ path: '/tmp/kb-backup-yaml.png' });

console.log(
  JSON.stringify(
    { sortResult, yamlResult: { accept, precheckVisible, fileLabel } },
    null,
    1,
  ),
);
await browser.close();
