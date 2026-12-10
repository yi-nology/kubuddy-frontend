import { chromium } from 'playwright';

/**
 * 详情页交互复验：YAML 弹窗 / 更多细节展开 / 事件分页。
 *
 * 用法：
 *   node tools/kb_detail_interact_check.mjs <base> <detailPath> <chrome> <shotPrefix>
 */
const BASE = process.argv[2];
const PATH_ = process.argv[3];
const EXE = process.argv[4] || '';
const SHOT = process.argv[5] || '';
const PASS = process.env.KB_PASS || '';

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 200));
});

await page.goto(BASE + '/login', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 30000 });
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 90000 })
  .catch(() => {});
await page.waitForTimeout(1200);

await page.goto(PATH_.startsWith('http') ? PATH_ : BASE + PATH_, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3500);

const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();

// ---- 1) 更多细节：默认收起，展开后出现 UID ----
const bodyBefore = norm(await page.locator('body').innerText());
const hasUidBefore = /UID/.test(bodyBefore);
const moreBtn = page.locator('button:has-text("更多细节")').first();
const moreCount = await moreBtn.count();
let afterExpand = '';
if (moreCount > 0) {
  await moreBtn.click({ timeout: 15000 });
  await page.waitForTimeout(900);
  afterExpand = norm(await page.locator('body').innerText());
} else if (await page.locator('button:has-text("收起")').count()) {
  afterExpand = bodyBefore;
}
console.log('[更多细节] 默认是否展开(出现 UID)：', hasUidBefore);
console.log('[更多细节] 展开后出现 UID：', /UID/.test(afterExpand));
console.log(
  '[更多细节] 展开后出现 标签/注解 块：',
  /标签\s*\d+/.test(afterExpand) && /注解\s*\d+/.test(afterExpand),
);
if (SHOT) await page.screenshot({ path: SHOT + '-meta.png' });

// ---- 2) 事件分页 ----
const moreEvent = page.locator('button:has-text("查看更多")').first();
const moreEventCount = await moreEvent.count();
const beforeCount = norm(await page.locator('body').innerText()).match(
  /已显示 (\d+) 条，共 (\d+) 条/,
);
console.log('[事件分页] 查看更多按钮数：', moreEventCount);
console.log('[事件分页] 计数文案：', beforeCount ? beforeCount[0] : '(未找到)');
if (moreEventCount > 0) {
  await moreEvent.click({ timeout: 15000 });
  await page.waitForTimeout(1200);
  const afterCount = norm(await page.locator('body').innerText()).match(
    /已显示 (\d+) 条，共 (\d+) 条/,
  );
  console.log(
    '[事件分页] 点击后计数文案：',
    afterCount ? afterCount[0] : '(未找到)',
  );
}

// ---- 3) YAML 弹窗 ----
const yamlBtn = page
  .locator(
    '.head__actions button:has-text("YAML"), .head__actions button:has-text("yaml")',
  )
  .first();
const yamlCount = await yamlBtn.count();
console.log('[YAML] 头部 YAML 按钮数：', yamlCount);
if (yamlCount > 0) {
  await yamlBtn.click({ timeout: 15000 });
  await page.waitForTimeout(2200);
  const dialog = page.locator('.el-dialog:visible').first();
  const dlgShown = await dialog.count();
  const title = dlgShown
    ? norm(
        await dialog
          .locator('.el-dialog__title')
          .innerText()
          .catch(() => ''),
      )
    : '';
  const hasEditor = dlgShown ? await dialog.locator('.cm-editor').count() : 0;
  const hasSave = dlgShown
    ? await dialog.locator('button:has-text("保存")').count()
    : 0;
  console.log(
    '[YAML] 弹窗出现：',
    dlgShown > 0,
    '| 标题：',
    title,
    '| 编辑器：',
    hasEditor,
    '| 保存按钮：',
    hasSave,
  );
  if (SHOT) await page.screenshot({ path: SHOT + '-yaml.png' });
  await page.keyboard.press('Escape').catch(() => {});
}

console.log('consoleErrors:', errors.slice(0, 5));
await browser.close();
